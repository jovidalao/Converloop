// Shared by the renderer and the native transport. Local presets never follow
// redirects, forward secrets, or connect to LAN and Internet hosts.
export function localEndpoint(value: string): string {
  const url = new URL(value);
  if (
    !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw Error("Local models require a loopback URL");
  return url.href.replace(/\/+$/, "");
}

export function modelIds(body: unknown): string[] {
  const data = (body as { data?: unknown })?.data;
  if (!Array.isArray(data)) return [];
  const ids = new Set<string>();
  for (const item of data) {
    const id = item?.id;
    if (typeof id === "string" && id.trim() && id.length <= 256)
      ids.add(id.trim());
    if (ids.size === 100) break;
  }
  return [...ids];
}
