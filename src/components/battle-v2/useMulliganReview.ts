import { useLayoutEffect, useRef, useState } from "react";
import type { BattleViewV2, GameEventV2, PlayerIndex } from "@hero-rush/game-core";
import { newBattleEvents } from "../../features/battle/presentation/newBattleEvents";
import { MULLIGAN_REVIEW_MS } from "../../features/battle/presentation/practicePacing";

interface OpeningHand {
  seat: PlayerIndex;
  cardIds: string[];
  drawnIds: string[];
  turnDraws: number;
}

export function useMulliganReview(view: BattleViewV2, events: readonly unknown[]) {
  const previous = useRef({ view, events });
  const [review, setReview] = useState<OpeningHand>();
  const [collection, setCollection] = useState<OpeningHand>();
  useLayoutEffect(() => {
    const { view: before, events: priorEvents } = previous.current;
    previous.current = { view, events };
    if (before.matchId !== view.matchId || before.revision > view.revision || view.status === "finished") {
      setReview(undefined);
      setCollection(undefined);
      return;
    }
    const decision = before.pendingDecision;
    if (decision?.kind !== "MULLIGAN" || decision.actor !== before.viewer || view.revision <= before.revision
      || (view.flow.kind === "SETUP_MULLIGAN" && !view.flow.completed[decision.actor])) return;
    const hand = view.players[decision.actor].hand.slice(0, decision.choices.length);
    const drawnIds = hand.filter(card => !decision.choices.includes(card.instanceId)).map(card => card.instanceId);
    if (hand.length && drawnIds.length) {
      const turnDraws = (newBattleEvents(priorEvents, events) as readonly GameEventV2[]).reduce((total, event) =>
        event?.type === "TURN_CARDS_DRAWN" && event.actor === decision.actor ? total + event.count : total, 0);
      setCollection(undefined);
      setReview({ seat: decision.actor, cardIds: hand.map(card => card.instanceId), drawnIds, turnDraws });
    }
  }, [view, events]);
  useLayoutEffect(() => {
    if (!review) return;
    const timer = window.setTimeout(() => {
      setCollection(review);
      setReview(undefined);
    }, MULLIGAN_REVIEW_MS);
    return () => window.clearTimeout(timer);
  }, [review]);
  return { review, collection };
}
