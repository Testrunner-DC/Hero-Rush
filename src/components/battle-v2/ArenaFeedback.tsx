import { isOwnActivation } from "../../features/battle/presentation/effectHistory";
import { travelPlan } from "../../features/battle/presentation/travelPlan";
import { playTravel } from "../../features/battle/presentation/cardTravel";
import { playTimelineTravel } from "../../features/battle/presentation/timelineTravel";
import {back} from "../../utils/outfit";
import { MAIN_CARD_BACK_URL, RUSH_CARD_BACK_URL } from "./BattleCardV2";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { BattleViewV2, PlayerIndex } from "@hero-rush/game-core";
import { useLocale } from "../../i18n/locale";
import { changeFeedback, useBattleFeedback } from "../../hooks/useBattleFeedback";
import { newBattleEvents } from "../../features/battle/presentation/newBattleEvents";
import { battleCue } from "../../features/battle/presentation/battleCues";
import { playCardSounds, playEffectSound, playSound, stopSound, unlockSound } from "../../features/battle/presentation/battleSound";
import { playCue, type StageMark } from "../../features/battle/presentation/battleMotion";
import { ImpactMark } from "./ImpactMark";
import { OutcomeMarks } from "./OutcomeMarks";
import { locateOutcomes, outcomeGroups, type LocatedOutcome } from "../../features/battle/presentation/outcomeMarks";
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

