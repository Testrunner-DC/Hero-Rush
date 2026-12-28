import { coinBuffer } from "./coinSound";
import { ORDER_FLIP_MS } from "@hero-rush/protocol";
import { impactProfile } from "./impactProfile";
import type { Activation, CueKind } from "./battleCues";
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
  effect: [["slash", 1.65, .64], ["dashSnap", 1.04, .54, .05]],
  turn: [["draw", 1.2, .42], ["thudSnap", 1.06, .33, .11]],
  attack: [["dash", 1.13, .85], ["slashSnap", .86, .58, .19]],
  hit: [["punch", .94, 1], ["slamSnap", .77, .55, .038]],
  intercept: [["block", 1.05, .98], ["strike", 1.27, .55, .018]],
  retreat: [["sweep", .96, .65], ["knock", .78, .48, .15]],
  breach: [["crush", .78, 1], ["punchSnap", .81, .53, .09], ["spark", .69, .39, .11]],
  win: [["rushSnap", 1.1, .6], ["slam", .86, .85, .07], ["strike", 1.2, .52, .19]],
  loss: [["thud", .72, .8], ["air", .6, .28, .12]],
};
const effectLayers: Record<Activation, Layer[]> = {
  action: layers.effect,
  trigger: [["spark", 1.12, .65], ["air", 1.42, .34, .035]],
  response: [["block", 1.58, .66], ["knockSnap", 1.13, .45, .025]],
};

// Share the five-voice budget without cancelling the impact of the same action.
export async function playEffectSound(activation: Activation, volume: number) {
  const engine = context;
  if (!engine || volume <= 0 || document.hidden) return;
  const started = performance.now(), epoch = soundEpoch;
  if (loading) await loading;
  if (!buffer || epoch !== soundEpoch || document.hidden || engine.state !== "running" || performance.now() - started > 180) return;
  const now = engine.currentTime;
  for (const [clip, speed, level, delay = 0] of effectLayers[activation]) {
    if (voices.size >= 5) break;
    startClip(engine, buffer, voices, clip, speed, level, volume, now + delay);
  }
}

let soundEpoch = 0;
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

let coin: AudioBuffer | undefined;
export function playCoinSound(volume: number, elapsedMs: number) {
  const engine = context;
  if (!engine || engine.state !== "running" || document.hidden || volume <= 0 ||
    elapsedMs >= ORDER_FLIP_MS || voices.size >= 5) return;
  coin ??= coinBuffer(engine, ORDER_FLIP_MS / 1000);
  const source = engine.createBufferSource();
  const gain = engine.createGain();
  gain.gain.value = .5 * Math.min(volume,100)/100;
  source.buffer = coin;
  source.connect(gain).connect(engine.destination);
  source.onended = () => { voices.delete(source); source.disconnect(); gain.disconnect(); };
  voices.add(source);
  source.start(engine.currentTime, Math.max(0,elapsedMs)/1000);
  return () => { if (voices.delete(source)) source.stop(); };
}

const cards = new Set<AudioBufferSourceNode>();
let handSequence = 0;
export function stopCardSounds() {
  handSequence++;
  cards.forEach(node => node.stop());
  cards.clear();
}

export function stopSound() {
  stopCardSounds();
  soundEpoch++;
  sequence++;
  voices.forEach(voice => voice.stop());
  voices.clear();
}

export async function playSound(kind: CueKind, volume: number, preview = false, contactMs?: number, power?: number) {
  const engine = context;
  if (!engine || volume <= 0 || document.hidden) return;
  const request = ++sequence;
  const started = performance.now();
  if (loading) await loading;
  if (!buffer || request !== sequence || document.hidden || engine.state !== "running"
    || performance.now() - started > (preview ? 1200 : 180)) return;
  const now = engine.currentTime;
  const impact = kind === "attack" || kind === "summon" ? impactProfile(power) : undefined;
  if (voices.size < 5 && ["attack", "summon", "intercept", "hit", "breach", "win", "loss"].includes(kind)) {
    duckMusic(engine, volume);
  }
  for (const [name, speed, level, delay = 0] of layers[kind]) {
    if (voices.size >= 5) break;
    const landing = contactMs != null && delay > 0 && ["deploy","move","summon"].includes(kind);
    const beat = landing ? contactMs : delay > 0 && impact
      ? kind === "attack" ? impact.strikeMs : impact.summonMs * .32
      : undefined;
    const at = beat != null ? Math.max(0, beat - (performance.now() - started)) / 1000 : delay;
    startClip(engine, buffer, voices, name, speed * (impact?.pitch ?? 1), level, volume, now + at);
  }
}

function startClip(engine: AudioContext, decoded: AudioBuffer, group: Set<AudioBufferSourceNode>,
  name: keyof typeof cuts, speed: number, level: number, volume: number, when: number) {
  const [offset, duration] = cuts[name];
  const voice = engine.createBufferSource();
  const gain = engine.createGain();
  voice.buffer = decoded;
  voice.playbackRate.value = speed;
  gain.gain.value = .46 * level * Math.min(volume, 100) / 100;
  voice.connect(gain).connect(engine.destination);
  voice.onended = () => { group.delete(voice); voice.disconnect(); gain.disconnect(); };
  voice.start(when, offset, duration);
  group.add(voice);
}

// Keep the short paper transients on the audio clock. Ordinary combat cues
// can share a batch with draws without consuming or cancelling their voices.
export async function playCardSounds(delays: readonly number[], volume: number, opening = false) {
  const engine = context;
  if (!engine || !delays.length || volume <= 0 || document.hidden) return;
  const request = handSequence;
  const started = performance.now();
  if (loading) await loading;
  if (!buffer || request !== handSequence || document.hidden || engine.state !== "running") return;
  const elapsed = performance.now() - started;
  const now = engine.currentTime;
  const beats = [...new Set(delays)].sort((a,b) => a-b).slice(0,6);
  const lag = opening && elapsed < 1200 ? Math.max(0, elapsed - beats[0]) : 0;
  // At most six staggered cards plus a single closing snap. The pitch is
  // determined only by position in the public batch, never by card identity.
  for (const [i, delay] of beats.entries()) {
    if (cards.size >= 8 || elapsed - delay - lag > 140) continue;
    const time = now + Math.max(0,delay + lag - elapsed) / 1000;
    const pitch = [1.52,1.69,1.58,1.76,1.62,1.48][i];
    startClip(engine, buffer, cards, "paper", pitch, opening ? .82 : 1, volume, time);
    if (!i && !opening && cards.size < 8) startClip(engine, buffer, cards, "draw", 1.48, .56, volume, time);
    if (i === beats.length - 1 && cards.size < 8) {
      startClip(engine, buffer, cards, "drawSnap", opening ? 1.22 : 1.1, .68, volume, time + (opening ? .304 : .23));
    }
  }
}
