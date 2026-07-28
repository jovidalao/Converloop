//! OAuth callback capture for subscription login (Claude Pro/Max, ChatGPT Codex):
//! the browser redirects to http://localhost:<port><path>. The webview cannot
//! listen on a socket, so Rust starts a one-shot loopback HTTP server, captures
//! ?code=&state=, returns a "you can close this" page, then resolves.
//!
//! PKCE and browser navigation stay in the WebView, but token exchange,
//! persistence and refresh live here so access/refresh tokens never return to
//! JavaScript after the authorization code is captured.

use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::TcpStream;
use std::time::{Duration, Instant};

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use serde::{Deserialize, Serialize};
use std::sync::LazyLock;

#[derive(Serialize)]
pub struct CallbackResult {
    pub code: String,
    pub state: String,
}

const SUCCESS_HTML: &str = "<!doctype html><meta charset=utf-8><title>登录完成</title>\
<body style=\"font-family:-apple-system,system-ui,sans-serif;display:flex;align-items:center;\
justify-content:center;height:100vh;margin:0;background:#1c1c1e;color:#f2f2f7\">\
<div style=\"text-align:center\"><h2 style=\"font-weight:600\">✓ 登录完成</h2>\
<p style=\"opacity:.7\">已捕获授权码,可以关闭此页面回到 app。</p></div>";

const REFRESH_SKEW_MS: i64 = 5 * 60 * 1000;
const ANTHROPIC_CLIENT_ID: &str = "9d1c250a-e61b-44d9-88ed-5944d1962f5e";
const ANTHROPIC_TOKEN_URL: &str = "https://platform.claude.com/v1/oauth/token";
const ANTHROPIC_REDIRECT_URI: &str = "http://localhost:53692/callback";
const OPENAI_CLIENT_ID: &str = "app_EMoamEEZ73f0CkXaXp7hrann";
const OPENAI_TOKEN_URL: &str = "https://auth.openai.com/oauth/token";
const OPENAI_REDIRECT_URI: &str = "http://localhost:1455/auth/callback";
const ANTHROPIC_ACCOUNT: &str = "claude-oauth_oauth";
const OPENAI_ACCOUNT: &str = "codex-oauth_oauth";

// Token refresh is rare and refresh tokens may rotate. Serializing it in the
// native process prevents the conversation and Tutor agents from refreshing
// the same account concurrently.
static OAUTH_REFRESH_LOCK: LazyLock<tokio::sync::Mutex<()>> =
    LazyLock::new(|| tokio::sync::Mutex::new(()));

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum OAuthProvider {
    ClaudeOauth,
    CodexOauth,
}

impl OAuthProvider {
    fn account(self) -> &'static str {
        match self {
            Self::ClaudeOauth => ANTHROPIC_ACCOUNT,
            Self::CodexOauth => OPENAI_ACCOUNT,
        }
    }

    fn client_id(self) -> &'static str {
        match self {
            Self::ClaudeOauth => ANTHROPIC_CLIENT_ID,
            Self::CodexOauth => OPENAI_CLIENT_ID,
        }
    }

    fn redirect_uri(self) -> &'static str {
        match self {
            Self::ClaudeOauth => ANTHROPIC_REDIRECT_URI,
            Self::CodexOauth => OPENAI_REDIRECT_URI,
        }
    }
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct StoredOAuthTokens {
    access: String,
    refresh: String,
    expires: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    account_id: Option<String>,
}

#[derive(Deserialize)]
struct OAuthTokenResponse {
    access_token: String,
    #[serde(default)]
    refresh_token: Option<String>,
    expires_in: i64,
}

pub struct OAuthAccess {
    pub access: String,
    pub account_id: Option<String>,
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64
}

fn openai_account_id(access: &str) -> Option<String> {
    let segment = access.split('.').nth(1)?;
    let decoded = URL_SAFE_NO_PAD.decode(segment).ok()?;
    let payload: serde_json::Value = serde_json::from_slice(&decoded).ok()?;
    payload
        .get("https://api.openai.com/auth")?
        .get("chatgpt_account_id")?
        .as_str()
        .map(str::to_string)
}

async fn post_oauth_token(
    provider: OAuthProvider,
    fields: &HashMap<String, String>,
) -> Result<OAuthTokenResponse, String> {
    let request = match provider {
        OAuthProvider::ClaudeOauth => crate::llm::HTTP.post(ANTHROPIC_TOKEN_URL).json(fields),
        OAuthProvider::CodexOauth => crate::llm::HTTP.post(OPENAI_TOKEN_URL).form(fields),
    };
    let response = request.send().await.map_err(|error| error.to_string())?;
    let status = response.status();
    let text = response.text().await.map_err(|error| error.to_string())?;
    if !status.is_success() {
        return Err(format!("HTTP {}: {}", status.as_u16(), text));
    }
    serde_json::from_str(&text).map_err(|_| "oauth_token_response_invalid".to_string())
}

