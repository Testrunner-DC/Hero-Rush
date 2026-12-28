import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { BattleViewV2, PlayerIndex } from "@hero-rush/game-core";
import { useLocale } from "../../i18n/locale";
import { changeFeedback, useBattleFeedback } from "../../hooks/useBattleFeedback";
import { newBattleEvents } from "../../features/battle/presentation/newBattleEvents";
import { battleCue } from "../../features/battle/presentation/battleCues";
import { playSound, stopSound, unlockSound } from "../../features/battle/presentation/battleSound";
import { locateMotion, cardFrames, durationMs, type StageMark } from "../../features/battle/presentation/battleMotion";
import { ImpactMark } from "./ImpactMark";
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

export default function ArenaFeedback({ view, events, bottomSeat, neutral, motion }: {
  view: BattleViewV2; events: readonly unknown[]; bottomSeat: PlayerIndex; neutral: boolean; motion: boolean;
}) {
  const { sound, volume } = useBattleFeedback();
  const layer = useRef<HTMLDivElement>(null);
  const previous = useRef({ view, events });
  const [pulse, setPulse] = useState<{ id: number; mark: StageMark }>();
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
    if (before.view.matchId !== view.matchId || before.view.revision > view.revision) {
      tileAnimation.current?.cancel();
      stopSound();
      setPulse(undefined);
      return;
    }
    if (before.view.revision === view.revision || document.hidden) return;
    tileAnimation.current?.cancel();
    setPulse(undefined);
    if (!sound && !motion) return;
    const cue = battleCue(newBattleEvents(before.events, events), before.view, view, neutral);
    if (!cue) return;
    if (sound) void playSound(cue.kind, volume);
    const board = layer.current?.parentElement;
    if (!board || !motion || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const self = cue.seat === bottomSeat;
    const position = locateMotion(board, cue, self);
    if (!position) return;
    const { face, mark } = position;
    const frames = cardFrames(mark, self);
    if (face?.animate && frames) {
      tileAnimation.current = face.animate(frames, { duration: durationMs[mark.kind] });
    }
    setPulse({ id: view.revision, mark });
  }, [events, view, bottomSeat, neutral, sound, volume, motion]);

  return <div ref={layer} aria-hidden="true" className="pointer-events-none absolute inset-0 z-40 overflow-hidden">
    {pulse && motion && <ImpactMark key={pulse.id} mark={pulse.mark}
      onFinish={() => setPulse(current => current === pulse ? undefined : current)} />}
  </div>;
}
