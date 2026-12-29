import { invoke } from "../native";

export interface UpdateCheckResult {
  hasUpdate: boolean;
  canDownload: boolean;
  latestVersion: string;
  currentVersion: string;
  releaseUrl: string;
}

// Runs in the Electron main process: the renderer CSP does not allow the page to
// reach api.github.com directly.
export function checkForUpdate(): Promise<UpdateCheckResult> {
  return invoke<UpdateCheckResult>("check_for_update");
}
export const automaticUpdates = "converloop.autoUpdate";
export const updateReady = "converloop.readyVersion";
export async function refreshUpdates() {
  if (
    !window.converloop?.supportsSaveAs ||
    localStorage.getItem(automaticUpdates) !== "1"
  )
    return;
  const now = Date.now(),
    last = Number(localStorage.getItem("converloop.updateChecked"));
  if (now >= last && now - last < 86400000) return;
  try {
    const update = await checkForUpdate();
    if (localStorage.getItem(automaticUpdates) !== "1") return;
    if (update.hasUpdate && update.canDownload) {
      const version = await invoke<string>("download_update", {
        version: update.latestVersion,
        background: true,
      });
      localStorage.setItem(updateReady, version);
      window.dispatchEvent(new Event(updateReady));
    } else localStorage.removeItem(updateReady);
    localStorage.setItem("converloop.updateChecked", String(now));
  } catch {
    /* Offline launches must remain quiet. Manual checks report errors. */
  }
}
