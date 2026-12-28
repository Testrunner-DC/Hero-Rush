import type { BattleBaseLocationV2, BattleViewV2 } from "@hero-rush/game-core";
import type { GameCommandV2Message } from "@hero-rush/protocol";

type Placement = Extract<GameCommandV2Message, { type: "SUMMON_CHARACTER" | "DEPLOY_BASE" | "MOVE_BATTLE_BASE" }>;
export type BaseChoice = { call: Placement; deploy: Placement };

// A base may allow deployment without allowing a call. Never infer the
// second operation from a different destination on the same card.
export function cardPlacement(view: BattleViewV2, cardId: string | null, placing: string | null) {
  const actions = cardId && !view.pendingDecision ? view.legalActions : [];
  const summon = actions.find(a => a.type === "SUMMON_CHARACTER" && a.cardId === cardId);
  const move = actions.find(a => a.type === "MOVE_BATTLE_BASE" && a.cardId === cardId);
  const deploy = actions.find(a => a.type === "DEPLOY_BASE" && a.cardId === cardId);
  const effect = actions.find(a => a.type === "ACTIVATE_EFFECT" && a.sourceCardId === cardId);
  const calls = summon?.type === "SUMMON_CHARACTER" && !summon.requiresPayment && cardId === placing
    ? summon.destinations : [];
  const moves = move?.type === "MOVE_BATTLE_BASE" ? move.destinations : [];
  const destinations = new Set<BattleBaseLocationV2>([...calls, ...moves]);
  if (deploy) destinations.add("base");

  function resolve(destination: BattleBaseLocationV2): Placement | BaseChoice | null {
    if (!cardId || !destinations.has(destination)) return null;
    const call: Placement | null = calls.includes(destination) ? { type: "SUMMON_CHARACTER", cardId, destination } : null;
    if (destination === "base" && deploy) {
      const covered: Placement = { type: "DEPLOY_BASE", cardId };
      return call ? { call, deploy: covered } : covered;
    }
    if (call) return call;
    return move?.type === "MOVE_BATTLE_BASE" && moves.includes(destination)
      ? { type: "MOVE_BATTLE_BASE", cardId, from: move.from, destination } : null;
  }
  return {
    summon: summon?.type === "SUMMON_CHARACTER" ? summon : undefined,
    effect: effect?.type === "ACTIVATE_EFFECT" ? effect : undefined,
    deploy, destinations, resolve,
  };
}
