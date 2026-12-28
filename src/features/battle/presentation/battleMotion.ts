import type { BattleCue, CueKind } from "./battleCues";

// Missing device hints are normal. Never persist this local downgrade as a
// preference, or suppress audio, text or the markers needed to play.
export function allowBoardMotion(enabled: boolean, device: { hardwareConcurrency?: number; deviceMemory?: number } = globalThis.navigator ?? {}) {
  return enabled && (device.hardwareConcurrency ?? Infinity) > 2 && (device.deviceMemory ?? Infinity) > 2;
}

export type BoardMotion = Exclude<CueKind, "win" | "loss" | "choice">;
export const durationMs: Record<BoardMotion, number> = {
  deal: 130, deploy: 190, move: 200, summon: 320, effect: 260, retreat: 260,
  turn: 280, attack: 230, hit: 280, intercept: 260, breach: 380,
};

type Point = { x: number; y: number };
export type StageMark = Point & {
  kind: BoardMotion;
  rotation: number;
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
  const mark: StageMark = { kind, ...location, rotation: self ? 0 : 180 };
  if (kind === "turn") mark.y = self ? 51 : 49;

  // Motion streaks mark the source of a move, a projected power transfer or
  // the scoring player's timeline. No line is drawn to/from hidden cards.
  const endpoint = kind === "move" ? byZone(cue.fromZone)
    : kind === "effect" && card && cue.target ? cards.find(c => c.dataset.cardInstance === cue.target)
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
  switch (mark.kind) {
    case "attack":
      return [pose(0, 0, 1), pose(.24, 3, .98), pose(.42, -6, 1), pose(.62, -6, 1), rest];
    case "hit":
      return [pose(0, 0, 1), pose(.09, 6, .95), pose(.25, 6, .95), rest];
    case "summon":
      return [pose(0, -6, .84), pose(.31, 3, 1.024), pose(.45, 3, 1.024), rest];
    case "deploy":
      return [pose(0, -6, .90), pose(.42, 2, 1), rest];
    case "intercept":
      return [pose(0, 0, 1), pose(.22, -4, 1.02), pose(.59, -4, 1.02), rest];
    case "move": {
      const a = mark.trail?.angle;
      if (a == null) return;
      return [pose(0, Math.sin(a) * (self ? 7 : -7), .97, 7 * Math.cos(a)), rest];
    }
  }
}
