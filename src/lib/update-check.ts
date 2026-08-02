import { invoke } from "../native";

export interface UpdateCheckResult {
  hasUpdate: boolean;
  latestVersion: string;
  currentVersion: string;
  releaseUrl: string;
}

// Runs in the Electron main process: the renderer CSP does not allow the page to
// reach api.github.com directly.
export function checkForUpdate(): Promise<UpdateCheckResult> {
  return invoke<UpdateCheckResult>("check_for_update");
}
