//! Local speech-to-text via sherpa-onnx offline inference, with two engines:
//!  - parakeet: NVIDIA Parakeet TDT 0.6B V3 (transducer). 25 European languages, no CJK.
//!  - qwen3: Qwen3-ASR 0.6B int8 (LLM decoding). 30+ languages including Chinese/Cantonese.
//!
//! Unlike the cloud engines in stt.rs, models run locally: no key and no network after download.
//!
//! Both models are batch-only: the frontend AudioWorklet captures the whole utterance
//! as s16le PCM (base64 input), this module decodes to f32, resamples to 16k if
//! needed, trims silence with Silero VAD, then runs one OfflineRecognizer pass.
//!
//! Models are not bundled. They are downloaded on demand from HuggingFace into
//! app_config_dir/models/<engine-dir>/, beside SQLite/profile data. Recognizers
//! are lazy-loaded and globally cached; only one engine stays resident at a time
//! because keeping both loaded exceeds 2GB.
use base64::Engine;
use futures_util::StreamExt;
use serde::Serialize;
use sherpa_onnx::{
    OfflineRecognizer, OfflineRecognizerConfig, SileroVadModelConfig, VadModelConfig,
    VoiceActivityDetector,
};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use tauri::ipc::Channel;
use tauri::Manager;

/// Model source for one local engine: HF base URL plus per-file download list,
/// avoiding a tar.bz2 extraction dependency.
struct LocalModelSpec {
    /// Model directory under app_config_dir.
    dir: &'static str,
    hf_base: &'static str,
    files: &'static [&'static str],
}

const PARAKEET: LocalModelSpec = LocalModelSpec {
    dir: "models/parakeet-tdt-0.6b-v3",
    hf_base:
        "https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/resolve/main",
    files: &[
        "encoder.int8.onnx",
        "decoder.int8.onnx",
        "joiner.int8.onnx",
        "tokens.txt",
    ],
};

const QWEN3: LocalModelSpec = LocalModelSpec {
    dir: "models/qwen3-asr-0.6b-int8",
    hf_base:
        "https://huggingface.co/csukuangfj2/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25/resolve/main",
    files: &[
        "conv_frontend.onnx",
        "encoder.int8.onnx",
        "decoder.int8.onnx",
        "tokenizer/merges.txt",
        "tokenizer/vocab.json",
        "tokenizer/tokenizer_config.json",
    ],
};

/// Silero VAD v5, used only to cut leading/trailing silence off an utterance before
/// recognition. Both engines cost roughly linearly in audio length, and push-to-talk
/// recordings routinely carry a second of dead air at each end. About 2MB, so it
/// downloads alongside whichever engine the learner picks.
const SILERO_VAD: LocalModelSpec = LocalModelSpec {
    dir: "models/silero-vad",
    hf_base: "https://huggingface.co/csukuangfj/vad/resolve/main",
    files: &["silero_vad_v5.onnx"],
};

fn spec_for(engine: &str) -> Result<&'static LocalModelSpec, String> {
    match engine {
        "parakeet" => Ok(&PARAKEET),
        "qwen3" => Ok(&QWEN3),
        other => Err(format!("未知本地 STT 引擎: {other}")),
    }
}

const TARGET_SAMPLE_RATE: i32 = 16_000;

fn model_dir(app: &tauri::AppHandle, spec: &LocalModelSpec) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    Ok(dir.join(spec.dir))
}

fn files_present(dir: &Path, spec: &LocalModelSpec) -> bool {
    spec.files.iter().all(|f| dir.join(f).is_file())
}

