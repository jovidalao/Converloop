// OAuth access/refresh tokens are parsed, refreshed and attached to requests in
// Rust. The WebView only observes whether the native credential account exists.
import { credentialExists, deleteSecret } from "../keychain";

export const hasOAuthTokens = credentialExists;

export async function clearTokens(account: string): Promise<void> {
  await deleteSecret(account);
}
