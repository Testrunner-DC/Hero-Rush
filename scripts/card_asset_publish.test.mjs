import { afterEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

// Exercise only the two local checks. Neither the uploader nor the shell is run.
const server = readFileSync(new URL("../server/publish-card-assets.sh", import.meta.url), "utf8");
const verify = server.match(/<<'NODE'\r?\n([\s\S]*?)\r?\nNODE\r?\n/)[1];
const publisher = readFileSync(new URL("./publish_card_assets.ps1", import.meta.url), "utf8");
const inventory = publisher.match(/^function Get-CardAssetInventory [\s\S]*?^\}/m)[0];
const hasPowerShell = spawnSync("pwsh", ["-NoProfile", "-Version"]).status === 0;
const sha = text => createHash("sha256").update(text).digest("hex");
const first = "BP01-050-R";
const second = "TB01-001（金）-TR";
const source = sha("base");
const translated = sha("translation");
const sizes = { thumbWebp: 1, boardWebp: 2, detailWebp: 3 };
const metadata = contentHash => ({ contentHash, width: 746, height: 1041, bytes: { ...sizes } });
const variants = hash => Object.fromEntries(Object.entries({
  thumbWebp: "thumb-240", boardWebp: "board-480", detailWebp: "detail-960",
}).map(([key, name]) => [key, `objects/${hash.slice(0, 2)}/${hash}/${name}.webp`]));

let sandbox;
afterEach(() => {
  if (sandbox) rmSync(sandbox, { recursive: true, force: true });
  sandbox = undefined;
});

function fixture(english, staged = true) {
  sandbox = mkdtempSync(join(tmpdir(), "hero-publish-"));
  const stage = join(sandbox, "stage");
  const store = join(sandbox, "store");
  const manifestPath = join(sandbox, "manifest.json");
  const preloadPath = join(sandbox, "preload.json");
  const rows = [`${first}:${source}`, `${second}:${source}`];
  const cards = Object.fromEntries([first, second].map(cardId => [cardId, {
    cardId, ...metadata(source), variants: variants(source),
  }]));
  if (english) {
    for (const [id, hash] of [[first, translated], [second, source]]) {
      cards[id].localized = { en: variants(hash) };
      cards[id].localizedMetadata = { en: metadata(hash) };
      rows.push(`${id}:en:${hash}`);
    }
  }
  const assetVersion = sha(rows.sort().join("\n"));
  const manifest = { schemaVersion: 1, complete: true, assetVersion, cards, cardCount: 2,
    objectCount: english ? 2 : 1, totalBytes: english ? 12 : 6 };
  for (const hash of english ? [source, translated] : [source]) {
    for (const [variant, relative] of Object.entries(variants(hash))) {
      const path = join(staged && hash !== source ? stage : store, relative);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, "x".repeat(sizes[variant]));
    }
  }
  function check() {
    writeFileSync(manifestPath, JSON.stringify(manifest));
    writeFileSync(preloadPath, JSON.stringify({ assetVersion: manifest.assetVersion,
      entries: [{ cardId: first, url: "/card-assets/" + cards[first].variants.thumbWebp }] }));
    return spawnSync(process.execPath, ["-", manifest.assetVersion, manifestPath, preloadPath, stage, store],
      { input: verify, encoding: "utf8" });
  }
  return { manifest, check, store };
}

describe("card asset publication", () => {
  it.each([false, true])("validates old and bilingual versions with shared objects, English = %s", english => {
    const { check } = fixture(english);
    const result = check();
    expect(result.status, result.stderr).toBe(0);
  });

  it.each([
    ["missing metadata", m => delete m.cards[first].localizedMetadata],
    ["missing paths", m => delete m.cards[first].localized],
    ["wrong object", m => { m.cards[first].localized.en = variants(source); }],
    ["partial sizes", m => delete m.cards[first].localizedMetadata.en.bytes.boardWebp],
    ["mismatched encoding", m => { Object.assign(m.cards[first], { encoding: "webp-v2-70-74-77", sourceHash: source }); }],
    ["missing encoding", m => { m.cards[first].localizedMetadata.en.sourceHash = translated; }],
    ["wrong byte count", m => { m.cards[first].localizedMetadata.en.bytes.detailWebp = 12; }],
    ["different source dimensions", m => { m.cards[second].localizedMetadata.en.width = 1; }],
    ["missing language version row", m => { m.assetVersion = sha([`${first}:${source}`, `${second}:${source}`].join("\n")); }],
    ["double-counted shared objects", m => { m.objectCount = 4; }],
    ["double-counted sizes", m => { m.totalBytes = 24; }],
  ])("rejects %s", (_name, invalidate) => {
    const { manifest, check } = fixture(true);
    invalidate(manifest);
    expect(check().status).toBe(1);
  });

  it.skipIf(!hasPowerShell).each([false, true, "primary"])("collects exactly one upload per distinct file, English = %s", mode => {
    const english = mode === true;
    const { manifest, store } = fixture(english, false);
    if (mode === "primary") manifest.cards[first].primaryLanguage = "en";
    const command = `$ErrorActionPreference = 'Stop'
      Set-StrictMode -Version Latest
      ${inventory}
      $manifest = [Console]::In.ReadToEnd() | ConvertFrom-Json
      Get-CardAssetInventory -Manifest $manifest -StoreRoot $env:TEST_STORE | ConvertTo-Json -Depth 5 -Compress`;
    const result = spawnSync("pwsh", ["-NoProfile", "-Command", command], {
      input: JSON.stringify(manifest), encoding: "utf8", env: { ...process.env, TEST_STORE: store },
    });
    expect(result.status, result.stderr).toBe(0);
    const data = JSON.parse(result.stdout);
    expect(data.EnglishCount).toBe(english ? 2 : mode === "primary" ? 1 : 0);
    expect(data.EnglishSample).toBe(english ? variants(translated).thumbWebp : mode === "primary" ? variants(source).thumbWebp : null);
    expect(Object.keys(data.Objects)).toHaveLength(english ? 6 : 3);
    expect(Object.values(data.Objects).reduce((total, bytes) => total + bytes, 0)).toBe(manifest.totalBytes);
  });
});
