import { useLayoutEffect, useRef } from "react";
import type { BattleViewV2 } from "@hero-rush/game-core";
import type { boardInteraction } from "../../features/battle/presentation/boardInteractionV2";
import { dragMode, dropIntent, type DragMode, type DropIntent } from "../../features/battle/presentation/boardDrop";
import { hitAt } from "./battleAimGeometry";

type Input = {
  view: BattleViewV2; board: ReturnType<typeof boardInteraction>; key: string;
  busy: boolean; compact: boolean; motion: boolean; selected: ReadonlySet<string>;
  begin: (id: string, mode: DragMode) => void;
  end: (id: string, intent: DropIntent) => void;
  cancel: (prior?: ReadonlySet<string>) => void;
  inspect: (id: string) => void;
};

export function useBoardDrag(input: Input) {
  const ref = useRef<HTMLElement>(null);
  const current = useRef(input);
  useLayoutEffect(() => { current.current = input; });
  useLayoutEffect(() => {
    const pitch = ref.current!;
    const viewport = pitch.closest<HTMLElement>('[data-ui-contract$=fit-viewport]')!;
    const d = input.view.pendingDecision;
    const source = d?.kind === "EFFECT_TARGETS" && d.actor === input.view.viewer
      ? d.continuation.kind === "RESUME_EFFECT_TARGETS" ? d.continuation.sourceCardId : d.continuation.effect.sourceCardId : undefined;
    const anchor = source && pitch.querySelector<HTMLElement>('[data-card-id="' + CSS.escape(source) + '"]');
    if (anchor) anchor.dataset.aimSource = "";
    let finish: ((restore: boolean) => void) | undefined;
    let block = false;
    let timer = 0;
    const cancel = () => finish?.(true);
    const prevent = (e: Event) => e.preventDefault();
    function suppress(e: MouseEvent) {
      if (block && e.detail > 0) { e.preventDefault(); e.stopImmediatePropagation(); }
    }
    function down(e: PointerEvent) {
      if (!e.isPrimary || e.button !== 0 || finish) return;
      block = false;
      const origin = (e.target as Element).closest<HTMLElement>("button[data-card-id]");
      const id = origin?.dataset.cardId ?? '';
      const start = current.current;
      if (!origin || !id || start.busy) return;
      const mode = dragMode(start.view, start.board, id);
      const touch = e.pointerType === "touch";
      if (!mode && !(touch && start.compact)) return;
      let active = false;
      let ghost: HTMLElement | undefined;
      let target: HTMLElement | null = null;
      let aim: DropIntent | null = null;
      let frame = 0;
      let pointer = e;
      let lastX = e.clientX;
      const rect = origin.getBoundingClientRect();
      const hold = touch && start.compact ? window.setTimeout(() => {
        if (active) return;
        block = true;
        current.current.inspect(id);
        finish?.(false);
      }, 450) : 0;
      function draw() {
        frame = 0;
        if (!mode || !active) return;
        const now = current.current;
        const { clientX: x, clientY: y } = pointer;
        const el = document.elementFromPoint(x,y);
        const hit = hitAt(pitch, el);
        if (hit && mode === "attack" && !hit.cardId && !el?.closest("[data-breach-hit]")) hit.zone = undefined;
        const tray = el?.closest<HTMLElement>(".hra-decision-dock:has([data-payment-tray])");
        aim = dropIntent(now.view, now.board, mode, id, hit && { ...hit, breach: !!el?.closest("[data-breach-hit]") }, now.selected, !!tray);
        const next = aim ? tray ?? el?.closest<HTMLElement>("[data-card-id], [data-zone]") ?? null : null;
        if (target !== next) {
          target?.removeAttribute("data-drop");
          target = next;
          target?.setAttribute("data-drop", mode);
        }
        if (ghost) {
          const snap = target && mode !== "pay" ? target.getBoundingClientRect() : null;
          const dx = snap ? (snap.left + snap.width / 2 - x) * .42 : 0;
          const dy = snap ? (snap.top + snap.height / 2 - y) * .42 : 0;
          const tilt = now.motion ? Math.min(9, Math.max(-9, (x-lastX)*.28)) : 0;
          ghost.style.transform = "translate3d(" + (x-rect.width/2+dx) + "px," + (y-rect.height/2+dy-(touch?28:0)) + "px,0) rotate(" + tilt + "deg) scale(" + (now.motion ? 1.08 : 1) + ")";
          lastX = x;
        }
        if (touch && now.compact && !tray) {
          const box = viewport.getBoundingClientRect();
          const edge = y < box.top + 30 ? -9 : y > box.bottom - 30 ? 9 : 0;
          const old = viewport.scrollTop;
          if (edge) viewport.scrollTop += edge;
          if (old !== viewport.scrollTop) frame = requestAnimationFrame(draw);
        }
      }
      function move(ev: PointerEvent) {
        if (ev.pointerId !== e.pointerId) return;
        pointer = ev;
        if (!active) {
          const dx = Math.abs(ev.clientX-e.clientX), dy = Math.abs(ev.clientY-e.clientY);
          if (Math.hypot(dx,dy) < (touch ? 10 : 6)) return;
          clearTimeout(hold);
          if (!mode || (touch && origin!.closest("[data-hand-edge]") && dx > dy * 1.3)) { finish?.(false); return; }
          active = block = true;
          origin!.setPointerCapture(ev.pointerId);
          pitch.dataset.dragCard = id;
          pitch.dataset.dragMode = mode;
          origin!.dataset.lifted = mode;
          if (mode !== "attack" && mode !== "aim") {
            const face = origin!.querySelector<HTMLElement>("[data-card-face]");
            if (face) {
              ghost = document.createElement("div");
              ghost.className = "hra-lift";
              ghost.setAttribute("aria-hidden", "true");
              ghost.style.width = rect.width + "px";
              ghost.style.height = rect.height + "px";
              ghost.append(face.cloneNode(true));
              document.body.append(ghost);
            }
          }
          start.begin(id, mode);
        }
        if (!frame) frame = requestAnimationFrame(draw);
      }
      function up(ev: PointerEvent) {
        if (ev.pointerId !== e.pointerId) return;
        if (active) {
          pointer = ev;
          cancelAnimationFrame(frame);
          draw();
        }
        finish?.(!aim);
        if (aim && !current.current.busy) current.current.end(id, aim);
      }
      finish = restore => {
        clearTimeout(hold);
        cancelAnimationFrame(frame);
        window.removeEventListener("pointermove", move, true);
        window.removeEventListener("pointerup", up, true);
        window.removeEventListener("pointercancel", cancel, true);
        origin.removeEventListener("lostpointercapture", cancel);
        if (origin.hasPointerCapture(e.pointerId)) origin.releasePointerCapture(e.pointerId);
        delete pitch.dataset.dragCard;
        delete pitch.dataset.dragMode;
        delete origin.dataset.lifted;
        target?.removeAttribute("data-drop");
        if (ghost && restore && current.current.motion && origin.isConnected) {
          const unit = origin.querySelector<HTMLElement>("[data-card-face]");
          unit?.animate?.([{ scale: ".9", opacity: .55 }, { scale: "1", opacity: 1 }], { duration: 115, easing: "ease-out" });
        }
        ghost?.remove();
        finish = undefined;
        if (block) {
          clearTimeout(timer);
          timer = window.setTimeout(() => { block = false; }, 400);
        }
        if (active && restore) current.current.cancel(start.selected);
      };
      window.addEventListener("pointermove", move, true);
      window.addEventListener("pointerup", up, true);
      window.addEventListener("pointercancel", cancel, true);
      origin.addEventListener("lostpointercapture", cancel);
    }
    function escape(e: KeyboardEvent) {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (finish) { e.preventDefault(); cancel(); }
      else if (!current.current.view.pendingDecision && !document.querySelector('[role="dialog"]') &&
        !pitch.parentElement?.querySelector(".hra-decision-dock")) current.current.cancel();
    }
    function context(e: MouseEvent) {
      e.preventDefault();
      if (finish) cancel();
      else current.current.cancel();
    }
    function blank(e: MouseEvent) {
      if (!(e.target as Element).closest("button,a,[role=button],[data-zone]") && !current.current.view.pendingDecision) current.current.cancel();
    }
    pitch.addEventListener("pointerdown", down, true);
    pitch.addEventListener("click", suppress, true);
    pitch.addEventListener("click", blank);
    pitch.addEventListener("dragstart", prevent);
    pitch.addEventListener("contextmenu", context);
    window.addEventListener("keydown", escape, true);
    window.addEventListener("blur", cancel);
    window.addEventListener("resize", cancel);
    return () => {
      finish?.(false);
      if (anchor) delete anchor.dataset.aimSource;
      clearTimeout(timer);
      pitch.removeEventListener("pointerdown", down, true);
      pitch.removeEventListener("click", suppress, true);
      pitch.removeEventListener("click", blank);
      pitch.removeEventListener("dragstart", prevent);
      pitch.removeEventListener("contextmenu", context);
      window.removeEventListener("keydown", escape, true);
      window.removeEventListener("blur", cancel);
      window.removeEventListener("resize", cancel);
    };
  }, [input.key, input.busy, input.compact]);
  return ref;
}
