import { invoke } from "@tauri-apps/api/core";

// OS secure credential vault wrapper (Rust side src/secrets.rs). The WebView
// can ask whether an account exists and can replace/delete a user-entered
// value, but it cannot read stored plaintext back out of the native process.
export const credentialExists = (account: string) =>
  invoke<boolean>("credential_exists", { account });

export const setSecret = (account: string, secret: string) =>
  invoke<void>("set_secret", { account, secret });

export const deleteSecret = (account: string) =>
  invoke<void>("delete_secret", { account });
