export type CardImageIntent = "thumb" | "board" | "detail";
export type FaceLanguage = "zh" | "en";

export function faceLanguageFor(locale: "en" | "zh" | "th"): FaceLanguage {
  return locale === "zh" ? "zh" : "en";
}

interface CardAssetVariants {
  thumbWebp?: string;
  boardWebp?: string;
  detailWebp?: string;
}

interface CardAssetEntry {
  cardId: string;
  contentHash: string;
  legacyUrl?: string;
  primaryLanguage?: FaceLanguage;
  variants: CardAssetVariants;
  // Optional English prints are indexed by the same internal print ID as the original.
  localized?: Partial<Record<FaceLanguage, CardAssetVariants>>;
  // Vite loopback preview. This path must never be sent to a CDN.
  localEnglishOriginal?: string;
}

interface CardAssetManifest {
  schemaVersion: 1;
  assetVersion: string;
  basePath: string;
  cdnBaseUrl?: string;
  cards: Record<string, CardAssetEntry>;
}

export interface CardAssetCandidate {
  faceLanguage?: FaceLanguage;
  artOnly?: true;
  kind: "cdn" | "same-origin" | "legacy" | "placeholder";
  url: string;
}

const MANIFEST_PATH = "/card-assets/card-assets.manifest.json";
const RETRY_COOLDOWN_MS = 15_000;
const MANIFEST_TIMEOUT_MS = 5_000;
const MAX_MANIFEST_BACKOFF_MS = 120_000;

export const CARD_IMAGE_PLACEHOLDER = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 335">
    <rect width="240" height="335" fill="#1c1917"/>
    <rect x="7" y="7" width="226" height="321" rx="8" fill="none" stroke="#78716c" stroke-width="2"/>
    <text x="120" y="157" fill="#fca5a5" font-family="sans-serif" font-size="22" text-anchor="middle">HRA</text>
    <text x="120" y="184" fill="#a8a29e" font-family="sans-serif" font-size="12" text-anchor="middle">CARD IMAGE</text>
  </svg>
`)}`;

let manifestValue: CardAssetManifest | null = null;
let manifestPromise: Promise<CardAssetManifest | null> | null = null;
let retryAfter = 0;
let backoff = RETRY_COOLDOWN_MS;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
const waitingForManifest = new Set<() => void>();
// Keep only URL metadata for recently displayed prints. The browser owns image bytes.
const MAX_SOURCE_LISTS = 96;
const sourceLists = new Map<string, readonly CardAssetCandidate[]>();
const MAX_FAILED_URLS = 256;
const failedUntil = new Map<string, number>();

function manifestUrl(): string {
  return import.meta.env.VITE_CARD_ASSET_MANIFEST || MANIFEST_PATH;
}

function configuredCdnBase(): string {
  return (import.meta.env.VITE_CARD_ASSET_CDN || "").replace(/\/$/, "");
}

function validManifest(value: unknown): value is CardAssetManifest {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<CardAssetManifest>;
  return candidate.schemaVersion === 1
    && typeof candidate.assetVersion === "string"
    && typeof candidate.basePath === "string"
    && (candidate.cdnBaseUrl == null || typeof candidate.cdnBaseUrl === "string")
    && !!candidate.cards
    && !Array.isArray(candidate.cards)
    && typeof candidate.cards === "object";
}

function clearManifestRetry() {
  clearTimeout(retryTimer);
  retryTimer = undefined;
}

function retryWhileMounted() {
  if (!waitingForManifest.size || retryTimer !== undefined || manifestValue || manifestPromise) return;
  retryTimer = setTimeout(() => {
    retryTimer = undefined;
    void loadCardAssetManifest();
  }, Math.max(0, retryAfter - Date.now()));
}

