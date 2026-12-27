import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { englishFacePreview } from "./local_english_faces";

describe("local originals for the development server", () => {
  let root: string, dir: string;
  const first = "BP01-050-R";
  const second = "TB01-001（金）-TR";
  const fixture = () => ({ cards: {
    [first]: { cardId: first, localEnglishOriginal: undefined as string | undefined },
    [second]: { cardId: second, localEnglishOriginal: undefined as string | undefined },
  } });
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "hra-faces-"));
    dir = join(root, "original", "en");
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("indexes only known print files and drops removed files on refresh", () => {
    const preview = englishFacePreview(root);
    expect(preview.available()).toBeFalsy();
    mkdirSync(dir, { recursive: true });
    for (const name of [first + ".png", second + ".JPG", first + ".svg", "BP01-050.webp", "other.png"]) {
      writeFileSync(join(dir, name), "fixture");
    }
    const manifest = fixture();
    preview.attach(manifest);
    expect(manifest.cards[first].localEnglishOriginal).toBe("local-en/" + first + ".png");
    expect(manifest.cards[second].localEnglishOriginal).toBe("local-en/" + encodeURIComponent(second) + ".JPG");
    expect(preview.lookup("local-en/" + second + ".JPG")?.type).toBe("image/jpeg");
    for (const name of [first + ".svg", "../" + first + ".png", "BP01-050.webp", "other.png"]) {
      expect(preview.lookup("local-en/" + name)).toBeUndefined();
    }
    rmSync(join(dir, first + ".png"));
    expect(preview.lookup("local-en/" + first + ".png")).toBeUndefined();
    preview.attach(fixture());
    expect(preview.lookup("local-en/" + first + ".png")).toBeUndefined();
  });

  it("skips ambiguous, empty, and already released previews", () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, first + ".webp"), "a");
    writeFileSync(join(dir, first + ".png"), "b");
    writeFileSync(join(dir, second + ".png"), "");
    const manifest = fixture();
    const preview = englishFacePreview(root);
    preview.attach(manifest);
    expect(manifest).toEqual(fixture());
    writeFileSync(join(dir, second + ".png"), "c");
    Object.assign(manifest.cards[second], { localized: { en: { thumbWebp: "objects/thumb.webp" } } });
    preview.attach(manifest);
    expect(manifest.cards[second].localEnglishOriginal).toBeUndefined();
    expect(preview.lookup("local-en/" + second + ".png")).toBeUndefined();
  });
});
