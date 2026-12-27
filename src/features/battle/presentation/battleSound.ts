import type { CueKind } from "./battleCues";

// One 24 kHz mono sprite. Each cut includes its own short fade to zero.
const cuts = { paper: [0, .32], air: [.32, .27], spark: [.59, .18], strike: [.77, .54] } as const;
type Layer = [clip: keyof typeof cuts, speed: number, level: number, delay?: number];
const layers: Record<CueKind, Layer[]> = {
  deal: [["paper", 1.35, .48]],
  deploy: [["paper", .89, .85]],
  move: [["air", 1.32, .5], ["paper", 1.2, .36, .045]],
  summon: [["air", 1.25, .6], ["strike", 1.24, .6, .095]],
  effect: [["spark", 1.08, .78], ["air", .95, .32]],
  turn: [["air", 1.15, .37], ["spark", 1.26, .42, .06]],
  attack: [["air", .89, .8]],
  hit: [["strike", 1.03, .95]],
  breach: [["strike", .82, 1], ["spark", .85, .45, .1]],
  win: [["air", 1.12, .75], ["strike", 1.04, .85, .095], ["spark", 1.34, .67, .245]],
  loss: [["strike", .66, .63]],
};
let context: AudioContext | undefined;
let buffer: AudioBuffer | undefined;
let loading: Promise<void> | undefined;
let sequence = 0;
let retryAfter = 0;
const voices = new Set<AudioBufferSourceNode>();

// Unlock only from a real user gesture. Browsers can refuse or suspend audio independently.
export function unlockSound() {
  if (typeof AudioContext === "undefined") return;
  try {
    if (!context || context.state === "closed") context = new AudioContext();
    const engine = context;
    if (engine.state !== "running") void engine.resume().catch(() => {});
    if (!buffer && !loading && performance.now() >= retryAfter) {
      loading = fetch(new URL("./arena.wav", import.meta.url))
        .then(r => { if (!r.ok) throw Error(); return r.arrayBuffer(); })
        .then(bytes => engine.decodeAudioData(bytes))
        .then(decoded => { buffer = decoded; })
        .catch(() => { retryAfter = performance.now() + 30_000; })
        .finally(() => { loading = undefined; });
    }
  } catch { /* The board remains usable without audio hardware. */ }
}

export function stopSound() {
  sequence++;
  voices.forEach(voice => voice.stop());
  voices.clear();
}

export async function playSound(kind: CueKind, volume: number, preview = false) {
  const engine = context;
  if (!engine || volume <= 0 || document.hidden) return;
  const request = ++sequence;
  const started = performance.now();
  if (loading) await loading;
  if (!buffer || request !== sequence || document.hidden || engine.state !== "running"
    || performance.now() - started > (preview ? 1200 : 180)) return;
  const now = engine.currentTime;
  for (const [name, speed, level, delay = 0] of layers[kind]) {
    if (voices.size >= 5) break;
    const [offset, duration] = cuts[name];
    const voice = engine.createBufferSource();
    const gain = engine.createGain();
    voice.buffer = buffer;
    voice.playbackRate.value = speed;
    gain.gain.value = .46 * level * Math.min(volume, 100) / 100;
    voice.connect(gain).connect(engine.destination);
    voice.onended = () => { voices.delete(voice); gain.disconnect(); };
    voice.start(now + delay, offset, duration);
    voices.add(voice);
  }
}
