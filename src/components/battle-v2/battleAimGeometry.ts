import type { BattleBaseLocationV2, PlayerIndex } from "@hero-rush/game-core";
import type { Aim, AimState, BoardHit } from "../../features/battle/presentation/battleAim";

export type Point = { x: number; y: number };
type Bounds = Point & { w: number; h: number };

export function hitAt(board: HTMLElement, element: Element | null): BoardHit | null {
  if (!element || !board.contains(element)) return null;
  const side = element.closest<HTMLElement>("article[data-seat]");
  if (!side) return null;
  return {
    seat: Number(side.dataset.seat) as PlayerIndex,
    zone: element.closest<HTMLElement>("[data-zone]")?.dataset.zone as BattleBaseLocationV2 | undefined,
    cardId: element.closest<HTMLElement>("[data-card-id]")?.dataset.cardId,
  };
}

// Use unscaled stage units throughout. Page scroll, zoom and seat changes
// therefore move the card and its overlay together.
export function geometry(board: HTMLElement, aim: Aim, state: AimState, pointer: Point | null) {
  const area = board.getBoundingClientRect();
  if (!area.width || !area.height) return;
  const w = board.offsetWidth, h = board.offsetHeight;
  const local = (p: Point) => ({ x: (p.x - area.left) * w / area.width, y: (p.y - area.top) * h / area.height });
  const bounds = (el?: HTMLElement | null): Bounds | undefined => {
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    return { ...local({ x: r.left + r.width / 2, y: r.top + r.height / 2 }),
      w: r.width * w / area.width, h: r.height * h / area.height };
  };
  const seat = (n: number) => board.querySelector<HTMLElement>(`article[data-seat="${n}"]`);
  const zone = (n: number, key: string) => seat(n)?.querySelector<HTMLElement>(`[data-zone="${CSS.escape(key)}"]`);
  const card = (id: string) => {
    const tile = board.querySelector<HTMLElement>(`article [data-card-id="${CSS.escape(id)}"]`);
    if (tile) return bounds(tile);
    for (const [n, player] of state.players.entries()) {
      for (const kind of ["retreat", "void"] as const) {
        if (player[kind].some(c => c.instanceId === id)) return bounds(seat(n)?.querySelector(`[data-pile="${kind}"]`));
      }
    }
  };
  if (aim.kind === "range") {
    const zones = aim.zones.flatMap(key => {
      const z = zone(aim.enemy, key);
      return bounds(z?.querySelector("[data-card-instance], [data-slot]") ?? z) ?? [];
    });
    return { kind: "range" as const, w, h, zones };
  }
  const from = card(aim.sourceId);
  if (!from) return;
  const points: Point[] = [];
  if (aim.kind === "effect") {
    for (const id of aim.targets) {
      const target = id.startsWith("zone:") ? bounds(zone(state.view.viewer, id.slice(5))) : card(id);
      if (target) points.push(target);
    }
  } else if (aim.forecast) {
    const { target, enemy, zone: key } = aim.forecast;
    const to = target.kind === "breach" ? bounds(zone(enemy, key)?.querySelector("[data-breach-hit]")) : card(target.cardId);
    if (to) points.push(to);
  }
  if (!points.length && pointer) points.push(local(pointer));
  if (!points.length) return;
  return { kind: "line" as const, w, h, from, points };
}
