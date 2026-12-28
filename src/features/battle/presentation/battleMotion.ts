import { impactProfile, type ImpactProfile } from "./impactProfile";
import type { BattleCue, CueKind } from "./battleCues";

// Missing device hints are normal. Never persist this local downgrade as a
// preference, or suppress audio, text or the markers needed to play.
export function allowBoardMotion(enabled: boolean, device: { hardwareConcurrency?: number; deviceMemory?: number } = globalThis.navigator ?? {}) {
  return enabled && (device.hardwareConcurrency ?? Infinity) > 2 && (device.deviceMemory ?? Infinity) > 2;
}

export type BoardMotion = Exclude<CueKind, "win" | "loss" | "choice">;
export const durationMs: Record<BoardMotion, number> = {
  deal: 130, deploy: 190, move: 200, summon: 320, effect: 380, retreat: 260,
  turn: 280, attack: 400, hit: 280, intercept: 350, breach: 380,
};

type Point = { x: number; y: number };
export type StageMark = Point & {
  kind: BoardMotion;
  rotation: number;
  delayMs?: number;
  impact?: ImpactProfile;
  edge?: number;
  activation?: BattleCue["activation"];
  strike?: BattleCue["strike"];
  breach?: BattleCue["breach"];
  tint?: BattleCue["tint"];
  trail?: { length: number; angle: number };
};

function center(element: HTMLElement, field: DOMRect): Point {
  const rect = element.getBoundingClientRect();
  return {
    x: 100 * (rect.left + rect.width / 2 - field.left) / field.width,
    y: 100 * (rect.top + rect.height / 2 - field.top) / field.height,
  };
}

// All coordinates and trails come from the rendered seat projection. Avoid caching
// screen positions across resizes, removed cards or changes of practice seats.
export function locateMotion(board: HTMLElement, cue: BattleCue, self: boolean) {
  const kind = cue.kind;
  if (kind === "win" || kind === "loss" || kind === "choice") return;
  const side = board.querySelector<HTMLElement>(`article[data-seat="${cue.seat}"]`);
  if (!side) return;
  const field = board.getBoundingClientRect();
  if (!field.width || !field.height) return;
  const zones = Array.from(side.querySelectorAll<HTMLElement>("[data-zone]"));
  const byZone = (zone?: string) => zone ? zones.find(z => z.dataset.zone === zone) : undefined;
  const cards = cue.card ? Array.from(board.querySelectorAll<HTMLElement>("[data-zone] [data-card-instance]")) : [];
  const card = cards.find(c => c.dataset.cardInstance === cue.card);
  const base = kind === "deploy" && side.querySelector<HTMLElement>('[data-zone="base"] > div:last-child > :last-child');
  const hand = kind === "deal" && side.querySelector<HTMLElement>("[data-hand-edge]");
  const tile = card || base || undefined;
  const anchor = tile || hand || byZone(cue.zone) || side;
  const location = center(anchor, field);
  const mark: StageMark = {
    kind, activation: cue.activation, strike: cue.strike, breach: cue.breach, tint: cue.tint,
    ...location, rotation: self ? 0 : 180,
  };
  if (kind === "attack" || kind === "summon") {
    mark.impact = impactProfile(cue.power);
    // Anchor the landing ring at the foot of the tile, even in compact layouts.
    if (tile?.clientHeight) mark.edge = Math.min(238, tile.clientHeight * 1.67);
  }
  if (kind === "turn") mark.y = self ? 51 : 49;

  // Motion streaks mark the source of a move, a projected power transfer or
  // the scoring player's timeline. No line is drawn to/from hidden cards.
  const endpoint = kind === "move" ? byZone(cue.fromZone)
    : kind === "attack" && cue.breachZone ? board.querySelector<HTMLElement>(`article[data-seat="${1 - cue.seat}"] [data-zone="${cue.breachZone}"]`)
    : (kind === "attack" || kind === "effect" || kind === "intercept") && card && cue.target ? cards.find(c => c.dataset.cardInstance === cue.target)
    : kind === "breach" ? board.querySelector<HTMLElement>(`article[data-seat="${1 - cue.seat}"] :is([data-timeline-count],[data-ui-contract="hero-rush-v2-timeline-stack"])`)
    : undefined;
  if (endpoint) {
    const end = center(endpoint, field);
    const dx = (end.x - location.x) * board.clientWidth / 100;
    const dy = (end.y - location.y) * board.clientHeight / 100;
    const length = Math.hypot(dx, dy);
    if (length > 4) mark.trail = { angle: Math.atan2(dy, dx), length };
  }
  return { mark, face: tile?.querySelector<HTMLElement>("[data-card-face]") };
}

