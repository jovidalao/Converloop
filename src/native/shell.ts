import { invoke } from "./index";

// External links over the desktop bridge. Always use this rather than a
// bare <a href>, which would navigate the app window away from the bundle. The
// host rejects anything that is not an http(s) URL.
export function openUrl(url: string): Promise<void> {
  return invoke<void>("open_external", { url });
}
