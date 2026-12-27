import { lstatSync, readdirSync } from "node:fs";
import { extname, join } from "node:path";

// Development only. Never put original files, absolute paths or separate Thai
// assets in a release manifest. Published variants take priority over previews.
const contentTypes = new Map([
  [".png", "image/png"], [".webp", "image/webp"],
  [".jpeg", "image/jpeg"], [".jpg", "image/jpeg"],
]);

type Print = { cardId: string; localized?: { en?: Record<string, string> }; localEnglishOriginal?: string };
type Preview = { path: string; type: string };

export function englishFacePreview(root: string) {
  const original = join(root, "original");
  const directory = join(original, "en");
  const files = new Map<string, Preview>();
  const available = () => lstatSync(original, { throwIfNoEntry: false })?.isDirectory()
    && lstatSync(directory, { throwIfNoEntry: false })?.isDirectory();

  function attach(manifest: { cards: Record<string, Print> }) {
    files.clear();
    if (!available()) return;
    const names = new Map<string, string | null>();
    for (const file of readdirSync(directory, { withFileTypes: true })) {
      const extension = extname(file.name);
      if (!file.isFile() || !contentTypes.has(extension.toLowerCase())) continue;
      const id = file.name.slice(0, -extension.length);
      if (!Object.prototype.hasOwnProperty.call(manifest.cards, id) || manifest.cards[id].cardId !== id) continue;
      // Never pick between two alternate files by directory order.
      names.set(id, names.has(id) ? null : file.name);
    }
    for (const [id, name] of names) {
      const entry = manifest.cards[id];
      if (!name || Object.values(entry.localized?.en ?? {}).some(Boolean)) continue;
      const path = join(directory, name);
      const stat = lstatSync(path, { throwIfNoEntry: false });
      if (!stat?.isFile() || !stat.size) continue;
      const route = "local-en/" + name;
      files.set(route, { path, type: contentTypes.get(extname(name).toLowerCase())! });
      entry.localEnglishOriginal = "local-en/" + encodeURIComponent(name);
    }
  }

  function lookup(route: string) {
    const item = files.get(route);
    if (item && available() && lstatSync(item.path, { throwIfNoEntry: false })?.isFile()) return item;
  }
  return { available, attach, lookup };
}
