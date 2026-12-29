import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import {
  releasePlan,
  updateCheckCommands,
} from "../../electron/modules/update-check";

const downloads = mkdtempSync(join(tmpdir(), "cl-release-"));
const request = vi.fn(),
  reveal = vi.fn();
vi.mock("electron", () => ({
  app: { getPath: () => downloads, getVersion: () => "0.1.1" },
  net: { fetch: (url: string) => request(url) },
  shell: { showItemInFolder: (file: string) => reveal(file) },
}));
const data = Buffer.from("fake installer");
function asset(suffix: string) {
  const name = `Converloop-v9.9.9-${suffix}`;
  return {
    name,
    size: data.length,
    digest: `sha256:${createHash("sha256").update(data).digest("hex")}`,
    browser_download_url: `https://github.com/jovidalao/Converloop/releases/download/v9.9.9/${name}`,
  };
}
const release = {
  tag_name: "v9.9.9",
  assets: ["windows-x64.exe", "apple-silicon.dmg", "intel.dmg"].map(asset),
};
it("matches only stable versioned GitHub assets for this machine", () => {
  expect(releasePlan(release, "9.9.8", "darwin", "arm64").asset).toEqual(
    release.assets[1],
  );
  expect(releasePlan(release, "10.0.0", "win32", "x64").result.hasUpdate).toBe(
    false,
  );
  expect(
    releasePlan(
      {
        ...release,
        assets: [
          { ...release.assets[2], browser_download_url: "https://example.org" },
        ],
      },
      "0.1.1",
      "darwin",
      "x64",
    ).asset,
  ).toBeUndefined();
  expect(() =>
    releasePlan(
      { ...release, tag_name: "v9.9.9-beta" },
      "0.1.1",
      "darwin",
      "x64",
    ),
  ).toThrow();
});
it.runIf(["darwin", "win32"].includes(process.platform))(
  "rejects tampered installers before atomically saving a verified download",
  async () => {
    try {
      let corrupt = true;
      request.mockImplementation((url: string) => {
        if (url.startsWith("https://api.")) return Response.json(release);
        const r = new Response(corrupt ? Buffer.alloc(data.length) : data);
        Object.defineProperty(r, "url", { value: url });
        return r;
      });
      const args = { version: "9.9.9" };
      await expect(updateCheckCommands.download_update(args)).rejects.toThrow(
        "update_digest",
      );
      expect(reveal).not.toHaveBeenCalled();
      corrupt = false;
      await updateCheckCommands.download_update(args);
      expect(readFileSync(reveal.mock.calls[0][0])).toEqual(data);
    } finally {
      rmSync(downloads, { recursive: true, force: true });
    }
  },
);

it.runIf(process.platform === "darwin")(
  "swaps staged bundles only after exit and rolls back a failed launch",
  async () => {
    const { execFileSync } = await import("node:child_process");
    const { mkdirSync, writeFileSync } = await import("node:fs");
    const { replaceMacApp } = await import(
      "../../electron/modules/install-update"
    );
    for (const launch of ["true", "false"]) {
      const root = mkdtempSync(join(tmpdir(), "cl-updater-"));
      try {
        const app = join(root, "Converloop.app"),
          stage = join(root, "with spaces");
        const candidate = join(stage, "Converloop.app");
        mkdirSync(app);
        mkdirSync(candidate, { recursive: true });
        writeFileSync(join(app, "version"), "old");
        writeFileSync(join(candidate, "version"), "new");
        const stub = replaceMacApp
          .replaceAll('/usr/bin/open "$APP"', launch)
          .replace(
            'Previous.app" "$APP"\n      false',
            'Previous.app" "$APP"\n      true',
          );
        execFileSync("/bin/bash", ["-c", stub], {
          env: {
            APP: app,
            STAGE: stage,
            WORKER: "99999997",
            DESKTOP: "99999996",
          },
        });
        expect(readFileSync(join(app, "version"), "utf8")).toBe(
          launch === "true" ? "new" : "old",
        );
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    }
  },
);

it.each([
  ["0.1.1", "26.12.1", true],
  ["26.12.1", "26.12.1", false],
  ["26.12.9", "26.12.10", true],
  ["26.9.12", "26.10.1", true],
  ["26.12.10", "27.1.1", true],
  ["27.1.1", "26.12.10", false],
])("compares public builds %s → %s", (current, latest, expected) => {
  const plan = releasePlan(
    { tag_name: `v${latest}` },
    current,
    "darwin",
    "arm64",
  );
  expect(plan.result.hasUpdate).toBe(expected);
});
