import { canAutoPass } from "../../features/battle/presentation/boardInteractionV2";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { BattleViewV2, BattleBaseLocationV2 } from "@hero-rush/game-core";
import type { GameCommandV2Message } from "@hero-rush/protocol";
import { loadSettings } from "../../lib/displaySettings";
import { destinationIntent } from "../../features/battle/presentation/decisionPresentationV2";
import { canSendDecision } from "../../features/battle/presentation/decisionBindingV2";

type Reservation = { match: string; seat: number; revision: number; card: string; zone: BattleBaseLocationV2 };
type Submit = (command: GameCommandV2Message) => void;

// Only a deliberate drop followed by a confirmed cost can continue a call.
// No continuation is reconstructed from a reconnect, replay or a later call.
export function useCallReservation(view: BattleViewV2, busy: boolean, submit: Submit) {
  const [plan, setPlan] = useState<Reservation>();
  const confirmed = useRef<string>();
  const decision = view.pendingDecision;
  const belongs = plan && view.matchId === plan.match && view.viewer === plan.seat;
  const payment = belongs && decision?.kind === "SUMMON_PAYMENT" && decision.actor === view.viewer &&
    decision.continuation.cardId === plan.card && view.revision === plan.revision + 1;
  const zone = payment ? plan.zone : undefined;

  function reserve(card: string, destination: BattleBaseLocationV2) {
    if (busy) return;
    confirmed.current = undefined;
    setPlan({ match: view.matchId, seat: view.viewer, revision: view.revision, card, zone: destination });
    submit({ type: "SUMMON_CHARACTER", cardId: card });
  }
  function send(command: GameCommandV2Message) {
    if (busy) return;
    if (payment && command.type === "ANSWER_DECISION" && canSendDecision(view, command, busy)) {
      confirmed.current = plan.card;
    } else {
      confirmed.current = undefined;
      setPlan(undefined);
    }
    submit(command);
  }
  useLayoutEffect(() => {
    if (!plan || (belongs && view.revision === plan.revision) || payment) return;
    if (belongs && decision?.kind === "SUMMON_DESTINATION" && view.revision === plan.revision + 2 &&
        decision.continuation.cardId === plan.card && confirmed.current === plan.card) {
      if (busy) return;
      const command = destinationIntent(view, new Set(), plan.zone);
      if (command?.type === "ANSWER_DECISION" && canSendDecision(view, command, false)) {
        confirmed.current = undefined;
        submit(command);
      }
    }
    confirmed.current = undefined;
    setPlan(undefined);
  }, [plan, belongs, payment, decision, busy, view, submit]);
  return { reserve, zone, send };
}

// Network play always waits for deliberate input. Auto-passing only practice
// windows avoids leaking hand information through the timing of a response.
export function usePracticePriority(view: BattleViewV2, enabled: boolean, submit: Submit) {
  const [preference] = useState(() => loadSettings().autoPassEmpty);
  const last = useRef<string>();
  const latest = useRef(submit);
  useLayoutEffect(() => { latest.current = submit; });
  const key = enabled && preference && canAutoPass(view)
    ? JSON.stringify([view.matchId, view.viewer, view.revision, view.stateHash]) : undefined;
  useEffect(() => {
    if (!key || last.current === key) return;
    const timer = window.setTimeout(() => {
      last.current = key;
      latest.current({ type: "PASS_PRIORITY" });
    }, 580);
    return () => window.clearTimeout(timer);
  }, [key]);
}
