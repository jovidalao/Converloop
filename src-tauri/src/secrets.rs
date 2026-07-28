//! BYOK credentials stored in the operating-system credential vault.
//!
//! New writes use macOS Keychain, Windows Credential Manager, or Secret
//! Service on Linux through `keyring`. The previous device-bound encrypted
//! `secrets.json` file is read only for one-time migration: once an account is
//! copied successfully into the OS vault, its legacy entry is removed.
//!
//! The WebView may set/delete a credential or query whether it exists, but only
//! native Rust code can read the secret value. Vault calls are blocking
//! platform IPC, so commands run them on a blocking worker rather than the
//! webview/main thread.

use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};

use base64::{engine::general_purpose::STANDARD as B64, Engine};
use chacha20poly1305::aead::{Aead, KeyInit};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use keyring::{Entry, Error as KeyringError};
use sha2::{Digest, Sha256};
use tauri::Manager;

// Keep the original service identifier from the first keyring-backed release;
// keyring v2/v3 entries are forward compatible and changing this string would
// strand credentials already stored in a user's OS vault.
const SERVICE: &str = "lang-agent";
const KEY_FILE: &str = "secret.key";
const STORE_FILE: &str = "secrets.json";
const NONCE_LEN: usize = 24;

// Process-lifetime cache. The OS vault remains the durable source of truth;
// this prevents every status badge and concurrent agent from asking Keychain
// for the same present or absent credential again. App-owned set/delete calls
// update the cache immediately.
static SECRET_CACHE: LazyLock<Mutex<HashMap<String, Option<String>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));
static VAULT_READ_LOCK: LazyLock<tokio::sync::Mutex<()>> =
    LazyLock::new(|| tokio::sync::Mutex::new(()));

#[derive(Debug, PartialEq, Eq)]
enum VaultError {
    NotFound,
    Unavailable,
}

trait CredentialVault {
    fn get(&self, account: &str) -> Result<String, VaultError>;
    fn set(&self, account: &str, secret: &str) -> Result<(), VaultError>;
    fn delete(&self, account: &str) -> Result<(), VaultError>;
}

trait LegacySecretStore {
    fn get(&self, account: &str) -> Result<Option<String>, String>;
    fn delete(&self, account: &str) -> Result<(), String>;
}

struct OsCredentialVault;

impl OsCredentialVault {
    fn entry(account: &str) -> Result<Entry, VaultError> {
        Entry::new(SERVICE, account).map_err(|_| VaultError::Unavailable)
    }
}

impl CredentialVault for OsCredentialVault {
    fn get(&self, account: &str) -> Result<String, VaultError> {
        Self::entry(account)?
            .get_password()
            .map_err(|error| match error {
                KeyringError::NoEntry => VaultError::NotFound,
                _ => VaultError::Unavailable,
            })
    }

    fn set(&self, account: &str, secret: &str) -> Result<(), VaultError> {
        Self::entry(account)?
            .set_password(secret)
            .map_err(|_| VaultError::Unavailable)
    }

    fn delete(&self, account: &str) -> Result<(), VaultError> {
        Self::entry(account)?
            .delete_credential()
            .map_err(|error| match error {
                KeyringError::NoEntry => VaultError::NotFound,
                _ => VaultError::Unavailable,
            })
    }
}

struct FileLegacyStore<'a> {
    app: &'a tauri::AppHandle,
}

fn config_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_config_dir()
        .map_err(|_| "secret_legacy_config_dir_failed".to_string())
}

fn write_private(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let mut options = fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options
        .open(path)
        .map_err(|_| "secret_legacy_write_failed".to_string())?;
    file.write_all(bytes)
        .map_err(|_| "secret_legacy_write_failed".to_string())?;
    file.sync_all()
        .map_err(|_| "secret_legacy_write_failed".to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(path, fs::Permissions::from_mode(0o600))
            .map_err(|_| "secret_legacy_permissions_failed".to_string())?;
    }
    Ok(())
}