// Freeze a struck tile for 45ms at maximum recoil. The rules and all input
// continue normally. Only animate the local card, never the viewport.
export function cardFrames(mark: StageMark, self: boolean): Keyframe[] | undefined {
  const pose = (offset: number, y: number, scale: number, x = 0): Keyframe => ({
    offset, translate: `${x}px ${self ? y : -y}px`, scale: String(scale),
  });
  const rest = pose(1, 0, 1);
  const impact = mark.impact;
  const weight = impact?.weight;
  switch (mark.kind) {
    case "attack": {
      if (!mark.trail) {
        const pull = impact ? impact.windup * .5 : 3;
        const drive = impact ? -impact.thrust * .35 : -6;
        return [pose(0,0,1), pose(.26,pull,.98), pose(.48,drive,1), pose(.66,drive,1), rest];
      }
      const { angle, length } = mark.trail;
      const thrust = Math.min(impact?.thrust ?? 62, length * (weight == null ? .35 : .24 + .2 * weight));
      const step = (offset: number, distance: number, scale: number) =>
        pose(offset, Math.sin(angle) * distance * (self ? 1 : -1), scale, Math.cos(angle) * distance);
      if (mark.strike === "ranged") return [
        step(0,0,1), step(.29,-thrust*.1,1.075), step(.36,-thrust*.34,.98),
        { ...step(.48,-thrust*.34,.98), easing: "ease-out" }, rest,
      ];
      if (mark.strike === "followUp" || mark.strike === "quick") return [
        step(0,0,1), step(.12,-thrust*.1,1.02), step(.25,thrust*.54,1.06),
        step(.37,thrust*.36,1.02), step(.48,thrust,1.1), { ...step(.62,thrust,1.1), easing:"ease-out" }, rest,
      ];
      if (mark.strike === "airRaid") return [
        step(0,0,1), step(.24,-thrust*.23,1.27), step(.38,thrust*.2,1.3),
        step(.48,thrust,1.04), { ...step(.63,thrust,1.04), easing:"ease-out" }, rest,
      ];
      return [
        { ...step(0, 0, 1), easing: "cubic-bezier(.16,.72,.23,1)" },
        { ...step(.3, -Math.min(impact?.windup ?? 24,length*.16), weight == null ? 1.12 : 1.02 + .16*weight), easing: "cubic-bezier(.62,0,.94,.4)" },
        step(.48, thrust, weight == null ? 1.05 : 1 + .09*weight),
        { ...step(.66, thrust, weight == null ? 1.05 : 1 + .09*weight), easing: "cubic-bezier(.16,.8,.22,1)" },
        rest,
      ];
    }
    case "hit":
      return [pose(0, 0, 1), pose(.07, 15, .90), { ...pose(.23, 15, .90), easing: "ease-out" }, pose(.46, 4, .98), rest];
    case "summon":
      if (weight != null) return [pose(0, -10-35*weight, 1.08+.32*weight), pose(.32, 3, .98-.06*weight),
        pose(.48, 3, .98-.06*weight), rest];
      return [pose(0, -22, 1.23), pose(.31, 2, .96), pose(.45, 2, .96), rest];
    case "deploy":
      return [pose(0, -14, 1.12), pose(.32, 2, .95), pose(.52, 2, .95), rest];
    case "intercept": {
      const trail = mark.trail;
      if (!trail) return [pose(0, 0, 1), pose(.22, -4, 1.02), pose(.59, -4, 1.02), rest];
      const distance = Math.min(54, trail.length * .3);
      const block = (at: number) => pose(at, Math.sin(trail.angle) * distance * (self ? 1 : -1), 1.07, Math.cos(trail.angle) * distance);
      return [pose(0, 0, 1), block(.18), { ...block(.56), easing:"ease-out" }, rest];
    }
    case "effect":
      return [pose(0, 0, 1), pose(.18, 2, .94), pose(.32, -12, 1.13), pose(.55, -12, 1.13), rest];
    case "move": {
      const a = mark.trail?.angle;
      if (a == null) return;
      return [pose(0, Math.sin(a) * (self ? 7 : -7), .97, 7 * Math.cos(a)), rest];
    }
  }
}

export function cueDuration(mark: StageMark) {
  if (mark.impact && mark.kind === "attack") return mark.impact.attackMs;
  if (mark.impact && mark.kind === "summon") return mark.impact.summonMs;
  return durationMs[mark.kind];
}

// Shared by live play and the isolated settings preview. Never move input targets.
export function playCue(board: HTMLElement, cue: BattleCue, bottomSeat: 0 | 1, contactMs?: number) {
  const self = cue.seat === bottomSeat;
  const position = locateMotion(board, cue, self);
  if (!position) return;
  const { face, mark } = position;
  // Travel already owns the face until contact. Align the ink with the landing.
  const landing = contactMs != null && ["deploy","summon","move"].includes(mark.kind);
  if (landing) mark.delayMs = Math.max(0, contactMs - Math.round(cueDuration(mark) * .32));
  const frames = !landing ? cardFrames(mark, self) : undefined;
  const tile = frames && face?.animate?.(frames, { duration: cueDuration(mark) });
  const pair = cue.pairedHit;
  const second = pair && locateMotion(board, {kind:"hit", ...pair}, pair.seat === bottomSeat)?.mark;
  return { mark, second, tile };
}
