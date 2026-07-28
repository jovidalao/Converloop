//! Speech-to-text (STT). OpenAI-compatible engines send HTTP through Rust, like
//! llm.rs, to bypass webview CORS. The frontend records with MediaRecorder and
//! passes base64 audio here:
//! - `stt_transcribe`: one multipart upload to /audio/transcriptions.
//!   Do not pin a language; native/mixed-language input is core, so let the endpoint detect it.
//!
//! Soniox real-time audio is captured in the WebView, but its WebSocket lives in
//! Rust so the Keychain credential never crosses the native IPC boundary.
use base64::Engine;
use futures_util::{future::select, pin_mut, FutureExt, SinkExt, StreamExt};
use serde::Deserialize;
use std::collections::HashMap;
use std::sync::LazyLock;
use tauri::ipc::Channel;
use tokio::sync::{mpsc, Mutex};
use tokio_tungstenite::{connect_async, tungstenite::Message};

const SONIOX_WS_URL: &str = "wss://stt-rt.soniox.com/transcribe-websocket";
const SONIOX_ACCOUNT: &str = "soniox_stt_api_key";

enum RealtimeCommand {
    Audio(Vec<u8>),
    Finish,
    Cancel,
}

static REALTIME_SESSIONS: LazyLock<Mutex<HashMap<String, mpsc::UnboundedSender<RealtimeCommand>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

fn realtime_error(message: impl Into<String>) -> String {
    serde_json::json!({
        "error_code": -1,
        "error_message": message.into(),
    })
    .to_string()
}

#[tauri::command]
pub async fn stt_realtime_start(
    app: tauri::AppHandle,
    credential_account: String,
    model: String,
    sample_rate: u32,
    language_hints: Vec<String>,
    on_event: Channel<String>,
) -> Result<String, String> {
    if credential_account != SONIOX_ACCOUNT || model.trim().is_empty() || sample_rate == 0 {
        return Err("credential_request_invalid".to_string());
    }
    let api_key = crate::secrets::read_secret(app, credential_account)
        .await?
        .ok_or_else(|| "secret_not_found".to_string())?;
    let (mut socket, _) = connect_async(SONIOX_WS_URL)
        .await
        .map_err(|error| format!("Soniox connection failed: {error}"))?;
    let mut config = serde_json::json!({
        "api_key": api_key,
        "model": model,
        "audio_format": "pcm_s16le",
        "sample_rate": sample_rate,
        "num_channels": 1,
        "enable_language_identification": true,
    });
    if !language_hints.is_empty() {
        config["language_hints"] = serde_json::json!(language_hints);
    }
    socket
        .send(Message::Text(config.to_string().into()))
        .await
        .map_err(|error| format!("Soniox configuration failed: {error}"))?;

    let session_id = format!("{:032x}", rand::random::<u128>());
    let (sender, mut receiver) = mpsc::unbounded_channel();
    REALTIME_SESSIONS
        .lock()
        .await
        .insert(session_id.clone(), sender);
    let task_session_id = session_id.clone();
    tauri::async_runtime::spawn(async move {
        let (mut writer, mut reader) = socket.split();
        let mut stopping = false;
        loop {
            let command = receiver.recv().fuse();
            let message = reader.next().fuse();
            pin_mut!(command, message);
            match select(command, message).await {
                futures_util::future::Either::Left((command, _)) => match command {
                    Some(RealtimeCommand::Audio(bytes)) if !stopping => {
                        if let Err(error) = writer.send(Message::Binary(bytes.into())).await {
                            let _ = on_event.send(realtime_error(error.to_string()));
                            break;
                        }
                    }
                    Some(RealtimeCommand::Finish) => {
                        stopping = true;
                        if let Err(error) = writer.send(Message::Text("".into())).await {
                            let _ = on_event.send(realtime_error(error.to_string()));
                            break;
                        }
                    }
                    Some(RealtimeCommand::Cancel) | None => {
                        let _ = writer.close().await;
                        break;
                    }
                    Some(RealtimeCommand::Audio(_)) => {}
                },
                futures_util::future::Either::Right((message, _)) => match message {
                    Some(Ok(Message::Text(text))) => {
                        let text = text.to_string();
                        let finished = serde_json::from_str::<serde_json::Value>(&text)
                            .ok()
                            .and_then(|value| value.get("finished").and_then(|v| v.as_bool()))
                            .unwrap_or(false);
                        let _ = on_event.send(text);
                        if finished {
                            break;
                        }
                    }
                    Some(Ok(Message::Close(_))) | None => {
                        if stopping {
                            let _ =
                                on_event.send(serde_json::json!({ "finished": true }).to_string());
                        } else {
                            let _ = on_event.send(realtime_error("Soniox connection closed"));
                        }
                        break;
                    }
                    Some(Ok(_)) => {}
                    Some(Err(error)) => {
                        let _ = on_event.send(realtime_error(error.to_string()));
                        break;
                    }
                },
            }
        }
        REALTIME_SESSIONS.lock().await.remove(&task_session_id);
    });
    Ok(session_id)
}