async fn persist_token_response(
    app: tauri::AppHandle,
    provider: OAuthProvider,
    response: OAuthTokenResponse,
    previous: Option<&StoredOAuthTokens>,
) -> Result<StoredOAuthTokens, String> {
    let refresh = response
        .refresh_token
        .or_else(|| previous.map(|tokens| tokens.refresh.clone()))
        .filter(|token| !token.is_empty())
        .ok_or_else(|| "oauth_refresh_token_missing".to_string())?;
    let account_id = match provider {
        OAuthProvider::CodexOauth => openai_account_id(&response.access_token)
            .or_else(|| previous.and_then(|tokens| tokens.account_id.clone())),
        OAuthProvider::ClaudeOauth => None,
    };
    let tokens = StoredOAuthTokens {
        access: response.access_token,
        refresh,
        expires: now_ms() + response.expires_in * 1000 - REFRESH_SKEW_MS,
        account_id,
    };
    let serialized =
        serde_json::to_string(&tokens).map_err(|_| "oauth_token_response_invalid".to_string())?;
    crate::secrets::write_secret(app, provider.account().to_string(), serialized).await?;
    Ok(tokens)
}

#[tauri::command]
pub async fn oauth_exchange_and_store(
    app: tauri::AppHandle,
    provider: OAuthProvider,
    form: HashMap<String, String>,
) -> Result<(), String> {
    if form.get("grant_type").map(String::as_str) != Some("authorization_code")
        || form.get("client_id").map(String::as_str) != Some(provider.client_id())
        || form.get("redirect_uri").map(String::as_str) != Some(provider.redirect_uri())
        || form.get("code").is_none_or(String::is_empty)
        || form.get("code_verifier").is_none_or(String::is_empty)
    {
        return Err("oauth_exchange_invalid".to_string());
    }
    let response = post_oauth_token(provider, &form).await?;
    persist_token_response(app, provider, response, None).await?;
    Ok(())
}

pub async fn resolve_oauth_access(
    app: tauri::AppHandle,
    provider: OAuthProvider,
) -> Result<OAuthAccess, String> {
    let _refresh_guard = OAUTH_REFRESH_LOCK.lock().await;
    let raw = crate::secrets::read_secret(app.clone(), provider.account().to_string())
        .await?
        .ok_or_else(|| "secret_not_found".to_string())?;
    let mut tokens: StoredOAuthTokens =
        serde_json::from_str(&raw).map_err(|_| "oauth_tokens_invalid".to_string())?;
    if now_ms() >= tokens.expires {
        let fields = match provider {
            OAuthProvider::ClaudeOauth => HashMap::from([
                ("grant_type".to_string(), "refresh_token".to_string()),
                ("client_id".to_string(), ANTHROPIC_CLIENT_ID.to_string()),
                ("refresh_token".to_string(), tokens.refresh.clone()),
            ]),
            OAuthProvider::CodexOauth => HashMap::from([
                ("grant_type".to_string(), "refresh_token".to_string()),
                ("refresh_token".to_string(), tokens.refresh.clone()),
                ("client_id".to_string(), OPENAI_CLIENT_ID.to_string()),
            ]),
        };
        let response = post_oauth_token(provider, &fields).await?;
        tokens = persist_token_response(app, provider, response, Some(&tokens)).await?;
    }
    Ok(OAuthAccess {
        access: tokens.access,
        account_id: tokens.account_id,
    })
}

/// detail may come from a callback query error parameter, so escape before HTML insertion.
fn html_escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