export async function loadCardAssetManifest(): Promise<CardAssetManifest | null> {
  if (manifestValue) return manifestValue;
  if (manifestPromise) return manifestPromise;
  if (Date.now() < retryAfter) {
    retryWhileMounted();
    return null;
  }

  clearManifestRetry();
  // A stalled optional image index must not exhaust the whole catalog's load timeout.
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), MANIFEST_TIMEOUT_MS);
  manifestPromise = fetch(manifestUrl(), { cache: "no-cache", credentials: "same-origin", signal: controller.signal })
    .then(async (response) => {
      if (!response.ok) throw new Error(`card asset manifest returned ${response.status}`);
      const value: unknown = await response.json();
      if (!validManifest(value)) throw new Error("invalid card asset manifest");
      manifestValue = value;
      return value;
    })
    .catch(() => {
      retryAfter = Date.now() + backoff;
      backoff = Math.min(backoff * 2, MAX_MANIFEST_BACKOFF_MS);
      return null;
    })
    .finally(() => {
      clearTimeout(timeout);
      manifestPromise = null;
      if (!manifestValue) return retryWhileMounted();
      const pending = [...waitingForManifest];
      waitingForManifest.clear();
      for (const ready of pending) ready();
    });
  return manifestPromise;
}

export function primeCardAssetManifest(): void {
  void loadCardAssetManifest();
}

