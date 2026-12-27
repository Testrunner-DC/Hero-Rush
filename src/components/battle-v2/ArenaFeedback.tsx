import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { BattleViewV2, PlayerIndex } from "@hero-rush/game-core";
import { useLocale } from "../../i18n/locale";
import { changeFeedback, useBattleFeedback } from "../../hooks/useBattleFeedback";
import { newBattleEvents } from "../../features/battle/presentation/newBattleEvents";
import { battleCue, type BattleCue } from "../../features/battle/presentation/battleCues";
import { playSound, stopSound, unlockSound } from "../../features/battle/presentation/battleSound";
import "./arenaFeedback.css";

export function SoundToggle() {
  const { t } = useLocale();
  const { sound, volume } = useBattleFeedback();
  const enabled = sound && volume > 0;
  const label = enabled ? t("Mute sound effects", "关闭音效", "ปิดเสียงเอฟเฟกต์") : t("Enable sounds", "开启音效", "เปิดเสียง");
  return <button type="button" className="ml-auto grid size-9 shrink-0 place-items-center rounded-md text-slate-600 hover:bg-slate-100"
    data-sound-toggle aria-label={label} title={label} onClick={() => {
      changeFeedback({ sound: !enabled, volume: volume || 55 });
      if (!enabled) {
        unlockSound();
        void playSound("deal", volume || 55, true);
      }
    }}>
    <svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19" stroke="currentColor" strokeWidth="1.9" fill="none" strokeLinejoin="round" strokeLinecap="round">
      <path d="M3 9h4l5-4v14l-5-4H3z"/>
      <path d={enabled ? "M16 9a5 5 0 0 1 0 6M19 5a10 10 0 0 1 0 14" : "m16 9 6 6m0-6-6 6"}/>
    </svg>
  </button>;
}

type Pulse = { kind: BattleCue["kind"]; x: number; y: number; self: boolean; id: number };

function locate(board: HTMLElement, cue: BattleCue) {
  const side = board.querySelector<HTMLElement>(`article[data-seat="${cue.seat}"]`);
  if (!side) return;
  const card = cue.card && [...board.querySelectorAll<HTMLElement>("[data-card-instance]")].find(c => c.dataset.cardInstance === cue.card);
  const zone = cue.zone && [...side.querySelectorAll<HTMLElement>("[data-zone]")].find(z => z.dataset.zone === cue.zone);
  const landing = cue.kind === "deploy" ? side.querySelector<HTMLElement>('[data-zone="base"] > div:last-child > :last-child')
    : cue.kind === "deal" ? side.querySelector<HTMLElement>("[data-hand-edge]") : null;
  const target = card || landing || zone || side;
  const field = board.getBoundingClientRect();
  const rect = target.getBoundingClientRect();
  if (!field.width || !field.height) return;
  return {
    tile: card || landing,
    x: 100 * (rect.left + rect.width / 2 - field.left) / field.width,
    y: 100 * (rect.top + rect.height / 2 - field.top) / field.height,
  };
}

export default function ArenaFeedback({ view, events, bottomSeat, neutral }: {
  view: BattleViewV2; events: readonly unknown[]; bottomSeat: PlayerIndex; neutral: boolean;
}) {
  const { sound, volume, motion } = useBattleFeedback();
  const layer = useRef<HTMLDivElement>(null);
  const previous = useRef({ view, events });
  const [pulse, setPulse] = useState<Pulse>();
  const tileAnimation = useRef<Animation>();
  useEffect(() => {
    function unlock() { if (sound && volume) unlockSound(); }
    function hide() { if (document.hidden) { stopSound(); setPulse(undefined); tileAnimation.current?.cancel(); } }
    window.addEventListener("pointerdown", unlock, true);
    window.addEventListener("click", unlock, true);
    window.addEventListener("keydown", unlock, true);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("pointerdown", unlock, true);
      window.removeEventListener("click", unlock, true);
      window.removeEventListener("keydown", unlock, true);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [sound, volume]);
  useEffect(() => () => {
    tileAnimation.current?.cancel();
    stopSound();
  }, []);

  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    function cancelMotion() {
      if (!motion || media.matches) {
        tileAnimation.current?.cancel();
        setPulse(undefined);
      }
    }
    cancelMotion();
    media.addEventListener?.("change", cancelMotion);
    return () => media.removeEventListener?.("change", cancelMotion);
  }, [motion]);

  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = { view, events };
    if (before.view.matchId !== view.matchId || before.view.revision >= view.revision || document.hidden) return;
    const cue = battleCue(newBattleEvents(before.events, events), before.view, view, neutral);
    if (!cue) return;
    if (sound) void playSound(cue.kind, volume);
    const board = layer.current?.parentElement;
    if (!board || !motion || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (cue.kind === "win" || cue.kind === "loss") return;
    const point = locate(board, cue);
    if (!point) return;
    const self = cue.seat === bottomSeat;
    tileAnimation.current?.cancel();
    if (point.tile?.animate && cue.kind !== "deal") {
      const offset = self ? 1 : -1;
      // On the wide board a unit has only 7px of free space on each end.
      const wide = board.hasAttribute("data-wide-arena");
      const distance = wide ? (cue.kind === "attack" ? -7 : 4)
        : cue.kind === "attack" ? -16 : cue.kind === "hit" ? 8 : 13;
      const scale = cue.kind === "hit" ? .91 : wide ? 1.035 : 1.075;
      tileAnimation.current = point.tile.animate([
        { translate: "0 0", scale: "1" },
        { translate: "0 " + offset * distance + "px", scale: String(scale), offset: .27 },
        { translate: "0 0", scale: "1" },
      ], { duration: 260, easing: "cubic-bezier(.22,.72,.32,1)" });
    }
    setPulse({ kind: cue.kind, self, x: point.x, y: point.y, id: view.revision });
  }, [events, view, bottomSeat, neutral, sound, volume, motion]);

  return <div ref={layer} aria-hidden="true" className="pointer-events-none absolute inset-0 z-40 overflow-hidden">
    {pulse && motion && <div key={pulse.id} data-arena-cue={pulse.kind} data-side={pulse.self ? "self" : "opponent"}
      style={{ left: pulse.x + "%", top: pulse.y + "%" }} className="hra-pulse"
      onAnimationEnd={event => { if (event.target === event.currentTarget) setPulse(undefined); }}>
      <i/><b/>
      <svg viewBox="-100 -100 200 200" fill="currentColor">
        <path d="M-20-22 -65-87 -30-31 -29-51 -13-22 M20-15 88-52 43-20 64-23 22-8 M28 8 87 21 45 17 63 34 25 14 M14 20 39 72 24 51 30 87 6 25 M-21 18 -86 56 -46 25 -61 26 -24 11 M-23-7 -87-24 -45-17 -60-32Z"/>
        <path fill="#fff" d="M-15-15 -40-64 -10-21 M18-8 67-30 24-6 M12 16 31 62 5 24 M-16 9 -64 36 -24 9"/>
      </svg>
    </div>}
  </div>;
}
