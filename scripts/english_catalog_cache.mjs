import { printedLines } from "./english_headings.mjs";
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { effectFingerprint } from "./english_print_review.mjs";

const colors = ["", "Red", "Yellow", "Blue", "Green", "Purple", "Orange", "Neutral"];
const directory = new URL("../.tmp/print-audit/", import.meta.url);
const day = 86400000;
const hash = value => createHash("sha256").update(value).digest("hex").slice(0, 24);

export function printPathFingerprint(path) {
  if (!path || typeof path !== "string") return null;
  const url = new URL(path, "https://example.invalid/");
  return hash(decodeURI(url.pathname).replace(/^\/card-game-public\//, "/"));
}

// Discard image URLs, signed parameters, names and rules prose as each page is read.
function metadata(card) {
  if (card.language !== "en" || !card.card_no || !card.rarity || !card.card_type) {
    throw Error("Unexpected English print identity");
  }
  const image = printPathFingerprint(card.image?.url ?? card.image);
  if (card.image && !image) throw Error("Unexpected English image metadata");
  const key = [card.card_no, card.rarity, image];
  if (card.card_type !== "character") return key;
  const headings = printedLines(card.effect).flatMap(line => line.match(/^[A-Z][A-Z· ]*/) ?? []).map(s => s.trim()).join(",");
  // Catalog entries outside the local pool can have non-numeric stats. Keep them
  // distinguishable from zero so a local match always triggers review.
  const numeric = value => value != null && String(value).trim() !== "" && Number.isFinite(+value) ? +value : null;
  const stats = [numeric(card.level), colors.indexOf(card.attribute), numeric(card.power), numeric(card.attack_range)];
  return [...key, effectFingerprint(card.effect), [...stats, headings]];
}

export function fetchEnglishMetadata(options = {}) {
  return fetchCatalog("en", metadata, options);
}

// Manual bilingual checks project each page in memory. Never reuse or write
// the separate print metadata checkpoints for this projection.
export function fetchEffectSignals(language, project, { request, wait, progress } = {}) {
  if (language !== "en" && language !== "zh-CN") throw Error("Unexpected catalog language");
  return fetchCatalog(language, card => {
    if (card.language !== language || !card.card_no || !card.rarity || !card.card_type) {
      throw Error("Unexpected effect print identity");
    }
    return project(card);
  }, { request, wait, progress });
}

function simplifiedMetadata(card) {
  if (card.language !== "zh-CN" || !/^[A-Z]+\d+-\d+$/.test(card.card_no) || !/^[A-Z0-9]+$/.test(card.rarity)
    || !card.card_type || !/^[a-zA-Z_\u4e00-\u9fff -]{1,30}$/.test(card.card_type)) {
    throw Error("Unexpected simplified Chinese print identity");
  }
  const numeric = v => v != null && String(v).trim() && Number.isFinite(+v) ? +v : null;
  const color = String(card.attribute ?? "").trim();
  if (color.length > 16) throw Error("Unexpected attribute");
  return [card.card_no, card.rarity, printPathFingerprint(card.image?.url ?? card.image),
    card.card_type, numeric(card.level), color, numeric(card.power), numeric(card.attack_range)];
}

function indexSimplifiedMetadata(data) {
  if (!Number.isSafeInteger(data?.time) || !Array.isArray(data.prints) || !data.count ||
      data.count !== data.prints.length || data.prints.some(row => !Array.isArray(row) || row.length !== 8 ||
        !/^[A-Z]+\d+-\d+$/.test(row[0]) || !/^[A-Z0-9]+$/.test(row[1]) ||
        (row[2] !== null && !/^[a-f0-9]{24}$/.test(row[2])) || !row[3] || typeof row[5] !== "string" ||
        ![row[4], row[6], row[7]].every(v => v === null || Number.isFinite(v)))) {
    throw Error("Incomplete simplified Chinese catalog");
  }
  return data;
}

async function fetchCatalog(language, mapRow, { request = fetch, wait = delay, resume, checkpoint, progress } = {}) {
  const chunks = resume?.chunks ?? [];
  const signatureOf = rows => hash(JSON.stringify(rows));
  const seen = new Set(chunks.map(signatureOf));
  const started = resume?.started ?? Date.now();
  let total = resume?.total;
  let pages = resume?.pages;
  for (let page = chunks.length + 1; page <= 30; page++) {
    if (page > 1) await wait(1800);
    progress?.(page, pages);
    const url = 'https://server.marvelherorush.com/marvel/card/list?page=' + page + '&page_size=100&language=' + language;
    let response;
    try {
      response = await request(url, {
        redirect: "error", signal: AbortSignal.timeout(120000),
        headers: { "User-Agent": "HeroRushArena/1.0 (manual catalog metadata audit)", Accept: "application/json" },
      });
    } catch (cause) {
      throw Error("Catalog metadata stopped at page " + page + " (" + cause.name + "). Last complete cache preserved.", { cause });
    }
    if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) {
      throw Error('Catalog metadata HTTP ' + response.status + ' on page ' + page + ', audit stopped');
    }
    const data = await response.json();
    total ??= Number(data.total);
    pages ??= Number(data.page_count);
    if (!Number.isSafeInteger(total) || total < 1 || !Number.isInteger(pages) || pages < 1 || pages > 30 ||
        +data.current_page !== page || +data.total !== total || +data.page_count !== pages ||
        !Array.isArray(data.list) || !data.list.length || data.list.length > 100) {
      throw Error("Invalid or changing catalog response");
    }
    const rows = data.list.map(mapRow);
    const signature = signatureOf(rows);
    if (seen.has(signature)) throw Error("Duplicate catalog page");
    seen.add(signature);
    chunks.push(rows);
    if (page === pages) break;
    await checkpoint?.({ started, total, pages, chunks });
  }
  const prints = chunks.flat();
  if (prints.length !== total) throw Error("Incomplete catalog reference");
  return { time: Date.now(), count: total, prints };
}

// Only a subsequent manual run may continue interrupted pagination. A partial
// file has no public index and is never used by offline reports or the game.
async function readCheckpoint(path) {
  let saved;
  try {
    saved = JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT" || error instanceof SyntaxError) return;
    throw error;
  }
  const { started, total, pages, chunks } = saved ?? {};
  const age = Date.now() - started;
  if (!Number.isSafeInteger(started) || age < 0 || age >= 3600000 ||
      !Number.isSafeInteger(total) || !Number.isInteger(pages) || pages < 2 || pages > 30 ||
      !Array.isArray(chunks) || chunks.length < 1 || chunks.length >= pages ||
      chunks.some(rows => !Array.isArray(rows) || !rows.length || rows.length > 100) ||
      chunks.flat().length >= total || hash(JSON.stringify({ started, total, pages, chunks })) !== saved.checksum) return;
  return saved;
}

export function indexEnglishMetadata({ time, count, prints }) {
  if (!Number.isSafeInteger(time) || !Array.isArray(prints) || !count || count !== prints.length) {
    throw Error("Incomplete English metadata cache");
  }
  const index = Object.create(null);
  const upstream = new Map();
  for (const print of prints) {
    const [id, rarity, image, fingerprint, row] = print;
    if (![3, 5].includes(print.length) || !id || !rarity || (image !== null && !/^[a-f0-9]{24}$/.test(image))) {
      throw Error("Invalid English print cache");
    }
    (index[id + ":" + rarity] ??= []).push(image);
    if (print.length === 3) continue;
    if (!/^[a-f0-9]{24}$/.test(fingerprint) || !Array.isArray(row) || row.length !== 5 ||
        !row.slice(0, 4).every(n => n === null || Number.isFinite(n)) || typeof row[4] !== "string") throw Error("Invalid character cache");
    const variants = upstream.get(id) ?? [];
    variants.push({ rarity, fingerprint, row });
    upstream.set(id, variants);
  }
  if (!upstream.size) throw Error("Empty English character cache");
  return { time, count, index, upstream, prints };
}

// A concurrent manual audit waits for the writer, rather than fetching a second set of pages.
export function readEnglishMetadata(options) {
  return readCatalog("en-v3", "en", metadata, indexEnglishMetadata, options);
}

export function readSimplifiedMetadata(options) {
  return readCatalog("zh-CN-v1", "zh-CN", simplifiedMetadata, indexSimplifiedMetadata, options);
}

async function readCatalog(key, language, mapRow, indexRows, { dir = directory, offline = false, ...options } = {}) {
  const path = new URL(key + ".json", dir);
  const pending = new URL(key + ".json.pending", dir);
  const partial = new URL(key + ".partial.json", dir);
  const lock = new URL(key + ".lock", dir);
  async function cached() {
    let data;
    try {
      data = JSON.parse(await readFile(path, "utf8"));
    } catch (error) {
      if (error.code === "ENOENT") return;
      throw error;
    }
    const age = Date.now() - data.time;
    if (age >= 0 && (age < day || offline)) return indexRows(data);
  }

  const prior = await cached();
  if (prior) return prior;
  if (offline) throw Error("No complete " + language + " metadata cache. Run the online catalog audit first.");
  await mkdir(dir, { recursive: true });
  try {
    await writeFile(lock, String(process.pid), { flag: "wx" });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    for (let i = 0; i < 60; i++) {
      await delay(1000);
      const complete = await cached();
      if (complete) return complete;
    }
    throw Error("Catalog audit already running or interrupted. Check .tmp/print-audit/" + key + ".lock.");
  }
  try {
    const complete = await cached();
    if (complete) return complete;
    const data = await fetchCatalog(language, mapRow, {
      ...options,
      resume: await readCheckpoint(partial),
      async checkpoint(snapshot) {
        const checksum = hash(JSON.stringify(snapshot));
        await writeFile(pending, JSON.stringify({ ...snapshot, checksum }));
        await rename(pending, partial);
      },
    });
    const result = indexRows(data);
    await writeFile(pending, JSON.stringify(data));
    await rename(pending, path);
    await rm(partial, { force: true });
    return result;
  } finally {
    await rm(pending, { force: true });
    await rm(lock, { force: true });
  }
}