/// Whether model files are complete; the frontend uses this for UI state and activation gating.
#[tauri::command]
pub fn local_asr_model_status(app: tauri::AppHandle, engine: String) -> Result<bool, String> {
    let spec = spec_for(&engine)?;
    Ok(files_present(&model_dir(&app, spec)?, spec))
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgress {
    /// File currently being downloaded.
    file: String,
    /// 1-based file index and total file count.
    file_index: usize,
    file_count: usize,
    /// Bytes received for this file, and total bytes when known (0 if unknown).
    received: u64,
    total: u64,
}

/// Download model files one by one, sending progress to the frontend over a Channel.
/// Writes are atomic (.part then rename). Existing files are skipped, which gives
/// whole-file resume behavior on retry — and lets an install that predates the VAD
/// model pick it up from the same "redownload" button without refetching gigabytes.
///
/// The VAD model is fetched first because it is small: the first progress event
/// arrives almost immediately instead of after the first 200MB shard.
#[tauri::command]
pub async fn local_asr_download_model(
    app: tauri::AppHandle,
    engine: String,
    on_progress: Channel<DownloadProgress>,
) -> Result<(), String> {
    let spec = spec_for(&engine)?;
    let plan: Vec<(&LocalModelSpec, &str)> = SILERO_VAD
        .files
        .iter()
        .map(|f| (&SILERO_VAD, *f))
        .chain(spec.files.iter().map(|f| (spec, *f)))
        .collect();
    let file_count = plan.len();
    let client = reqwest::Client::new();

    for (idx, (spec, name)) in plan.into_iter().enumerate() {
        let dir = model_dir(&app, spec)?;
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let dest = dir.join(name);
        if dest.is_file() {
            continue;
        }
        // The file list may contain subdirectories, such as qwen3's tokenizer/.
        if let Some(parent) = dest.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let url = format!("{}/{name}", spec.hf_base);
        let resp = client
            .get(&url)
            .send()
            .await
            .map_err(|e| format!("下载 {name} 失败: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("下载 {name} HTTP {}", resp.status()));
        }
        let total = resp.content_length().unwrap_or(0);

        let tmp = dest.with_extension("part");
        // Network is the bottleneck; synchronous std::fs writes between await points are enough.
        let mut file = std::fs::File::create(&tmp).map_err(|e| e.to_string())?;
        let mut received: u64 = 0;
        let mut stream = resp.bytes_stream();
        // Throttle progress events to about every 1MB to avoid flooding IPC.
        let mut since_emit: u64 = 0;
        while let Some(chunk) = stream.next().await {
            let chunk = chunk.map_err(|e| format!("下载 {name} 中断: {e}"))?;
            std::io::Write::write_all(&mut file, &chunk).map_err(|e| e.to_string())?;
            received += chunk.len() as u64;
            since_emit += chunk.len() as u64;
            if since_emit >= 1_000_000 {
                since_emit = 0;
                let _ = on_progress.send(DownloadProgress {
                    file: name.to_string(),
                    file_index: idx + 1,
                    file_count,
                    received,
                    total,
                });
            }
        }
        std::io::Write::flush(&mut file).map_err(|e| e.to_string())?;
        file.sync_all().map_err(|e| e.to_string())?;
        drop(file);
        std::fs::rename(&tmp, &dest).map_err(|e| e.to_string())?;
        let _ = on_progress.send(DownloadProgress {
            file: name.to_string(),
            file_index: idx + 1,
            file_count,
            received: total.max(received),
            total,
        });
    }
    Ok(())
}

/// Lazy global recognizer tagged with its engine. Switching engines drops the old
/// instance before loading the new one (Parakeet ~0.7GB + Qwen3 ~1.5GB, so they
/// cannot both stay resident). The Mutex also serializes decoding; batch snippets
/// are short, so that is enough.
static RECOGNIZER: OnceLock<Mutex<Option<(String, OfflineRecognizer)>>> = OnceLock::new();

fn build_recognizer(engine: &str, dir: &Path) -> Result<OfflineRecognizer, String> {
    let path = |f: &str| dir.join(f).to_string_lossy().into_owned();
    let mut config = OfflineRecognizerConfig::default();
    match engine {
        "qwen3" => {
            // LLM decoding engine: tokenizer points at the directory containing
            // vocab.json/merges.txt; feature_dim is 128 instead of transducer's default 80.
            config.feat_config.feature_dim = 128;
            config.model_config.qwen3_asr.conv_frontend = Some(path("conv_frontend.onnx"));
            config.model_config.qwen3_asr.encoder = Some(path("encoder.int8.onnx"));
            config.model_config.qwen3_asr.decoder = Some(path("decoder.int8.onnx"));
            config.model_config.qwen3_asr.tokenizer = Some(path("tokenizer"));
            // The 128-token default truncates longer recordings.
            config.model_config.qwen3_asr.max_new_tokens = 256;
        }
        _ => {
            config.model_config.transducer.encoder = Some(path("encoder.int8.onnx"));
            config.model_config.transducer.decoder = Some(path("decoder.int8.onnx"));
            config.model_config.transducer.joiner = Some(path("joiner.int8.onnx"));
            config.model_config.tokens = Some(path("tokens.txt"));
        }
    }
    OfflineRecognizer::create(&config)
        .ok_or_else(|| "本地模型加载失败(文件损坏?可重新下载)".to_string())
}

/// Simple linear resampling to 16k. The frontend already asks for 16k capture;
/// this is only a fallback for WebKit ignoring AudioContext.sampleRate. ASR is
/// not very sensitive to the slight distortion from linear interpolation.
fn resample_to_16k(samples: &[f32], from_rate: i32) -> Vec<f32> {
    if from_rate == TARGET_SAMPLE_RATE || samples.is_empty() {
        return samples.to_vec();
    }
    let ratio = TARGET_SAMPLE_RATE as f64 / from_rate as f64;
    let out_len = ((samples.len() as f64) * ratio).round() as usize;
    let mut out = Vec::with_capacity(out_len);
    for i in 0..out_len {
        let src = i as f64 / ratio;
        let j = src.floor() as usize;
        let frac = (src - j as f64) as f32;
        let a = samples[j.min(samples.len() - 1)];
        let b = samples[(j + 1).min(samples.len() - 1)];
        out.push(a + (b - a) * frac);
    }
    out
}

/// Silero v5 expects 512-sample windows at 16k.
const VAD_WINDOW: usize = 512;
/// Segments are drained while feeding, so the detector only ever holds a few
/// windows; this bound just has to exceed one `max_speech_duration`.
const VAD_BUFFER_SECONDS: f32 = 30.0;
/// Keep 150ms around the detected speech. VAD boundaries clip weak onsets and
/// final consonants, which is exactly the detail the ASR models need.
const VAD_PAD_SAMPLES: usize = TARGET_SAMPLE_RATE as usize * 15 / 100;
/// Below 100ms of kept audio the detection is far likelier to be wrong than the
/// recording is to be that short, so the trim is discarded.
const VAD_MIN_KEPT_SAMPLES: usize = TARGET_SAMPLE_RATE as usize / 10;

/// Lazy global detector. Loading the model costs more than running it on one
/// short utterance, and the Mutex serializes reuse of its internal state.
static VAD: OnceLock<Mutex<Option<VoiceActivityDetector>>> = OnceLock::new();

fn vad_model_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(model_dir(app, &SILERO_VAD)?.join(SILERO_VAD.files[0]))
}

fn vad_config(model: String) -> VadModelConfig {
    VadModelConfig {
        silero_vad: SileroVadModelConfig {
            model: Some(model),
            threshold: 0.5,
            min_silence_duration: 0.5,
            // Below sherpa's 0.25 default: a one-word answer such as "Yes" is a
            // legitimate learner turn and must not be detected away.
            min_speech_duration: 0.1,
            window_size: VAD_WINDOW as i32,
            max_speech_duration: 20.0,
        },
        sample_rate: TARGET_SAMPLE_RATE,
        num_threads: 1,
        ..Default::default()
    }
}

/// Outer bounds of the detected speech, padded and clamped to the recording.
/// Interior pauses are deliberately kept: a learner hesitating mid-sentence is
/// normal, and splicing those out would change what the model hears.
/// `None` means "no usable speech found", i.e. transcribe the audio unchanged.
fn speech_span(segments: &[(usize, usize)], total: usize, pad: usize) -> Option<(usize, usize)> {
    let first = segments.iter().map(|(start, _)| *start).min()?;
    let last = segments.iter().map(|(start, n)| start + n).max()?;
    let start = first.saturating_sub(pad);
    let end = (last + pad).min(total);
    if end.saturating_sub(start) < VAD_MIN_KEPT_SAMPLES {
        return None;
    }
    Some((start, end))
}

fn drain_segments(vad: &VoiceActivityDetector, out: &mut Vec<(usize, usize)>) {
    while let Some(segment) = vad.front() {
        out.push((segment.start().max(0) as usize, segment.n().max(0) as usize));
        drop(segment);
        vad.pop();
    }
}

/// Trim silence around the utterance. Every failure path returns `None` so the
/// caller falls back to the original audio: endpointing is an optimization here,
/// never a gate on being able to transcribe.
fn trim_to_speech(samples: &[f32], model: &Path) -> Option<Vec<f32>> {
    let lock = VAD.get_or_init(|| Mutex::new(None));
    let mut guard = lock.lock().ok()?;
    if guard.is_none() {
        *guard = VoiceActivityDetector::create(
            &vad_config(model.to_string_lossy().into_owned()),
            VAD_BUFFER_SECONDS,
        );
    }
    let vad = guard.as_ref()?;
    vad.clear();
    vad.reset();

    let mut segments: Vec<(usize, usize)> = Vec::new();
    for window in samples.chunks(VAD_WINDOW) {
        vad.accept_waveform(window);
        // Draining as we go keeps the detector's buffer bounded regardless of
        // how long the recording is.
        drain_segments(vad, &mut segments);
    }
    vad.flush();
    drain_segments(vad, &mut segments);

    let (start, end) = speech_span(&segments, samples.len(), VAD_PAD_SAMPLES)?;
    Some(samples[start..end].to_vec())
}

#[tauri::command]
pub async fn stt_transcribe_local(
    app: tauri::AppHandle,
    engine: String,
    pcm_s16le_b64: String,
    sample_rate: i32,
) -> Result<String, String> {
    let spec = spec_for(&engine)?;
    let dir = model_dir(&app, spec)?;
    if !files_present(&dir, spec) {
        return Err("本地模型尚未下载".to_string());
    }
    // Absent on installs that predate the VAD model; recognition still works.
    let vad_path = vad_model_path(&app)?;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(pcm_s16le_b64)
        .map_err(|e| format!("invalid audio payload: {e}"))?;

    // Inference is CPU-heavy and sherpa-onnx is blocking, so run it on a blocking thread.
    tokio::task::spawn_blocking(move || {
        // s16le bytes -> f32([-1, 1])
        let samples: Vec<f32> = bytes
            .chunks_exact(2)
            .map(|c| i16::from_le_bytes([c[0], c[1]]) as f32 / 32768.0)
            .collect();
        let samples = resample_to_16k(&samples, sample_rate);
        let samples = if vad_path.is_file() {
            trim_to_speech(&samples, &vad_path).unwrap_or(samples)
        } else {
            samples
        };

        let lock = RECOGNIZER.get_or_init(|| Mutex::new(None));
        let mut guard = lock.lock().map_err(|_| "recognizer 锁中毒".to_string())?;
        if guard.as_ref().map(|(e, _)| e.as_str()) != Some(engine.as_str()) {
            *guard = None; // Release the old engine first to avoid two resident models.
            *guard = Some((engine.clone(), build_recognizer(&engine, &dir)?));
        }
        let recognizer = &guard.as_ref().unwrap().1;

        let stream = recognizer.create_stream();
        stream.accept_waveform(TARGET_SAMPLE_RATE, &samples);
        recognizer.decode(&stream);
        let result = stream
            .get_result()
            .ok_or_else(|| "本地引擎识别无结果".to_string())?;
        Ok(result.text.trim().to_string())
    })
    .await
    .map_err(|e| format!("本地转写任务失败: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_speech_leaves_the_recording_alone() {
        assert_eq!(speech_span(&[], 16_000, 0), None);
    }

    #[test]
    fn silence_is_trimmed_from_both_ends() {
        // 3s recording, speech from 1.0s to 2.0s, 0.1s of padding.
        let span = speech_span(&[(16_000, 16_000)], 48_000, 1_600);
        assert_eq!(span, Some((14_400, 33_600)));
    }

    #[test]
    fn padding_never_runs_past_the_recording() {
        let span = speech_span(&[(100, 15_800)], 16_000, 1_600);
        assert_eq!(span, Some((0, 16_000)));
    }

    #[test]
    fn interior_pauses_stay_inside_the_span() {
        // Two segments with a gap: the span covers the gap rather than splicing.
        let span = speech_span(&[(16_000, 8_000), (32_000, 8_000)], 64_000, 0);
        assert_eq!(span, Some((16_000, 40_000)));
    }

    #[test]
    fn segment_order_does_not_matter() {
        let span = speech_span(&[(32_000, 8_000), (16_000, 8_000)], 64_000, 0);
        assert_eq!(span, Some((16_000, 40_000)));
    }

    #[test]
    fn a_span_too_short_to_be_real_is_discarded() {
        // 30ms of "speech" is a detection artifact, not a learner turn.
        assert_eq!(speech_span(&[(16_000, 480)], 48_000, 0), None);
    }

    /// End-to-end check against the real Silero model, which CI has no reason to
    /// download. Run it by hand after touching the VAD parameters:
    ///
    /// ```text
    /// CONVERLOOP_VAD_MODEL=/path/silero_vad_v5.onnx \
    /// CONVERLOOP_VAD_SPEECH_WAV=/path/speech.wav \
    ///   cargo test --lib trims_real_speech -- --ignored --nocapture
    /// ```
    #[test]
    #[ignore = "needs the Silero model and a speech sample on disk"]
    fn trims_real_speech() {
        let model = std::env::var("CONVERLOOP_VAD_MODEL").expect("CONVERLOOP_VAD_MODEL");
        let wav = std::env::var("CONVERLOOP_VAD_SPEECH_WAV").expect("CONVERLOOP_VAD_SPEECH_WAV");

        let (speech, rate) = read_wav_mono_f32(Path::new(&wav));
        let speech = resample_to_16k(&speech, rate);
        // Frame the sample the way push-to-talk does: dead air at both ends.
        let lead = TARGET_SAMPLE_RATE as usize * 3 / 2;
        let mut recording = vec![0.0f32; lead];
        recording.extend_from_slice(&speech);
        recording.extend(std::iter::repeat(0.0).take(lead));

        let trimmed = trim_to_speech(&recording, Path::new(&model)).expect("VAD found no speech");
        let secs = |n: usize| n as f32 / TARGET_SAMPLE_RATE as f32;
        println!(
            "recording {:.2}s -> trimmed {:.2}s (speech {:.2}s)",
            secs(recording.len()),
            secs(trimmed.len()),
            secs(speech.len()),
        );

        // The 3s of silence should be gone, and none of the speech with it.
        assert!(trimmed.len() >= speech.len());
        assert!(trimmed.len() < recording.len() - 2 * TARGET_SAMPLE_RATE as usize);
    }

    /// Minimal 16-bit PCM WAV reader for the test above.
    fn read_wav_mono_f32(path: &Path) -> (Vec<f32>, i32) {
        let bytes = std::fs::read(path).expect("read wav");
        let u16_at = |i: usize| u16::from_le_bytes([bytes[i], bytes[i + 1]]);
        let u32_at = |i: usize| u32::from_le_bytes(bytes[i..i + 4].try_into().unwrap());
        assert_eq!(&bytes[0..4], b"RIFF");
        assert_eq!(&bytes[8..12], b"WAVE");

        let (mut rate, mut channels) = (0i32, 0usize);
        let mut cursor = 12;
        loop {
            let id = &bytes[cursor..cursor + 4];
            let size = u32_at(cursor + 4) as usize;
            let body = cursor + 8;
            match id {
                b"fmt " => {
                    assert_eq!(u16_at(body), 1, "expected uncompressed PCM");
                    channels = u16_at(body + 2) as usize;
                    rate = u32_at(body + 4) as i32;
                    assert_eq!(u16_at(body + 14), 16, "expected 16-bit samples");
                }
                b"data" => {
                    // Mix down to mono; the models are single-channel.
                    let samples = bytes[body..body + size]
                        .chunks_exact(2 * channels)
                        .map(|frame| {
                            frame
                                .chunks_exact(2)
                                .map(|s| i16::from_le_bytes([s[0], s[1]]) as f32 / 32768.0)
                                .sum::<f32>()
                                / channels as f32
                        })
                        .collect();
                    return (samples, rate);
                }
                _ => {}
            }
            cursor = body + size + (size % 2);
        }
    }
}
