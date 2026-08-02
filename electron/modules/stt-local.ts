import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { net } from "electron";
import type { CommandArgs, CommandChannel } from "../ipc";
import { configPath } from "../paths";

// Local speech-to-text via sherpa-onnx offline inference, with two engines:
//  - parakeet: NVIDIA Parakeet TDT 0.6B V3 (transducer). 25 European languages, no CJK.
//  - qwen3: Qwen3-ASR 0.6B int8 (LLM decoding). 30+ languages including Chinese/Cantonese.
//
// Unlike the cloud engines in stt.ts, these run on the device: no key and no
// network after the download.
//
// Both models are batch-only: the renderer's AudioWorklet captures the whole
// utterance as s16le PCM (base64), which is decoded to f32, resampled to 16k if
// needed, trimmed with Silero VAD, then run through one offline pass.
//
// Models are not bundled. They download on demand into the app config directory
// beside SQLite. Recognizers are lazily built and cached, and only one engine
// stays resident because keeping both exceeds 2GB.

// Loaded lazily: importing the addon maps a large native library that a session
// without local STT should never pay for.
type SherpaModule = typeof import("sherpa-onnx-node");
let sherpa: Promise<SherpaModule> | null = null;
function loadSherpa(): Promise<SherpaModule> {
  sherpa ??= import("sherpa-onnx-node");
  return sherpa;
}

/** HF base URL plus a per-file list, avoiding a tar.bz2 extraction dependency. */
interface LocalModelSpec {
  /** Model directory under the app config directory. */
  dir: string;
  hfBase: string;
  files: string[];
}

const PARAKEET: LocalModelSpec = {
  dir: "models/parakeet-tdt-0.6b-v3",
  hfBase:
    "https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/resolve/main",
  files: [
    "encoder.int8.onnx",
    "decoder.int8.onnx",
    "joiner.int8.onnx",
    "tokens.txt",
  ],
};

const QWEN3: LocalModelSpec = {
  dir: "models/qwen3-asr-0.6b-int8",
  hfBase:
    "https://huggingface.co/csukuangfj2/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25/resolve/main",
  files: [
    "conv_frontend.onnx",
    "encoder.int8.onnx",
    "decoder.int8.onnx",
    "tokenizer/merges.txt",
    "tokenizer/vocab.json",
    "tokenizer/tokenizer_config.json",
  ],
};

// Silero VAD v5, used only to cut leading/trailing silence before recognition.
// Both engines cost roughly linearly in audio length, and push-to-talk
// recordings routinely carry a second of dead air at each end. About 2MB, so it
// downloads alongside whichever engine the learner picks.
const SILERO_VAD: LocalModelSpec = {
  dir: "models/silero-vad",
  hfBase: "https://huggingface.co/csukuangfj/vad/resolve/main",
  files: ["silero_vad_v5.onnx"],
};

function specFor(engine: string): LocalModelSpec {
  if (engine === "parakeet") return PARAKEET;
  if (engine === "qwen3") return QWEN3;
  throw new Error(`未知本地 STT 引擎: ${engine}`);
}

const TARGET_SAMPLE_RATE = 16_000;

function modelDir(spec: LocalModelSpec): string {
  return configPath(...spec.dir.split("/"));
}

function filesPresent(spec: LocalModelSpec): boolean {
  const dir = modelDir(spec);
  return spec.files.every((file) => fs.existsSync(path.join(dir, file)));
}

interface DownloadProgress {
  file: string;
  fileIndex: number;
  fileCount: number;
  received: number;
  total: number;
}

/**
 * Download model files one by one. Writes are atomic (.part then rename) and
 * existing files are skipped, which gives whole-file resume on retry — and lets
 * an install predating the VAD model pick it up from the same button without
 * refetching gigabytes.
 *
 * The VAD model goes first because it is small: the first progress event arrives
 * almost immediately instead of after the first 200MB shard.
 */