async fn realtime_sender(
    session_id: &str,
) -> Result<mpsc::UnboundedSender<RealtimeCommand>, String> {
    REALTIME_SESSIONS
        .lock()
        .await
        .get(session_id)
        .cloned()
        .ok_or_else(|| "stt_realtime_session_not_found".to_string())
}

#[tauri::command]
pub async fn stt_realtime_send(session_id: String, audio_b64: String) -> Result<(), String> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(audio_b64)
        .map_err(|_| "invalid audio payload".to_string())?;
    if bytes.len() > 1024 * 1024 {
        return Err("audio payload too large".to_string());
    }
    realtime_sender(&session_id)
        .await?
        .send(RealtimeCommand::Audio(bytes))
        .map_err(|_| "stt_realtime_session_closed".to_string())
}

#[tauri::command]
pub async fn stt_realtime_finish(session_id: String) -> Result<(), String> {
    realtime_sender(&session_id)
        .await?
        .send(RealtimeCommand::Finish)
        .map_err(|_| "stt_realtime_session_closed".to_string())
}

#[tauri::command]
pub async fn stt_realtime_cancel(session_id: String) -> Result<(), String> {
    if let Some(sender) = REALTIME_SESSIONS.lock().await.remove(&session_id) {
        let _ = sender.send(RealtimeCommand::Cancel);
    }
    Ok(())
}

#[derive(Deserialize)]
struct TranscriptionResponse {
    text: String,
}

#[tauri::command]
pub async fn stt_transcribe(
    app: tauri::AppHandle,
    base_url: String,
    credential_account: String,
    model: String,
    audio_b64: String,
    mime: String,
    file_name: String,
) -> Result<String, String> {
    if credential_account != "stt_api_key" {
        return Err("credential_request_invalid".to_string());
    }
    let api_key = crate::secrets::read_secret(app, credential_account)
        .await?
        .ok_or_else(|| "secret_not_found".to_string())?;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(audio_b64)
        .map_err(|e| format!("invalid audio payload: {e}"))?;

    let part = reqwest::multipart::Part::bytes(bytes)
        .file_name(file_name)
        .mime_str(&mime)
        .map_err(|e| format!("invalid mime: {e}"))?;
    let form = reqwest::multipart::Form::new()
        .part("file", part)
        .text("model", model)
        .text("response_format", "json");

    let url = format!(
        "{}/audio/transcriptions",
        base_url.trim_end_matches('/')
    );
    let resp = reqwest::Client::new()
        .post(&url)
        .bearer_auth(api_key)
        .multipart(form)
        .send()
        .await
        .map_err(|e| format!("request failed: {e}"))?;

    let status = resp.status();
    let body = resp
        .text()
        .await
        .map_err(|e| format!("read body failed: {e}"))?;
    if !status.is_success() {
        // Truncate error bodies so a whole HTML page does not flood the frontend error bar.
        let snippet: String = body.chars().take(300).collect();
        return Err(format!("STT HTTP {status}: {snippet}"));
    }

    let parsed: TranscriptionResponse =
        serde_json::from_str(&body).map_err(|e| format!("unexpected response: {e}"))?;
    Ok(parsed.text)
}
