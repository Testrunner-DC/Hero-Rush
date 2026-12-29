import { useLayoutEffect, type RefObject } from "react";
import type { BattleViewV2 } from "@hero-rush/game-core";
import { delta, trackMotion } from "../../features/battle/presentation/cardTravel";

// Resolve a visible source only. A redacted event must never be matched by name.
export function effectOrigin(view: BattleViewV2, id?: string) {
  if (!id) return;
  for (const [seat, player] of view.players.entries()) {
    for (const area of ["retreat", "void"] as const) {
      if (player[area].some(c => c.instanceId === id)) return '[data-seat="' + seat + '"] [data-pile="' + area + '"]';
    }
  }
  return '[data-card-id="' + CSS.escape(id) + '"]';
}

// Both the prompt and the non-interactive playback are outside the scaled pitch.
// Rotate the whole group around the face so the copy and controls stay parallel.
function place(panel: HTMLElement, pitch: HTMLElement, face: HTMLElement | null) {
  const wide = pitch.hasAttribute("data-wide-arena");
  panel.style.rotate = wide ? "1.8deg" : "none";
  if (wide) {
    const tiles = pitch.querySelectorAll('[data-ui-contract$=mirrored-field] :is([data-slot],[data-card-id],.hra-power-button)');
    const edge = Math.max(0, ...Array.from(tiles, tile => tile.getBoundingClientRect().right));
    const width = document.documentElement.clientWidth;
    // Leave the log accessible while paying, even when the selected list grows.
    const room = pitch.getBoundingClientRect().right - edge - 32;
    const payment = panel.hasAttribute("data-payment-tray");
    const fit = payment && room >= 174;
    panel.style.maxWidth = (fit ? room : Math.max(0, width - edge - 52)) + "px";
    const left = edge + (fit ? 14 : 34);
    panel.style.left = Math.min(width - panel.offsetWidth - 24, left) - (width - panel.offsetWidth) / 2 + "px";
  } else {
    panel.style.maxWidth = panel.style.left = "";
  }
  panel.style.transformOrigin = face
    ? (face.offsetLeft + face.offsetWidth / 2) + "px " + (face.offsetTop + face.offsetHeight / 2) + "px"
    : "center";
}

export function useEffectEntrance(ref: RefObject<HTMLElement>, pitch: RefObject<HTMLElement>,
  origin: string | undefined, motion: boolean, folded = false, fast = false, host?: HTMLElement | null) {
  useLayoutEffect(() => {
    const panel = ref.current, board = pitch.current;
    if (!panel || !board || folded) return;
    const face = panel.querySelector<HTMLElement>(".hra-cast-face");
    const position = () => place(panel, board, face);
    position();
    const observer = new ResizeObserver(position);
    observer.observe(panel);
    observer.observe(board);
    window.addEventListener("resize", position);
    const animations: Animation[] = [];
    if (motion && typeof panel.animate === "function" && !document.hidden) {
      const tile = origin ? board.querySelector(origin) : null;
      const start = (tile?.querySelector("[data-card-face],img") ?? tile)?.getBoundingClientRect();
      const end = (face ?? panel).getBoundingClientRect();
      const from = face && start?.width && start.height ? start : null;
      const { x, y } = from ? delta(from, end) : { x: 0, y: 16 };
      const scale = from ? Math.max(.12, Math.min(1, from.width / end.width)) : .96;
      const duration = fast ? 155 : 275;
      // Payment is a live drop target: never move its hit area during entrance.
      const moving = host && face ? face : panel;
      animations.push(moving.animate([
        { translate: x + "px " + y + "px", scale: String(scale), rotate: "0deg", opacity: from ? 1 : 0 },
        { translate: "0 0", scale: "1", rotate: moving === panel ? panel.style.rotate : "0deg", opacity: 1 },
      ], { duration, easing: "cubic-bezier(.19,.68,.23,1)" }));
      for (const child of panel.querySelectorAll(".hra-cast-copy,.hra-cast-actions")) {
        if (host && child.matches(".hra-cast-actions")) continue;
        const delay = duration + (child.matches(".hra-cast-actions") ? 42 : 0);
        animations.push(child.animate([
          { visibility: "hidden", opacity: 0, transform: "translateY(-10px)" },
          { visibility: "visible", opacity: 1, transform: "none" },
        ], { duration: fast ? 85 : 125, delay, easing: "ease-out", fill: "backwards" }));
      }
    }
    const stop = animations.length ? trackMotion(animations) : undefined;
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", position);
      stop?.();
    };
  }, [ref, pitch, origin, motion, folded, fast, host]);
}