fn error_html(detail: &str) -> String {
    let detail = html_escape(detail);
    format!(
        "<!doctype html><meta charset=utf-8><title>登录失败</title>\
<body style=\"font-family:-apple-system,system-ui,sans-serif;display:flex;align-items:center;\
justify-content:center;height:100vh;margin:0;background:#1c1c1e;color:#f2f2f7\">\
<div style=\"text-align:center\"><h2 style=\"font-weight:600\">登录未完成</h2>\
<p style=\"opacity:.7\">{detail}</p></div>"
    )
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

/// Minimal URL decode: %XX -> byte, + -> space. code/state are usually URL-safe,
/// but decoding handles padding or occasional special chars without misalignment.
fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'%' if i + 2 < bytes.len() => match (hex_val(bytes[i + 1]), hex_val(bytes[i + 2])) {
                (Some(h), Some(l)) => {
                    out.push((h << 4) | l);
                    i += 3;
                }
                _ => {
                    out.push(bytes[i]);
                    i += 1;
                }
            },
            b'+' => {
                out.push(b' ');
                i += 1;
            }
            c => {
                out.push(c);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn parse_query(query: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    for pair in query.split('&') {
        if pair.is_empty() {
            continue;
        }
        let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
        map.insert(percent_decode(k), percent_decode(v));
    }
    map
}

/// Extract (path, query) from a request line like "GET /callback?a=b HTTP/1.1".
fn parse_target(line: &str) -> Option<(String, String)> {
    let mut parts = line.split_whitespace();
    let _method = parts.next()?;
    let target = parts.next()?;
    Some(match target.split_once('?') {
        Some((p, q)) => (p.to_string(), q.to_string()),
        None => (target.to_string(), String::new()),
    })
}

/// Read until the first CRLF and return the request line; browser callbacks only need that line.
fn read_request_line(stream: &mut TcpStream) -> Option<String> {
    stream
        .set_read_timeout(Some(Duration::from_secs(5)))
        .ok();
    let mut buf = [0u8; 2048];
    let mut data = Vec::new();
    loop {
        match stream.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => {
                data.extend_from_slice(&buf[..n]);
                if let Some(pos) = data.windows(2).position(|w| w == b"\r\n") {
                    return Some(String::from_utf8_lossy(&data[..pos]).into_owned());
                }
                if data.len() > 8192 {
                    break;
                }
            }
            Err(_) => break,
        }
    }
    String::from_utf8_lossy(&data)
        .lines()
        .next()
        .map(str::to_string)
}

fn write_response(stream: &mut TcpStream, status: u16, body: &str) {
    let reason = match status {
        200 => "OK",
        400 => "Bad Request",
        _ => "Not Found",
    };
    let res = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: text/html; charset=utf-8\r\n\
Content-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(res.as_bytes());
    let _ = stream.flush();
}

/// Bind 127.0.0.1:port and poll nonblocking accept until a matching path arrives
/// or the timeout expires. Non-matching paths (favicon, etc.) get 404 and keep waiting;
/// an error query parameter returns Err.
fn listen_once(port: u16, path: &str, timeout_secs: u64) -> Result<CallbackResult, String> {
    let addr = format!("127.0.0.1:{port}");
    let listener = std::net::TcpListener::bind(&addr)
        .map_err(|e| format!("无法绑定 OAuth 回调端口 {addr}(可能被占用):{e}"))?;
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let deadline = Instant::now() + Duration::from_secs(timeout_secs);

    loop {
        match listener.accept() {
            Ok((mut stream, _)) => {
                stream.set_nonblocking(false).ok();
                let Some((req_path, query)) =
                    read_request_line(&mut stream).as_deref().and_then(parse_target)
                else {
                    write_response(&mut stream, 400, &error_html("无法解析回调请求。"));
                    continue;
                };
                if req_path != path {
                    write_response(&mut stream, 404, "Not found");
                    continue;
                }
                let params = parse_query(&query);
                if let Some(err) = params.get("error") {
                    write_response(&mut stream, 400, &error_html(err));
                    return Err(format!("授权失败:{err}"));
                }
                match (params.get("code"), params.get("state")) {
                    (Some(code), Some(state)) => {
                        write_response(&mut stream, 200, SUCCESS_HTML);
                        return Ok(CallbackResult {
                            code: code.clone(),
                            state: state.clone(),
                        });
                    }
                    _ => {
                        write_response(&mut stream, 400, &error_html("回调缺少 code 或 state。"));
                        return Err("OAuth 回调缺少 code 或 state".into());
                    }
                }
            }
            Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                if Instant::now() >= deadline {
                    return Err("等待 OAuth 回调超时(可重试登录)".into());
                }
                std::thread::sleep(Duration::from_millis(120));
            }
            Err(e) => return Err(e.to_string()),
        }
    }
}

/// Wait once for an OAuth browser callback. The frontend starts this listener
/// before opening the auth URL; after browser login redirects to
/// 127.0.0.1:<port><path>, this captures code/state.
#[tauri::command]
pub async fn oauth_listen(
    port: u16,
    path: String,
    timeout_secs: u64,
) -> Result<CallbackResult, String> {
    tauri::async_runtime::spawn_blocking(move || listen_once(port, &path, timeout_secs))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_openai_account_id_without_exposing_the_token() {
        let payload = serde_json::json!({
            "https://api.openai.com/auth": {
                "chatgpt_account_id": "account-123"
            }
        });
        let encoded = URL_SAFE_NO_PAD.encode(serde_json::to_vec(&payload).unwrap());
        let jwt = format!("header.{encoded}.signature");
        assert_eq!(openai_account_id(&jwt).as_deref(), Some("account-123"));
    }

    #[test]
    fn stored_tokens_keep_the_legacy_camel_case_shape() {
        let tokens = StoredOAuthTokens {
            access: "access".into(),
            refresh: "refresh".into(),
            expires: 123,
            account_id: Some("account".into()),
        };
        let json = serde_json::to_string(&tokens).unwrap();
        assert!(json.contains("\"accountId\""));
        let decoded: StoredOAuthTokens = serde_json::from_str(&json).unwrap();
        assert_eq!(decoded.account_id.as_deref(), Some("account"));
    }

    #[test]
    fn provider_accounts_are_fixed_in_native_code() {
        assert_eq!(OAuthProvider::ClaudeOauth.account(), ANTHROPIC_ACCOUNT);
        assert_eq!(OAuthProvider::CodexOauth.account(), OPENAI_ACCOUNT);
    }
}
