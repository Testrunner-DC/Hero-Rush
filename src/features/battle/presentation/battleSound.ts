import type { CueKind } from "./battleCues";
import { duckMusic, unlockAudio } from "../../audio/audioContext";

// One 24 kHz mono sprite. Each cut includes its own short fade to zero.
export const cuts = {
  paper: [0, 0.32],
  air: [0.32, 0.27],
  spark: [0.59, 0.18],
  strike: [0.77, 0.54],
  dash: [1.31, 0.63],
  dashSnap: [1.94, 0.15],
  sweep: [2.09, 0.68],
  rush: [2.77, 0.58],
  rushSnap: [3.35, 0.15],
  arc: [3.5, 0.55],
  draw: [4.05, 0.52],
  drawSnap: [4.57, 0.15],
  slash: [4.72, 0.53],
  slashSnap: [5.25, 0.15],
  slam: [5.4, 0.5],
  slamSnap: [5.9, 0.15],
  crush: [6.05, 0.55],
  knock: [6.6, 0.44],
  knockSnap: [7.04, 0.15],
  block: [7.19, 0.53],
  punch: [7.72, 0.58],
  punchSnap: [8.3, 0.15],
  thud: [8.45, 0.55],
  thudSnap: [9, 0.14],
} as const;
type Layer = [clip: keyof typeof cuts, speed: number, level: number, delay?: number];
const layers: Record<CueKind, Layer[]> = {
  choice: [["paper", 1.5, .29]],
  deal: [["paper", 1.28, .43], ["drawSnap", 1.16, .28]],
  deploy: [["paper", .85, .7], ["knockSnap", .91, .43, .065]],
  move: [["arc", 1.28, .54], ["dashSnap", .96, .21, .09]],
  summon: [["rush", 1.23, .75], ["slam", 1.14, .94, .125]],
  effect: [["slash", 1.35, .63], ["spark", .84, .46, .08]],
  turn: [["draw", 1.2, .42], ["thudSnap", 1.06, .33, .11]],
  attack: [["dash", 1.13, .85], ["slashSnap", .86, .48, .05]],
  hit: [["punch", .94, 1], ["slamSnap", .77, .55, .038]],
  intercept: [["block", 1.05, .98], ["strike", 1.27, .55, .018]],
  retreat: [["sweep", .96, .65], ["knock", .78, .48, .15]],
  breach: [["crush", .78, 1], ["punchSnap", .81, .53, .09], ["spark", .69, .39, .11]],
  win: [["rushSnap", 1.1, .6], ["slam", .86, .85, .07], ["strike", 1.2, .52, .19]],
  loss: [["thud", .72, .8], ["air", .6, .28, .12]],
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
    context = unlockAudio();
    if (!context) return;
    const engine = context;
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
  if (voices.size < 5 && ["attack", "summon", "intercept", "hit", "breach", "win", "loss"].includes(kind)) {
    duckMusic(engine, volume);
  }
  for (const [name, speed, level, delay = 0] of layers[kind]) {
    if (voices.size >= 5) break;
    const [offset, duration] = cuts[name];
    const voice = engine.createBufferSource();
    const gain = engine.createGain();
    voice.buffer = buffer;
    voice.playbackRate.value = speed;
    gain.gain.value = .46 * level * Math.min(volume, 100) / 100;
    voice.connect(gain).connect(engine.destination);
    voice.onended = () => { voices.delete(voice); voice.disconnect(); gain.disconnect(); };
    voice.start(now + delay, offset, duration);
    voices.add(voice);
  }
}