export default function ArenaFeedback({ view, events, bottomSeat, neutral, watching = false, motion, lite = false, reviewingSeat, collection }: {
  watching?: boolean;
  view: BattleViewV2; events: readonly unknown[]; bottomSeat: PlayerIndex; neutral: boolean; motion: boolean; lite?: boolean;
  reviewingSeat?: PlayerIndex;
  collection?: { seat: PlayerIndex; cardIds: string[]; turnDraws: number };
}) {
  const { sound, volume } = useBattleFeedback();
  const layer = useRef<HTMLDivElement>(null);
  const previous = useRef({ view, events, neutral });
  const [pulse, setPulse] = useState<{ id: number; mark: StageMark; second?: StageMark }>();
  const [outcomes, setOutcomes] = useState<{ id:number; marks:LocatedOutcome[] }>();
  const active = useRef(new Set<() => void>());
  const collected = useRef(collection);
  const stopTravel = () => {
    active.current.forEach(cancel => cancel());
    active.current.clear();
  };
  const tileAnimation = useRef<Animation>();
  useEffect(() => {
    function unlock() { if (sound && volume) unlockSound(); }
    function hide() { if (document.hidden) { stopSound(); setPulse(undefined); setOutcomes(undefined); tileAnimation.current?.cancel(); } }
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
    stopTravel();
    tileAnimation.current?.cancel();
    stopSound();
  }, []);

  useLayoutEffect(() => {
    if (collection === collected.current) return;
    collected.current = collection;
    if (!collection || !motion || !layer.current || document.hidden) return;
    const { seat, cardIds, turnDraws } = collection;
    const hand = view.players[seat].hand;
    const handIds = new Set(hand.map(card => card.instanceId));
    const flights = cardIds.filter(id => handIds.has(id)).map((id, index) => ({
      from: { seat, area: "opening" }, to: { seat, area: "hand", id }, back: false, delay: index * 45,
    }));
    if (turnDraws) flights.push(...hand.slice(cardIds.length, cardIds.length + turnDraws).map(({ instanceId }, index) => ({
      from: { seat, area: "deck" }, to: { seat, area: "hand", id: instanceId }, back: false, delay: 540 + index * 105,
    })));
    const travel = playTravel(layer.current, { flights, shuffles: [] }, seat => back(view.players[seat].appearance?.main, "main") ?? MAIN_CARD_BACK_URL, lite);
    if (!travel) return;
    active.current.add(travel.cancel);
    void travel.finished.then(() => active.current.delete(travel.cancel));
  }, [collection, view, motion, lite]);

  useLayoutEffect(() => {
    if (!motion) {
      stopTravel();
      tileAnimation.current?.cancel();
      setPulse(undefined);
      setOutcomes(undefined);
    }
  }, [motion]);

  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = { view, events, neutral };
    const seatChanged = before.view.viewer !== view.viewer && !neutral;
    if (before.neutral !== neutral || seatChanged || before.view.matchId !== view.matchId || before.view.revision > view.revision) {
      stopTravel();
      tileAnimation.current?.cancel();
      stopSound();
      setPulse(undefined);
      setOutcomes(undefined);
      return;
    }
    if (before.view.revision === view.revision || document.hidden) return;
    if (!sound && !motion) return;
    const added = newBattleEvents(before.events, events);
    const manual = !watching && added.find(e => isOwnActivation(e, view.viewer));
    if (manual && sound) void playEffectSound(manual.activation, volume);
    const feedback = manual ? added.filter(e => !isOwnActivation(e, view.viewer)) : added;
    const plan = travelPlan(before.view, view, added, neutral);
    if (reviewingSeat !== undefined) {
      plan.flights = plan.flights.filter(flight => flight.to.seat !== reviewingSeat || flight.to.area !== "hand");
      plan.shuffles = plan.shuffles.filter(seat => seat !== reviewingSeat);
    }
    const travel = motion && layer.current
      ? playTravel(layer.current, plan, seat=>back(view.players[seat].appearance?.main,"main")??MAIN_CARD_BACK_URL, lite)
      : undefined;
    const timeline = motion && layer.current
      ? playTimelineTravel(layer.current, before.view, view, seat=>back(view.players[seat].appearance?.rush,"rush")??RUSH_CARD_BACK_URL, lite) : undefined;
    for (const beat of [travel, timeline]) {
      if (!beat) continue;
      active.current.add(beat.cancel);
      void beat.finished.then(() => active.current.delete(beat.cancel));
    }
    const board = layer.current?.parentElement;
    if (board && motion) {
      const groups = outcomeGroups(before.view, view, feedback);
      const marks = locateOutcomes(board, lite ? groups.slice(0,2) : groups, travel?.contactAt);
      setOutcomes(marks.length ? { id:view.revision, marks } : undefined);
    }
    const cue = battleCue(feedback, before.view, view, neutral);
    if (sound && view.status !== "finished") {
      const draws = plan.flights.filter(f => f.from.area === "deck" && f.to.area === "hand");
      // On a shared screen the next opening hand starts immediately after an
      // exchange. Play one return beat instead of two overlapping deals.
      if (draws.length && view.pendingDecision?.kind === "MULLIGAN") void playSound("deal", volume);
      else if (draws.length) void playCardSounds(draws.map(f => f.delay), volume);
    }
    if (!cue) return;
    const contact = travel?.contactAt(cue.seat, cue.card, cue.zone);
    if (sound && cue.kind !== "deal" && cue.kind !== "effect") void playSound(cue.kind, volume, false, contact, cue.power);
    if (!board || !motion) return;
    if (lite && !["attack","hit","intercept","breach","effect"].includes(cue.kind)) return;
    const played = playCue(board, cue.kind === "intercept"
      ? { ...cue, target: before.view.combat?.attacker?.cardId } : cue, bottomSeat, contact);
    if (!played) return;
    tileAnimation.current?.cancel();
    tileAnimation.current = played.tile;
    setPulse({ id: view.revision, mark: played.mark, second: played.second });
  }, [events, view, bottomSeat, neutral, watching, sound, volume, motion, lite, reviewingSeat]);

  return <div ref={layer} aria-hidden="true" className="pointer-events-none absolute inset-0 z-40 overflow-hidden">
    {pulse?.second && motion && <ImpactMark paired key={"pair:" + pulse.id} mark={pulse.second} />}
    {pulse && motion && <ImpactMark paired={!!pulse.second} key={pulse.id} mark={pulse.mark}
      onFinish={() => setPulse(current => current === pulse ? undefined : current)} />}
    {outcomes && motion && <OutcomeMarks key={"outcomes:"+outcomes.id} marks={outcomes.marks}
      onClear={() => setOutcomes(current => current === outcomes ? undefined : current)} />}
  </div>;
}