fn read_legacy_store(app: &tauri::AppHandle) -> Result<HashMap<String, String>, String> {
    let path = config_dir(app)?.join(STORE_FILE);
    match fs::read_to_string(path) {
        Ok(json) => {
            serde_json::from_str(&json).map_err(|_| "secret_legacy_store_corrupt".to_string())
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(HashMap::new()),
        Err(_) => Err("secret_legacy_read_failed".to_string()),
    }
}

fn legacy_cipher(app: &tauri::AppHandle) -> Result<XChaCha20Poly1305, String> {
    let key_path = config_dir(app)?.join(KEY_FILE);
    let key_file = fs::read(key_path).map_err(|_| "secret_legacy_key_missing".to_string())?;
    if key_file.len() != 32 {
        return Err("secret_legacy_key_corrupt".to_string());
    }
    let machine = machine_uid::get().unwrap_or_default();
    let mut digest = Sha256::new();
    digest.update(key_file);
    digest.update(machine.as_bytes());
    digest.update(b"lang-agent-secrets-v1");
    XChaCha20Poly1305::new_from_slice(&digest.finalize())
        .map_err(|_| "secret_legacy_key_invalid".to_string())
}

fn decrypt_legacy(app: &tauri::AppHandle, encoded: &str) -> Result<String, String> {
    let blob = B64
        .decode(encoded)
        .map_err(|_| "secret_legacy_ciphertext_corrupt".to_string())?;
    if blob.len() <= NONCE_LEN {
        return Err("secret_legacy_ciphertext_corrupt".to_string());
    }
    let (nonce_bytes, ciphertext) = blob.split_at(NONCE_LEN);
    let plaintext = legacy_cipher(app)?
        .decrypt(XNonce::from_slice(nonce_bytes), ciphertext)
        .map_err(|_| "secret_legacy_decrypt_failed".to_string())?;
    String::from_utf8(plaintext).map_err(|_| "secret_legacy_plaintext_invalid".to_string())
}

impl LegacySecretStore for FileLegacyStore<'_> {
    fn get(&self, account: &str) -> Result<Option<String>, String> {
        let store = read_legacy_store(self.app)?;
        store
            .get(account)
            .map(|encoded| decrypt_legacy(self.app, encoded))
            .transpose()
    }

    fn delete(&self, account: &str) -> Result<(), String> {
        let directory = config_dir(self.app)?;
        let store_path = directory.join(STORE_FILE);
        let key_path = directory.join(KEY_FILE);
        let mut store = read_legacy_store(self.app)?;
        if store.remove(account).is_none() {
            return Ok(());
        }
        if store.is_empty() {
            match fs::remove_file(&store_path) {
                Ok(()) => {}
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
                Err(_) => return Err("secret_legacy_cleanup_failed".to_string()),
            }
            // The keyfile has no use once every legacy credential has migrated.
            let _ = fs::remove_file(key_path);
            return Ok(());
        }
        let json = serde_json::to_string_pretty(&store)
            .map_err(|_| "secret_legacy_store_corrupt".to_string())?;
        write_private(&store_path, json.as_bytes())
    }
}

fn validate_account(account: &str) -> Result<(), String> {
    if !matches!(
        account,
        "openai_api_key"
            | "gemini_api_key"
            | "anthropic_api_key"
            | "deepseek_api_key"
            | "openrouter_api_key"
            | "xai_api_key"
            | "mistral_api_key"
            | "qwen_api_key"
            | "moonshot_api_key"
            | "glm_api_key"
            | "minimax_api_key"
            | "claude-oauth_oauth"
            | "codex-oauth_oauth"
            | "soniox_stt_api_key"
            | "stt_api_key"
            | "mimo_tts_api_key"
    ) {
        return Err("secret_account_invalid".to_string());
    }
    Ok(())
}

fn vault_error(error: VaultError) -> String {
    match error {
        VaultError::NotFound => "secret_not_found".to_string(),
        VaultError::Unavailable => "secret_os_store_unavailable".to_string(),
    }
}

fn cached_secret(account: &str) -> Option<Option<String>> {
    SECRET_CACHE
        .lock()
        .ok()
        .and_then(|cache| cache.get(account).cloned())
}