function joinUrl(base: string, relative: string): string {
  const normalizedBase = base.replace(/\/$/, "");
  const normalizedPath = relative.replace(/^\//, "");
  if (/^https?:\/\//i.test(normalizedBase)) return `${normalizedBase}/${normalizedPath}`;
  return `/${normalizedBase.replace(/^\//, "")}/${normalizedPath}`.replace(/\/{2,}/g, "/");
}

function variantOrder(variants: CardAssetVariants, intent: CardImageIntent): string[] {
  const { thumbWebp: thumb, boardWebp: board, detailWebp: detail } = variants;
  const order = intent === "thumb" ? [thumb, board, detail]
    : intent === "board" ? [board, thumb, detail] : [detail, board, thumb];
  return order.filter((path): path is string => typeof path === "string" && path.length > 0);
}

function unique(candidates: CardAssetCandidate[]): CardAssetCandidate[] {
  const seen = new Set<string>();
  return candidates.filter((candidate) => {
    if (!candidate.url || seen.has(candidate.url)) return false;
    seen.add(candidate.url);
    return true;
  });
}

/** An img error can be transient. Suppress that URL briefly, never the entire print. */
export function markCardAssetFailed(candidate: CardAssetCandidate) {
  if (candidate.kind === "placeholder") return;
  failedUntil.delete(candidate.url);
  if (failedUntil.size >= MAX_FAILED_URLS) failedUntil.delete(failedUntil.keys().next().value!);
  failedUntil.set(candidate.url, Date.now() + RETRY_COOLDOWN_MS);
}

export function markCardAssetLoaded(candidate: CardAssetCandidate) {
  failedUntil.delete(candidate.url);
}

/** A mounted card can have an older list than its other copies or the second short-card slice. */
export function nextCardAssets(sources: readonly CardAssetCandidate[]) {
  if (sources.length <= 1) return sources;
  markCardAssetFailed(sources[0]);
  return availableSources(sources.slice(1));
}

function availableSources(sources: readonly CardAssetCandidate[]): readonly CardAssetCandidate[] {
  if (!failedUntil.size) return sources;
  const now = Date.now();
  // Failure entries are kept in expiry order. Prune lazily without per-URL timers.
  for (const [url, until] of failedUntil) {
    if (until > now) break;
    failedUntil.delete(url);
  }
  return sources.some(({ url }) => failedUntil.has(url))
    ? sources.filter(({ url }) => !failedUntil.has(url)) : sources;
}

// An unavailable translation may borrow only the illustration of this exact print.
function illustration({ url, kind }: CardAssetCandidate): CardAssetCandidate {
  return { url, kind, artOnly: true };
}

export function fallbackCardAssets(legacyUrl?: string, language: FaceLanguage = "zh"): readonly CardAssetCandidate[] {
  return availableSources(unique([
    ...(legacyUrl ? [{ kind: "legacy" as const, url: legacyUrl, artOnly: language === "en" || undefined }] : []),
    { kind: "placeholder", url: CARD_IMAGE_PLACEHOLDER },
  ]));
}

/** No I/O. Reuse the catalog's preloaded manifest on the very first render. */
export function cachedCardAssets(
  cardId: string,
  legacyUrl: string | undefined,
  intent: CardImageIntent,
  faceLanguage: FaceLanguage = "zh",
): readonly CardAssetCandidate[] | undefined {
  const manifest = manifestValue;
  if (!manifest) return undefined;
  const entry = manifest.cards[cardId];
  if (!entry || (entry.cardId !== undefined && entry.cardId !== cardId)) return fallbackCardAssets(legacyUrl, faceLanguage);
  const legacy = legacyUrl || entry.legacyUrl;
  const key = JSON.stringify([cardId, intent, faceLanguage, legacy]);
  const cached = sourceLists.get(key);
  if (cached) return availableSources(cached);

  const cdnBase = configuredCdnBase() || (manifest.cdnBaseUrl || "").replace(/\/$/, "");
  const sameOrigin = manifest.basePath || "/card-assets";
  const original = entry.localEnglishOriginal;
  const localPreview = (path: string, language: FaceLanguage) =>
    import.meta.env.DEV && language === "en" && sameOrigin.replace(/\/$/, "") === "/card-assets"
    && path.match(/^\/?(local-en\/[^/]+)\.(png|jpe?g|webp)$/i)?.[1] === "local-en/" + encodeURIComponent(cardId);
  const objects = (variants: CardAssetVariants, language: FaceLanguage) =>
    variantOrder(variants, intent).flatMap((relative): CardAssetCandidate[] => {
      if (/^\/?local-en\//i.test(relative)) {
        return localPreview(relative, language)
          ? [{ kind: "same-origin", url: joinUrl("/card-assets", relative), faceLanguage: language }] : [];
      }
      return [
        ...(cdnBase ? [{ kind: "cdn" as const, url: joinUrl(cdnBase, relative), faceLanguage: language }] : []),
        { kind: "same-origin", url: joinUrl(sameOrigin, relative), faceLanguage: language },
      ];
    });
  const english = [
    ...(entry.primaryLanguage === "en" ? objects(entry.variants, "en") : []),
    ...(entry.localized?.en ? objects(entry.localized.en, "en") : []),
    ...(typeof original === "string" && localPreview(original, "en")
      ? [{ kind: "same-origin" as const, faceLanguage: "en" as const, url: joinUrl("/card-assets", original) }] : []),
  ];
  const chinese = [
    ...(entry.localized?.zh ? objects(entry.localized.zh, "zh") : []),
    ...(entry.primaryLanguage === "en" ? [] : objects(entry.variants ?? {}, "zh")),
    ...(legacy ? [{ kind: "legacy" as const, url: legacy }] : []),
  ];
  // Candidate lists contain URLs only. Loading stays lazy and print-specific.
  const sources = unique([
    ...(faceLanguage === "en" ? english : chinese),
    ...(faceLanguage === "en" ? chinese : english).map(illustration),
    { kind: "placeholder", url: CARD_IMAGE_PLACEHOLDER },
  ]);
  if (sourceLists.size >= MAX_SOURCE_LISTS) sourceLists.delete(sourceLists.keys().next().value!);
  sourceLists.set(key, sources);
  return availableSources(sources);
}

export async function resolveCardAssets(
  cardId: string,
  legacyUrl: string | undefined,
  intent: CardImageIntent,
  faceLanguage: FaceLanguage = "zh",
): Promise<readonly CardAssetCandidate[]> {
  if (!manifestValue) await loadCardAssetManifest();
  return cachedCardAssets(cardId, legacyUrl, intent, faceLanguage) ?? fallbackCardAssets(legacyUrl, faceLanguage);
}

/** Only cold mounts subscribe. A single retry upgrades all still-visible fallbacks. */
export function resolveCardAssetsForDisplay(
  cardId: string,
  legacyUrl: string | undefined,
  intent: CardImageIntent,
  faceLanguage: FaceLanguage,
  publish: (sources: readonly CardAssetCandidate[]) => void,
): () => void {
  const ready = () => publish(cachedCardAssets(cardId, legacyUrl, intent, faceLanguage)!);
  if (manifestValue) {
    ready();
    return () => {};
  }
  waitingForManifest.add(ready);
  void loadCardAssetManifest().then(manifest => {
    if (!manifest && waitingForManifest.has(ready)) publish(fallbackCardAssets(legacyUrl, faceLanguage));
  });
  return () => {
    waitingForManifest.delete(ready);
    if (!waitingForManifest.size) clearManifestRetry();
  };
}

export function resetCardAssetManifestForTests(): void {
  clearManifestRetry();
  waitingForManifest.clear();
  failedUntil.clear();
  sourceLists.clear();
  manifestValue = null;
  manifestPromise = null;
  retryAfter = 0;
  backoff = RETRY_COOLDOWN_MS;
}
