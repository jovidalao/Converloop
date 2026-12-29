// Lightweight platform detection for window-chrome / styling decisions.
// The system WebView's UA carries the host OS on every target. This stays
// synchronous so it can run before first paint and avoid chrome flicker, with a
// guard for test/SSR contexts where navigator is undefined.
function ua(): string {
  return typeof navigator === "undefined" ? "" : navigator.userAgent;
}

export function isWindows(): boolean {
  return /windows/i.test(ua());
}

export function isMacOS(): boolean {
  return /macintosh|mac os x/i.test(ua());
}

export type PlatformName = "windows" | "macos" | "other";

export function platformName(): PlatformName {
  if (isWindows()) return "windows";
  if (isMacOS()) return "macos";
  return "other";
}
