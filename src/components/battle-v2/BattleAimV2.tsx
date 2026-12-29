import BattleLink from "./BattleLink";
import { useLayoutEffect, useRef, useState } from "react";
import { useLocale } from "../../i18n/locale";
import { battleAim, canAim, projectedOutcome, type Aim, type AimState } from "../../features/battle/presentation/battleAim";
import { geometry, hitAt, type Point } from "./battleAimGeometry";
import "./battleAim.css";

type Drawing = { aim: Aim; frame: NonNullable<ReturnType<typeof geometry>> };

function useDrawing(state: AimState) {
  const ref = useRef<HTMLDivElement>(null);
  const [drawing, setDrawing] = useState<Drawing>();
  const { view, players, selected, disabled } = state;
  useLayoutEffect(() => {
    const board = ref.current?.parentElement;
    if (!board || !canAim(state)) { setDrawing(undefined); return; }
    let pointer: Point | null = null;
    let lastElement: Element | null = null;
    let frame = 0;
    let movingUntil = 0;
    const update = () => {
      frame = 0;
      const element = pointer ? document.elementFromPoint(pointer.x, pointer.y) : lastElement;
      const hit = hitAt(board, element);
      // Air Raid has a separate button even when the zone contains a character.
      if (!view.pendingDecision && hit && view.flow.kind !== "BATTLE_ADJUST"
        && !hit.cardId && !element?.closest("[data-breach-hit]")) hit.zone = undefined;
      const aim = battleAim(state, hit);
      const scene = aim && geometry(board, aim, state, pointer);
      setDrawing(aim && scene ? { aim, frame: scene } : undefined);
      if (scene && performance.now() < movingUntil) frame = requestAnimationFrame(update);
    };
    const queue = () => { if (!frame) frame = requestAnimationFrame(update); };
    const onTransition = (event: TransitionEvent) => {
      if (!["transform", "translate", "rotate", "scale"].includes(event.propertyName)
          || !(event.target as Element).hasAttribute("data-card-id")) return;
      if (event.type === "transitionrun") movingUntil = performance.now() + 160;
      queue();
    };
    const clear = () => { lastElement = pointer = null; queue(); };
    const scroll = () => { if (pointer) queue(); };
    const viewport = board.closest("[data-ui-contract$=fit-viewport]");
    const onFocus = (event: FocusEvent) => {
      lastElement = event.target as Element;
      pointer = null;
      queue();
    };
    const onPointer = (event: PointerEvent) => {
      const dragging = board.hasAttribute("data-drag-card");
      const el = (event.target as Element).closest("[data-card-id], [data-zone] > button, [data-zone]");
      if (!dragging && el === lastElement && !pointer) return;
      lastElement = el;
      pointer = dragging ? { x: event.clientX, y: event.clientY } : null;
      queue();
    };
    board.addEventListener("pointermove", onPointer, true);
    board.addEventListener("pointerover", onPointer, true);
    board.addEventListener("focusin", onFocus);
    board.addEventListener("focusout", clear);
    board.addEventListener("transitionrun", onTransition);
    board.addEventListener("transitionend", onTransition);
    board.addEventListener("pointerleave", clear);
    for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) board.addEventListener(name, clear, true);
    window.addEventListener("blur", clear);
    window.addEventListener("resize", clear);
    viewport?.addEventListener("scroll", scroll);
    const observer = new ResizeObserver(queue);
    observer.observe(board);
    update();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      board.removeEventListener("pointermove", onPointer, true);
      board.removeEventListener("pointerover", onPointer, true);
      board.removeEventListener("focusin", onFocus);
      board.removeEventListener("focusout", clear);
      board.removeEventListener("transitionrun", onTransition);
      board.removeEventListener("transitionend", onTransition);
      board.removeEventListener("pointerleave", clear);
      for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) board.removeEventListener(name, clear, true);
      window.removeEventListener("blur", clear);
      window.removeEventListener("resize", clear);
      viewport?.removeEventListener("scroll", scroll);
    };
  }, [view, players, selected, disabled]);
  return { ref, drawing };
}

function AimCaption({ aim }: { aim: Aim }) {
  const { t } = useLocale();
  if (aim.kind === "range") return <>
    <b>R{aim.range} · {t("Base reach", "基础射程", "ระยะพื้นฐาน")}</b>
    <small>{aim.zones.length
      ? t("Effects may change targets", "卡效可能改变可选目标", "เอฟเฟกต์อาจเปลี่ยนเป้าหมาย")
      : t("No zones in range", "基础射程内无战区", "ไม่มีเขตในระยะ")}</small>
  </>;
  if (aim.kind !== "attack" || !aim.forecast) return null;
  const f = aim.forecast;
  return <>
    {f.opposingPower !== null && <strong>{f.power} <i>VS</i> {f.opposingPower}</strong>}
    <b>{projectedOutcome(f, t)}</b>
    <small>R{f.reach}{f.rushCount > 0 && f.timeline !== undefined && " · "+t("Timeline","时间线","ไทม์ไลน์")+" "+f.timeline+" → "+(f.timeline + f.rushCount)}</small>
    <small>{t("Before effects & counters", "未计后续卡效与应对", "ก่อนเอฟเฟกต์และโต้กลับ")}</small>
  </>;
}

export function BattleAimV2(state: AimState) {
  const { ref, drawing } = useDrawing(state);
  const frame = drawing?.frame;
  const aim = drawing?.aim;
  const showCaption = aim?.kind === "range" || (aim?.kind === "attack" && aim.forecast);
  const left = frame?.kind === "line" && frame.w >= 700 && frame.points[0].x > frame.w * .62;
  return <div ref={ref} className="hra-aim" data-aim={aim?.kind} data-small={frame && frame.w < 700 || undefined}>
    {frame && <svg aria-hidden="true" viewBox={`0 0 ${frame.w} ${frame.h}`} preserveAspectRatio="none">
      {frame.kind === "range" ? frame.zones.map(({ x, y, w, h }, i) =>
        <rect key={i} data-in-range="" x={x-w/2-3} y={y-h/2-3} width={w+6} height={h+6} rx="6"
          fill="currentColor" fillOpacity=".09" stroke="currentColor" strokeWidth="1.8" />) :
        frame.points.map((target, i) => <BattleLink key={i} from={frame.from} to={target}
          color={aim?.kind === "effect" ? "#41cef4" : "#ff4355"} />)}
    </svg>}
    {showCaption && <div className="hra-aim-readout" role="status" data-left={left || undefined}>
      <AimCaption aim={aim} />
    </div>}
  </div>;
}