async function downloadModel(
  engine: string,
  onProgress?: CommandChannel<DownloadProgress>,
): Promise<void> {
  const spec = specFor(engine);
  const plan = [
    ...SILERO_VAD.files.map((file) => ({ spec: SILERO_VAD, file })),
    ...spec.files.map((file) => ({ spec, file })),
  ];

  for (const [index, item] of plan.entries()) {
    const destination = path.join(modelDir(item.spec), item.file);
    if (fs.existsSync(destination)) continue;
    // The file list may contain subdirectories, such as qwen3's tokenizer/.
    fs.mkdirSync(path.dirname(destination), { recursive: true });

    const response = await net.fetch(`${item.spec.hfBase}/${item.file}`);
    if (!response.ok) {
      throw new Error(`下载 ${item.file} HTTP ${response.status}`);
    }
    const total = Number(response.headers.get("content-length") ?? 0);
    const temporary = `${destination}.part`;
    let received = 0;
    // Throttled to about every 1MB so progress does not flood the IPC channel.
    let sinceEmit = 0;

    const body = response.body;
    if (!body) throw new Error(`下载 ${item.file} 失败: 响应为空`);
    const source = Readable.fromWeb(
      body as Parameters<typeof Readable.fromWeb>[0],
    );
    source.on("data", (chunk: Buffer) => {
      received += chunk.length;
      sinceEmit += chunk.length;
      if (sinceEmit < 1_000_000) return;
      sinceEmit = 0;
      onProgress?.send({
        file: item.file,
        fileIndex: index + 1,
        fileCount: plan.length,
        received,
        total,
      });
    });

    try {
      await pipeline(source, fs.createWriteStream(temporary));
    } catch (error) {
      fs.rmSync(temporary, { force: true });
      throw new Error(
        `下载 ${item.file} 中断: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
    fs.renameSync(temporary, destination);
    onProgress?.send({
      file: item.file,
      fileIndex: index + 1,
      fileCount: plan.length,
      received: Math.max(total, received),
      total,
    });
  }
}

type Recognizer = InstanceType<SherpaModule["OfflineRecognizer"]>;

/**
 * Lazy recognizer tagged with its engine. Switching engines drops the old one
 * first (Parakeet ~0.7GB + Qwen3 ~1.5GB cannot both stay resident).
 */
let recognizer: { engine: string; instance: Recognizer } | null = null;

/**
 * Built on a worker thread rather than the main thread: loading either model
 * takes seconds, and this process also drives the window.
 */
async function buildRecognizer(
  engine: string,
  dir: string,
): Promise<Recognizer> {
  const { OfflineRecognizer } = await loadSherpa();
  const file = (name: string) => path.join(dir, name);
  if (engine === "qwen3") {
    // LLM decoding engine: the tokenizer points at the directory holding
    // vocab.json/merges.txt, and feature_dim is 128 rather than transducer's 80.
    return OfflineRecognizer.createAsync({
      featConfig: { sampleRate: TARGET_SAMPLE_RATE, featureDim: 128 },
      modelConfig: {
        qwen3Asr: {
          convFrontend: file("conv_frontend.onnx"),
          encoder: file("encoder.int8.onnx"),
          decoder: file("decoder.int8.onnx"),
          tokenizer: file("tokenizer"),
          // The 128-token default truncates longer recordings.
          maxNewTokens: 256,
        },
        numThreads: 1,
      },
    });
  }
  return OfflineRecognizer.createAsync({
    featConfig: { sampleRate: TARGET_SAMPLE_RATE, featureDim: 80 },
    modelConfig: {
      transducer: {
        encoder: file("encoder.int8.onnx"),
        decoder: file("decoder.int8.onnx"),
        joiner: file("joiner.int8.onnx"),
      },
      tokens: file("tokens.txt"),
      numThreads: 1,
    },
  });
}

/**
 * Linear resampling to 16k. The renderer already requests 16k capture; this is
 * only a fallback for a browser that ignores AudioContext.sampleRate, and ASR is
 * not very sensitive to the slight distortion.
 */
function resampleTo16k(samples: Float32Array, fromRate: number): Float32Array {
  if (fromRate === TARGET_SAMPLE_RATE || samples.length === 0) return samples;
  const ratio = TARGET_SAMPLE_RATE / fromRate;
  const length = Math.round(samples.length * ratio);
  const out = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    const source = i / ratio;
    const j = Math.floor(source);
    const fraction = source - j;
    const a = samples[Math.min(j, samples.length - 1)];
    const b = samples[Math.min(j + 1, samples.length - 1)];
    out[i] = a + (b - a) * fraction;
  }
  return out;
}

/** Silero v5 expects 512-sample windows at 16k. */
const VAD_WINDOW = 512;
/** Segments are drained while feeding, so this only has to exceed one max_speech_duration. */
const VAD_BUFFER_SECONDS = 30;
/**
 * Keep 150ms around the detected speech: VAD boundaries clip weak onsets and
 * final consonants, exactly the detail the ASR models need.
 */
const VAD_PAD_SAMPLES = Math.floor((TARGET_SAMPLE_RATE * 15) / 100);
/**
 * Below 100ms of kept audio the detection is likelier wrong than the recording
 * is to be that short, so the trim is discarded.
 */
const VAD_MIN_KEPT_SAMPLES = Math.floor(TARGET_SAMPLE_RATE / 10);

let vad: InstanceType<SherpaModule["Vad"]> | null = null;

function vadModelPath(): string {
  return path.join(modelDir(SILERO_VAD), SILERO_VAD.files[0]);
}

/**
 * Outer bounds of the detected speech, padded and clamped to the recording.
 * Interior pauses are deliberately kept: a learner hesitating mid-sentence is
 * normal, and splicing those out would change what the model hears.
 * `null` means no usable speech was found, i.e. transcribe the audio unchanged.
 */
export function speechSpan(
  segments: { start: number; length: number }[],
  total: number,
  pad: number,
): { start: number; end: number } | null {
  if (segments.length === 0) return null;
  const first = Math.min(...segments.map((segment) => segment.start));
  const last = Math.max(
    ...segments.map((segment) => segment.start + segment.length),
  );
  const start = Math.max(0, first - pad);
  const end = Math.min(last + pad, total);
  if (end - start < VAD_MIN_KEPT_SAMPLES) return null;
  return { start, end };
}

/**
 * Trim silence around the utterance. Every failure path returns null so the
 * caller falls back to the original audio: endpointing is an optimization, never
 * a gate on being able to transcribe.
 */
function trimToSpeech(
  Vad: SherpaModule["Vad"],
  samples: Float32Array,
): Float32Array | null {
  try {
    vad ??= new Vad(
      {
        sileroVad: {
          model: vadModelPath(),
          threshold: 0.5,
          minSilenceDuration: 0.5,
          // Below sherpa's 0.25 default: a one-word answer such as "Yes" is a
          // legitimate learner turn and must not be detected away.
          minSpeechDuration: 0.1,
          windowSize: VAD_WINDOW,
          maxSpeechDuration: 20.0,
        },
        sampleRate: TARGET_SAMPLE_RATE,
        numThreads: 1,
      },
      VAD_BUFFER_SECONDS,
    );
    vad.clear();
    vad.reset();

    const segments: { start: number; length: number }[] = [];
    const drain = () => {
      while (!vad?.isEmpty()) {
        const segment = vad?.front();
        if (!segment) break;
        segments.push({
          start: Math.max(0, segment.start),
          length: Math.max(0, segment.samples.length),
        });
        vad?.pop();
      }
    };
    for (let offset = 0; offset < samples.length; offset += VAD_WINDOW) {
      vad.acceptWaveform(samples.subarray(offset, offset + VAD_WINDOW));
      // Draining as we go keeps the detector's buffer bounded however long the
      // recording is.
      drain();
    }
    vad.flush();
    drain();

    const span = speechSpan(segments, samples.length, VAD_PAD_SAMPLES);
    return span ? samples.subarray(span.start, span.end) : null;
  } catch {
    return null;
  }
}

// Decoding is serialized: the recognizer holds internal state and only one
// engine is resident, so overlapping utterances would contend for both.
let decodeChain: Promise<unknown> = Promise.resolve();

async function runTranscription(args: CommandArgs): Promise<string> {
  const engine = String(args.engine ?? "");
  const spec = specFor(engine);
  if (!filesPresent(spec)) throw new Error("本地模型尚未下载");

  const bytes = Buffer.from(String(args.pcmS16leB64 ?? ""), "base64");
  // s16le bytes -> f32 in [-1, 1]
  const raw = new Float32Array(Math.floor(bytes.length / 2));
  for (let i = 0; i < raw.length; i += 1) {
    raw[i] = bytes.readInt16LE(i * 2) / 32768;
  }

  let samples = resampleTo16k(
    raw,
    Number(args.sampleRate ?? TARGET_SAMPLE_RATE),
  );
  // Absent on installs that predate the VAD model; recognition still works.
  if (fs.existsSync(vadModelPath())) {
    const { Vad } = await loadSherpa();
    samples = trimToSpeech(Vad, samples) ?? samples;
  }

  if (recognizer?.engine !== engine) {
    // Drop the old engine before loading the new one, so two models are never
    // resident at once.
    recognizer = null;
    recognizer = {
      engine,
      instance: await buildRecognizer(engine, modelDir(spec)),
    };
  }
  const stream = recognizer.instance.createStream();
  stream.acceptWaveform({ samples, sampleRate: TARGET_SAMPLE_RATE });
  // decodeAsync runs the CPU-heavy pass off the main thread, which is what keeps
  // the window responsive while a long utterance is recognized.
  const result = await recognizer.instance.decodeAsync(stream);
  if (!result) throw new Error("本地引擎识别无结果");
  return (result.text ?? "").trim();
}

function transcribeLocal(args: CommandArgs): Promise<string> {
  const next = decodeChain.then(() => runTranscription(args));
  decodeChain = next.catch(() => {});
  return next;
}

export const sttLocalCommands = {
  /** Whether this engine's model files are complete; drives UI state and gating. */
  local_asr_model_status: (args: CommandArgs) =>
    filesPresent(specFor(String(args.engine ?? ""))),

  local_asr_download_model: (args: CommandArgs) =>
    downloadModel(
      String(args.engine ?? ""),
      args.onProgress as CommandChannel<DownloadProgress> | undefined,
    ),

  stt_transcribe_local: (args: CommandArgs) => transcribeLocal(args),
};
