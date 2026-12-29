import { valueKey } from "./continuousValues";
import type { GameStateV2 } from "../model";

// 301.54: the opportunity counts, current battle roles and effects received
// belong to the field state. Sources, once-per-turn use keys, interception
// usage and the history of which cards declared/were attacked are facts.
function transferState(state: GameStateV2, resolve: (id: string) => string | null, departed: (id: string) => boolean): GameStateV2 {
  const ids = (input: string[]) => input.length ? input.flatMap(id => resolve(id) ?? []) : input;
  function targets<T extends { sourceCardId: string; targetCardId: string; duration: string }>(applied: T[]) {
    if (!applied.length) return applied;
    return applied.flatMap(item => {
      // The effects of an absent source end immediately, even during the
      // pause between payment and selection of the call destination.
      if (item.duration === "while_source_present" && departed(item.sourceCardId)) return [];
      const targetCardId = resolve(item.targetCardId);
      if (!targetCardId) return [];
      return targetCardId === item.targetCardId ? item : { ...item, targetCardId };
    });
  }
  if (state.valueOrders) {
    const { valueOrders, ...rest } = state;
    const kept: typeof valueOrders = {};
    const present = (key: string) => !departed(key.split("/", 1)[0]);
    for (const entry of Object.values(valueOrders)) {
      const next = resolve(entry.target);
      const order = entry.order.filter(present);
      if (next && order.length) kept[valueKey(next, entry.type)] = { ...entry, target: next, order, paused: entry.paused.filter(present) };
    }
    state = Object.keys(kept).length ? { ...rest, valueOrders: kept } : rest;
  }
  const usage = state.usage;
  let { battle, flow } = state;
  if (battle) {
    const attackerId = battle.attackerId && resolve(battle.attackerId);
    const target = battle.target;
    const defender = target?.kind === "character" && resolve(target.cardId);
    const lostAttacker = battle.attackerId && !attackerId ? battle.attackerId : undefined;
    battle = {
      ...battle,
      attackerId,
      attackedCardIds: ids(battle.attackedCardIds),
      target: lostAttacker ? null : target?.kind !== "character" ? target
        : defender ? { kind: "character", cardId: defender } : null,
      // Keep only the event reference until pending effects settle. A new card
      // returning with the same instance ID cannot resume this battle.
      ...(lostAttacker && flow.kind === "BATTLE_RESPONSE" ? { departedAttackerId: lostAttacker } : {}),
    };
    if (battle.pendingComboCardId) {
      const holder = resolve(battle.pendingComboCardId);
      if (holder) battle.pendingComboCardId = holder;
      else delete battle.pendingComboCardId;
    }
    if (flow.kind === "BATTLE_ATTACK" || flow.kind === "BATTLE_TARGET") {
      flow = attackerId ? { ...flow, attackerId } : { kind: "BATTLE_NEXT", actor: flow.actor };
      if (!attackerId) battle.cursor++;
    }
  }
  return {
    ...state, battle, flow,
    modifiers: targets(state.modifiers),
    keywordGrants: targets(state.keywordGrants),
    effectCopies: targets(state.effectCopies),
    usage: {
      ...usage,
      ...(usage.suppressedCardIds ? { suppressedCardIds: ids(usage.suppressedCardIds) } : {}),
      ...(usage.extraAttacks && { extraAttacks: ids(usage.extraAttacks) }),
      ...(usage.sandboxSpent && { sandboxSpent: ids(usage.sandboxSpent) }),
      ...(usage.lostIntercept && { lostIntercept: ids(usage.lostIntercept) }),
      ...(usage.lossBonuses && { lossBonuses: usage.lossBonuses.flatMap(b => {
        const id = resolve(b.targetCardId);
        return id ? [{ ...b, targetCardId: id }] : [];
      }) }),
      ...(usage.activationCredits && { activationCredits: usage.activationCredits.filter(key =>
        !Object.keys(state.cards).some(id => departed(id) && key.startsWith(id + ":"))) }),
      movedCardIds: ids(usage.movedCardIds),
      enteredThisTurn: ids(usage.enteredThisTurn),
      movementBlockedCardIds: ids(usage.movementBlockedCardIds),
      characterOnlyAdditionalAttackCardIds: ids(usage.characterOnlyAdditionalAttackCardIds),
      attackBlockedCardIds: ids(usage.attackBlockedCardIds),
      summonPaymentBlockedCardIds: ids(usage.summonPaymentBlockedCardIds),
    },
  };
}

// 301.14 / 301.45. Callers move the cards and resolve followers in their
// respective owners' zones. A mere move or attachment is not a departure.
export function resetFieldStateV2(state: GameStateV2, removed: ReadonlySet<string>): GameStateV2 {
  return removed.size ? transferState(state, id => removed.has(id) ? null : id, id => removed.has(id)) : state;
}

// 301.18.b-c. Replace both ends of each attachment edge simultaneously,
// including a host and its own attachment. Never clone card identities.
export function swapFieldStateV2(state: GameStateV2, a: string, b: string, entering?: string): GameStateV2 {
  const swap = (id: string) => id === a ? b : id === b ? a : id;
  const leaving = entering && swap(entering);
  const next = transferState(state, id => id === entering ? null : swap(id), id => id === leaving);
  const attachments: GameStateV2["attachments"] = {};
  for (const [host, cards] of Object.entries(state.attachments)) attachments[swap(host)] = cards.map(swap);
  if (entering && !Object.values(attachments).some(ids => ids.includes(entering))
      && !next.usage.enteredThisTurn.includes(entering)) {
    next.usage.enteredThisTurn = [...next.usage.enteredThisTurn, entering];
  }
  return { ...next, attachments };
}
