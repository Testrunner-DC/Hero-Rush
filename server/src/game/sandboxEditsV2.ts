import {
  actionSummonLimitV2, advanceAutomaticFlowV2, applyVictoryConditionsV2, attackOpportunityLimitV2,
  attackTargetsV2, expireTurnEffectsV2, instantiateDeckV2, resetTurnUsageV2, settleCommandV2, shuffleDeterministic, successV2,
  type Card, type FieldZoneV2, type GameStateV2, type PlayerIndex,
} from "@hero-rush/game-core";
import type { GmEdit } from "@hero-rush/protocol";
import { placeCards, requireCard } from "./sandboxPlacementV2.js";

function timeline(state: GameStateV2, actor: PlayerIndex, count: number) {
  const p = state.players[actor];
  const rush = [...p.timeline, ...p.rushDeck];
  p.timeline = rush.slice(0, count);
  p.rushDeck = rush.slice(count);
  return applyVictoryConditionsV2(state, []);
}

function jump(state: GameStateV2, edit: Extract<GmEdit, { op: "jump" }>) {
  const { actor, turn, phase } = edit;
  if (state.turnNumber !== turn || actor !== state.activePlayer || phase === "TURN_START") {
    state = expireTurnEffectsV2(state).state;
    if (state.status === "finished") throw new Error("请先检查胜负条件");
    state = resetTurnUsageV2(state, actor);
  }
  const next: GameStateV2 = { ...state, activePlayer: actor, turnNumber: turn, battle: null,
    turnResponse: null, flow: { kind: phase, actor }, revision: state.revision + 1 };
  const result = settleCommandV2(next, successV2(next, []), "GM");
  if (!result.ok) throw new Error(result.message);
  return result;
}

function chooseAttacker(state: GameStateV2, actor: PlayerIndex, card: string) {
  if (state.activePlayer !== actor) throw new Error("请先切换行动方");
  const field = state.players[actor].field;
  const zone = (Object.keys(field) as FieldZoneV2[]).find(z => field[z].includes(card));
  if (!zone) throw new Error("请选择战区角色");
  if (!state.battle) {
    const start = advanceAutomaticFlowV2({ ...state, turnResponse: null, flow: { kind: "BATTLE_START", actor } });
    if (!start.ok) throw new Error(start.message);
    state = start.state;
  }
  const battle = state.battle!;
  if (!attackTargetsV2(state, actor, card).length) throw new Error("该角色没有合法攻击目标");
  battle.cursor = battle.order.indexOf(zone);
  battle.attackerId = card;
  battle.attackedCardIds = battle.attackedCardIds.filter(id => id !== card);
  battle.flankOrderChosen = true;
  state.flow = { kind: "BATTLE_ATTACK", actor, zone, attackerId: card };
  return { state, events: [] };
}

// The room owns a private candidate. Any failed edit discards the whole candidate.
export function editSandbox(state: GameStateV2, edit: GmEdit, definitions: Map<string, Card>) {
  if (state.status !== "playing" || state.decision) throw new Error("请先完成开局或当前选择");
  const { actor } = edit;
  if (edit.op === "jump") return jump(state, edit);
  if ("card" in edit && edit.card) requireCard(state, actor, edit.card);
  if (edit.op === "attack" && state.flow.kind !== "BATTLE_RESPONSE") return chooseAttacker(state, actor, edit.card);
  if (!["ACTION", "BATTLE_ADJUST", "TURN_RESPONSE"].includes(state.flow.kind))
    throw new Error("请先完成攻击，或跳转到行动阶段再编辑");
  const p = state.players[actor];
  const u = state.usage;
  if (edit.op === "rush") {
    const def = definitions.get(edit.definition);
    if (def?.card_type !== 2 || p.rushDeck.length < edit.count) throw new Error("冲击卡组余量不足或卡牌类型不符");
    const cards: GameStateV2["cards"] = {};
    const [template] = instantiateDeckV2([def.id], actor, "rush", cards, definitions);
    const ids = edit.zone === "bottom" ? p.rushDeck.slice(-edit.count) : p.rushDeck.slice(0, edit.count);
    for (const instanceId of ids) state.cards[instanceId] = { ...cards[template], instanceId };
    if (edit.zone === "timeline") return timeline(state, actor, p.timeline.length + edit.count);
    return { state, events: [] };
  }
  if (edit.op === "timeline") return timeline(state, actor, edit.count);
  if (edit.op === "clear" && edit.zone === "timeline") return timeline(state, actor, 0);
  if (edit.op === "place" || edit.op === "clear" || edit.op === "remove") return placeCards(state, edit, definitions);
  if (edit.op === "shuffle") {
    const shuffled = shuffleDeterministic(p.deck, state.randomState);
    p.deck = shuffled.items;
    state.randomState = shuffled.state;
  } else if (edit.op === "actions") {
    const limit = actionSummonLimitV2(state, actor);
    if (actor !== state.activePlayer || edit.summons > limit) throw new Error("请检查行动方及本回合号召上限");
    u.summonsThisTurn[actor] = limit - edit.summons;
    u.baseDeployedThisTurn = !edit.deployments;
  } else if (edit.op === "reset") {
    const keep = (key: string) => !!edit.card && !key.startsWith(edit.card + ":");
    u.effectUseKeysThisTurn = u.effectUseKeysThisTurn.filter(keep);
    u.interceptUsedCardIds = u.interceptUsedCardIds.filter(id => !!edit.card && id !== edit.card);
    u.activationCredits = u.activationCredits?.filter(keep);
  } else {
    const id = edit.card;
    const without = (ids: string[] = []) => ids.filter(x => x !== id);
    const field = Object.values(p.field).flat().includes(id);
    if (edit.op === "values") {
      for (const type of ["level", "range", "power"] as const) state.cards[id][type] = edit[type];
    } else if (edit.op === "keyword") {
      const key = "gm:" + id + ":" + edit.keyword;
      state.keywordGrants = state.keywordGrants.filter(g => g.id !== key);
      if (edit.grant) state.keywordGrants.push({ id: key, keyword: edit.keyword, sourceCardId: id, targetCardId: id, duration: "turn" });
    } else if (edit.op === "movement") {
      if (!field && !p.baseCards.includes(id)) throw new Error("请选正面角色");
      u.movedCardIds = without(u.movedCardIds);
      u.enteredThisTurn = without(u.enteredThisTurn);
      u.movementBlockedCardIds = without(u.movementBlockedCardIds);
      if (edit.blocked) u.movementBlockedCardIds.push(id);
    } else if (edit.op === "attacks") {
      if (!field || actor !== state.activePlayer) throw new Error("请选行动方战区角色");
      u.extraAttacks = without(u.extraAttacks);
      u.attackBlockedCardIds = without(u.attackBlockedCardIds);
      const base = attackOpportunityLimitV2(state, id);
      u.extraAttacks.push(...Array(Math.max(0, edit.remaining - base)).fill(id));
      const spent = Array(Math.max(0, base - edit.remaining)).fill(id);
      u.sandboxSpent = [...without(u.sandboxSpent), ...spent];
      if (state.battle) state.battle.attackedCardIds = [...without(state.battle.attackedCardIds), ...spent];
      u.attackedCardIdsByPlayer[actor] = without(u.attackedCardIdsByPlayer[actor]);
      if (u.passedAttackCardIdsByPlayer) u.passedAttackCardIdsByPlayer[actor] = without(u.passedAttackCardIdsByPlayer[actor]);
      if (!edit.remaining) u.attackedCardIdsByPlayer[actor].push(id);
    }
  }
  return { state, events: [] };
}