fn cache_secret(account: &str, secret: &str) {
    if let Ok(mut cache) = SECRET_CACHE.lock() {
        cache.insert(account.to_string(), Some(secret.to_string()));
    }
}

fn cache_missing_secret(account: &str) {
    if let Ok(mut cache) = SECRET_CACHE.lock() {
        cache.insert(account.to_string(), None);
    }
}

fn get_or_migrate<V: CredentialVault, L: LegacySecretStore>(
    vault: &V,
    legacy: &L,
    account: &str,
) -> Result<Option<String>, String> {
    match vault.get(account) {
        Ok(secret) => {
            // Best-effort cleanup for a duplicate left by an interrupted older
            // migration. The OS copy is authoritative and remains usable.
            let _ = legacy.delete(account);
            return Ok(Some(secret));
        }
        Err(VaultError::NotFound) => {}
        Err(error) => return Err(vault_error(error)),
    }

    let Some(secret) = legacy.get(account)? else {
        return Ok(None);
    };
    // Never delete the recoverable legacy copy until the OS vault confirms the
    // new value was stored successfully.
    vault.set(account, &secret).map_err(vault_error)?;
    let _ = legacy.delete(account);
    Ok(Some(secret))
}

fn set_in_vault<V: CredentialVault, L: LegacySecretStore>(
    vault: &V,
    legacy: &L,
    account: &str,
    secret: &str,
) -> Result<(), String> {
    vault.set(account, secret).map_err(vault_error)?;
    // A cleanup failure must not cause the caller to retry by writing a new
    // secret elsewhere. The successful OS-vault write is authoritative.
    let _ = legacy.delete(account);
    Ok(())
}

fn delete_everywhere<V: CredentialVault, L: LegacySecretStore>(
    vault: &V,
    legacy: &L,
    account: &str,
) -> Result<(), String> {
    let vault_result = vault.delete(account);
    let legacy_result = legacy.delete(account);
    if let Err(error) = vault_result {
        if error != VaultError::NotFound {
            return Err(vault_error(error));
        }
    }
    legacy_result
}

pub async fn write_secret(
    app: tauri::AppHandle,
    account: String,
    secret: String,
) -> Result<(), String> {
    validate_account(&account)?;
    let cached_account = account.clone();
    let cached_secret = secret.clone();
    tauri::async_runtime::spawn_blocking(move || {
        set_in_vault(
            &OsCredentialVault,
            &FileLegacyStore { app: &app },
            &account,
            &secret,
        )
    })
    .await
    .map_err(|_| "secret_worker_failed".to_string())??;
    cache_secret(&cached_account, &cached_secret);
    Ok(())
}

#[tauri::command]
pub async fn set_secret(
    app: tauri::AppHandle,
    account: String,
    secret: String,
) -> Result<(), String> {
    write_secret(app, account, secret).await
}

pub async fn read_secret(app: tauri::AppHandle, account: String) -> Result<Option<String>, String> {
    validate_account(&account)?;
    if let Some(secret) = cached_secret(&account) {
        return Ok(secret);
    }
    let _read_guard = VAULT_READ_LOCK.lock().await;
    if let Some(secret) = cached_secret(&account) {
        return Ok(secret);
    }
    let cached_account = account.clone();
    let secret = tauri::async_runtime::spawn_blocking(move || {
        get_or_migrate(&OsCredentialVault, &FileLegacyStore { app: &app }, &account)
    })
    .await
    .map_err(|_| "secret_worker_failed".to_string())??;
    if let Some(secret) = secret.as_deref() {
        cache_secret(&cached_account, secret);
    } else {
        cache_missing_secret(&cached_account);
    }
    Ok(secret)
}

#[tauri::command]
pub async fn credential_exists(app: tauri::AppHandle, account: String) -> Result<bool, String> {
    Ok(read_secret(app, account).await?.is_some())
}

