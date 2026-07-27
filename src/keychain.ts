import { invoke } from "@tauri-apps/api/core";

// OS secure credential vault wrapper (Rust side src/secrets.rs). Secrets never go into localStorage or backups.
export const getSecret = (account: string) =>
  invoke<string | null>("get_secret", { account });

export const setSecret = (account: string, secret: string) =>
  invoke<void>("set_secret", { account, secret });

export const deleteSecret = (account: string) =>
  invoke<void>("delete_secret", { account });
