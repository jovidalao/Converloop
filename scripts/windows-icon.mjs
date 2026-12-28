import { readFileSync, writeFileSync } from "node:fs";
import { Data, NtExecutable, NtExecutableResource, Resource } from "resedit";

// The Go linker doesn't consume the ICO configured for Electron Builder.
// Add the icon group before any code signing and verify the actual PE resources.
export function embedWindowsIcon(file) {
  const exe = NtExecutable.from(readFileSync(file));
  const resources = NtExecutableResource.from(exe);
  const source = Data.IconFile.from(readFileSync("assets/icon.ico"));
  Resource.IconGroupEntry.replaceIconsForResource(
    resources.entries,
    101,
    1033,
    source.icons.map((item) => item.data),
  );
  resources.outputResource(exe);
  writeFileSync(file, Buffer.from(exe.generate()));
}

export function verifyWindowsIcon(file) {
  const exe = NtExecutable.from(readFileSync(file));
  const resources = NtExecutableResource.from(exe);
  const group = Resource.IconGroupEntry.fromEntries(resources.entries).find(
    (item) => item.id === 101,
  );
  const actual = group?.getIconItemsFromEntries(resources.entries);
  const source = Data.IconFile.from(readFileSync("assets/icon.ico")).icons;
  if (
    actual?.length !== source.length ||
    !source.every(({ data }, index) =>
      Buffer.from(data.bin).equals(Buffer.from(actual[index].bin)),
    )
  )
    throw Error("Windows executable icon does not match assets/icon.ico");
}