#[tauri::command]
pub async fn delete_secret(app: tauri::AppHandle, account: String) -> Result<(), String> {
    validate_account(&account)?;
    let cached_account = account.clone();
    tauri::async_runtime::spawn_blocking(move || {
        delete_everywhere(&OsCredentialVault, &FileLegacyStore { app: &app }, &account)
    })
    .await
    .map_err(|_| "secret_worker_failed".to_string())??;
    cache_missing_secret(&cached_account);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::{Cell, RefCell};

    #[derive(Default)]
    struct MemoryVault {
        values: RefCell<HashMap<String, String>>,
        fail_set: Cell<bool>,
    }

    impl CredentialVault for MemoryVault {
        fn get(&self, account: &str) -> Result<String, VaultError> {
            self.values
                .borrow()
                .get(account)
                .cloned()
                .ok_or(VaultError::NotFound)
        }

        fn set(&self, account: &str, secret: &str) -> Result<(), VaultError> {
            if self.fail_set.get() {
                return Err(VaultError::Unavailable);
            }
            self.values
                .borrow_mut()
                .insert(account.to_string(), secret.to_string());
            Ok(())
        }

        fn delete(&self, account: &str) -> Result<(), VaultError> {
            self.values
                .borrow_mut()
                .remove(account)
                .map(|_| ())
                .ok_or(VaultError::NotFound)
        }
    }

    #[derive(Default)]
    struct MemoryLegacy {
        values: RefCell<HashMap<String, String>>,
    }

    impl LegacySecretStore for MemoryLegacy {
        fn get(&self, account: &str) -> Result<Option<String>, String> {
            Ok(self.values.borrow().get(account).cloned())
        }

        fn delete(&self, account: &str) -> Result<(), String> {
            self.values.borrow_mut().remove(account);
            Ok(())
        }
    }

    #[test]
    fn migrates_legacy_secret_only_after_vault_write() {
        let vault = MemoryVault::default();
        let legacy = MemoryLegacy::default();
        legacy
            .values
            .borrow_mut()
            .insert("provider".into(), "secret-value".into());

        assert_eq!(
            get_or_migrate(&vault, &legacy, "provider").unwrap(),
            Some("secret-value".into())
        );
        assert_eq!(
            vault.values.borrow().get("provider").map(String::as_str),
            Some("secret-value")
        );
        assert!(!legacy.values.borrow().contains_key("provider"));
    }

    #[test]
    fn failed_vault_migration_keeps_legacy_copy() {
        let vault = MemoryVault::default();
        vault.fail_set.set(true);
        let legacy = MemoryLegacy::default();
        legacy
            .values
            .borrow_mut()
            .insert("provider".into(), "recoverable".into());

        assert_eq!(
            get_or_migrate(&vault, &legacy, "provider").unwrap_err(),
            "secret_os_store_unavailable"
        );
        assert_eq!(
            legacy.values.borrow().get("provider").map(String::as_str),
            Some("recoverable")
        );
    }

    #[test]
    fn os_vault_wins_and_cleans_duplicate_legacy_value() {
        let vault = MemoryVault::default();
        vault
            .values
            .borrow_mut()
            .insert("provider".into(), "new".into());
        let legacy = MemoryLegacy::default();
        legacy
            .values
            .borrow_mut()
            .insert("provider".into(), "old".into());

        assert_eq!(
            get_or_migrate(&vault, &legacy, "provider").unwrap(),
            Some("new".into())
        );
        assert!(!legacy.values.borrow().contains_key("provider"));
    }

    #[test]
    fn delete_is_idempotent_across_both_stores() {
        let vault = MemoryVault::default();
        let legacy = MemoryLegacy::default();
        assert!(delete_everywhere(&vault, &legacy, "missing").is_ok());
    }

    #[test]
    fn validates_account_without_echoing_it_into_errors() {
        assert_eq!(validate_account(""), Err("secret_account_invalid".into()));
        assert_eq!(
            validate_account("bad\naccount"),
            Err("secret_account_invalid".into())
        );
        assert!(validate_account("openai_api_key").is_ok());
        assert_eq!(
            validate_account("unknown_api_key"),
            Err("secret_account_invalid".into())
        );
    }
}
