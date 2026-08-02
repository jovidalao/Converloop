import { app, net } from "electron";

/**
 * Baked in at build time from package.json. app.getVersion() returns Electron's
 * own version for an unpackaged run, which would make the comparison meaningless
 * in development.
 */
const APP_VERSION = process.env.APP_VERSION ?? app.getVersion();

// Checks GitHub Releases for a newer app version. This runs here, not in the
// renderer, because the page's connect-src does not allow reaching api.github.com.

const REPO = "jovidalao/Converloop";

interface UpdateCheckResult {
  hasUpdate: boolean;
  latestVersion: string;
  currentVersion: string;
  releaseUrl: string;
}

/**
 * Parses "x.y.z" (optional leading 'v') into comparable parts. An unparseable
 * segment reads as 0, so an unexpected tag format degrades to "no update"
 * instead of failing the check.
 */
function parseVersion(raw: string): [number, number, number] {
  const parts = raw.replace(/^v/, "").split(".");
  const value = (index: number) => {
    const parsed = Number.parseInt(parts[index] ?? "", 10);
    return Number.isNaN(parsed) ? 0 : parsed;
  };
  return [value(0), value(1), value(2)];
}

function isNewer(latest: string, current: string): boolean {
  const a = parseVersion(latest);
  const b = parseVersion(current);
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index] > b[index];
  }
  return false;
}

export const updateCheckCommands = {
  check_for_update: async (): Promise<UpdateCheckResult> => {
    const response = await net.fetch(
      `https://api.github.com/repos/${REPO}/releases/latest`,
      {
        headers: {
          "User-Agent": "Converloop",
          Accept: "application/vnd.github+json",
        },
      },
    );
    if (!response.ok) {
      const text = await response.text().catch(() => "");
      throw new Error(`HTTP ${response.status}: ${text}`);
    }
    const release = (await response.json()) as {
      tag_name?: string;
      html_url?: string;
    };
    const currentVersion = APP_VERSION;
    const latestVersion = (release.tag_name ?? "").replace(/^v/, "");
    return {
      hasUpdate: isNewer(latestVersion, currentVersion),
      latestVersion,
      currentVersion,
      releaseUrl: release.html_url ?? "",
    };
  },
};
