import { createHash, randomUUID } from "node:crypto";
import {
  createReadStream,
  createWriteStream,
  linkSync,
  lstatSync,
  rmSync,
} from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { app, net, shell } from "electron";
import type { CommandArgs } from "../ipc";
import { installUpdate } from "./install-update";

const APP_VERSION = process.env.APP_VERSION ?? app.getVersion();
const repo = "jovidalao/Converloop";
const base = `https://github.com/${repo}/releases`;
type Asset = {
  name: string;
  digest: string;
  size: number;
  browser_download_url: string;
};
type Release = {
  tag_name?: string;
  prerelease?: boolean;
  draft?: boolean;
  assets?: Asset[];
};
export function releasePlan(
  release: Release,
  current: string,
  platform: string,
  arch: string,
) {
  const tag = release.tag_name ?? "";
  if (
    !/^v\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(tag) ||
    release.draft ||
    release.prerelease
  )
    throw Error("unexpected_release");
  const latestVersion = tag.slice(1);
  const parts = current.split(".").map(Number);
  const delta =
    latestVersion
      .split(".")
      .map((v, i) => Number(v) - parts[i])
      .find((n) => n !== 0) ?? 0;
  const suffix =
    platform === "darwin"
      ? arch === "arm64"
        ? "apple-silicon.dmg"
        : "intel.dmg"
      : platform === "win32" && arch === "x64"
        ? "windows-x64.exe"
        : null;
  const name = `Converloop-${tag}-${suffix}`;
  const asset = suffix
    ? release.assets?.find(
        (a) =>
          a.name === name &&
          a.browser_download_url === `${base}/download/${tag}/${name}` &&
          /^sha256:[a-f0-9]{64}$/.test(a.digest) &&
          Number.isSafeInteger(a.size) &&
          a.size > 0 &&
          a.size < 512 * 1024 * 1024,
      )
    : undefined;
  return {
    asset,
    result: {
      hasUpdate: delta > 0,
      currentVersion: current,
      latestVersion,
      releaseUrl: `${base}/tag/${tag}`,
      canDownload: !!asset,
    },
  };
}
async function latest() {
  const response = await net.fetch(
    `https://api.github.com/repos/${repo}/releases/latest`,
    {
      headers: {
        "User-Agent": "Converloop",
        Accept: "application/vnd.github+json",
      },
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!response.ok) throw Error("release_unavailable");
  return releasePlan(
    (await response.json()) as Release,
    APP_VERSION,
    process.platform,
    process.arch,
  );
}
async function verify(file: string, a: Asset) {
  const info = lstatSync(file);
  if (!info.isFile() || info.size !== a.size) throw Error("update_size");
  const h = createHash("sha256");
  for await (const chunk of createReadStream(file)) h.update(chunk);
  if (`sha256:${h.digest("hex")}` !== a.digest) throw Error("update_digest");
}
async function download(a: Asset) {
  const dest = path.join(app.getPath("downloads"), a.name);
  if (lstatSync(dest, { throwIfNoEntry: false })) {
    await verify(dest, a);
    return dest;
  }
  const tmp = `${dest}.${randomUUID()}.part`;
  try {
    const response = await net.fetch(a.browser_download_url, {
      signal: AbortSignal.timeout(300000),
    });
    if (
      !response.ok ||
      !response.body ||
      new URL(response.url).protocol !== "https:"
    )
      throw Error("download_failed");
    let count = 0;
    await pipeline(
      response.body as unknown as AsyncIterable<Uint8Array>,
      async function* (chunks) {
        for await (const chunk of chunks) {
          count += chunk.length;
          if (count > a.size) throw Error("update_size");
          yield chunk;
        }
      },
      createWriteStream(tmp, { flags: "wx", mode: 0o600 }),
    );
    await verify(tmp, a);
    linkSync(tmp, dest);
    return dest;
  } finally {
    rmSync(tmp, { force: true });
  }
}
let installing = false;
export const installCommands = {
  install_update: async (args: CommandArgs) => {
    if (installing) throw Error("update_in_progress");
    installing = true;
    try {
      const { asset, result } = await latest();
      if (!result.hasUpdate || !asset || args.version !== result.latestVersion)
        throw Error("update_unavailable");
      const file = await download(asset);
      await installUpdate(file, result.latestVersion, asset.digest);
    } catch {
      installing = false;
      throw Error("install_failed");
    }
  },
};
export const updateCheckCommands = {
  check_for_update: async () => (await latest()).result,
  download_update: async (args: CommandArgs) => {
    const { asset, result } = await latest();
    if (!result.hasUpdate || !asset || args.version !== result.latestVersion)
      throw Error("update_unavailable");
    const file = await download(asset);
    if (!args.background) shell.showItemInFolder(file);
    return result.latestVersion;
  },
};
