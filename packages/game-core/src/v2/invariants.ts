import type { CardInstanceIdV2, GameStateV2, PlayerIndex } from "./model";
import { hasKeywordV2, samePrintedNameV2 } from "./effects/keywords";
import { cardControllerV2, controlledFaceUpCardsV2 } from "./control";

function allZoneCards(state: GameStateV2): CardInstanceIdV2[] {
  return state.players.flatMap((player, seat) => [
    ...player.deck,
    ...player.rushDeck,
    ...player.hand,
    ...player.baseCards,
    ...player.baseCovered,
    ...Object.values(player.field).flat(),
    ...player.timeline,
    ...player.retreat,
    ...player.void,
    ...Object.values(state.attachments).flat().filter((id) => state.cards[id]?.owner === seat),
  ]);
}

export function validateStateInvariantsV2(state: GameStateV2): string[] {
  const errors: string[] = [];
  const zoneCards = allZoneCards(state);
  const seen = new Set<CardInstanceIdV2>();

  for (const id of zoneCards) {
    if (!state.cards[id]) errors.push(`区域中存在未知实体卡：${id}`);
    if (seen.has(id)) errors.push(`实体卡同时存在于多个区域：${id}`);
    seen.add(id);
  }

  for (const id of Object.keys(state.cards)) {
    if (!seen.has(id)) errors.push(`实体卡未处于任何区域：${id}`);
  }

  for (const actor of [0, 1] as const) {
    const owned = Object.values(state.cards).filter((card) => card.owner === actor);
    const main = owned.filter((card) => card.deckKind === "main");
    const rush = owned.filter((card) => card.deckKind === "rush");
    const expected = state.sandboxMainCounts?.[actor] ?? 50;
    if (expected < 0 || expected > 100 || main.length !== expected) errors.push(`玩家 ${actor} 主卡实体数不是 ${expected}：${main.length}`);
    if (rush.length !== 9) errors.push(`玩家 ${actor} 冲击卡实体数不是 9：${rush.length}`);
  }

  if (state.status === "setup" && state.flow.kind === "SETUP_ORDER") {
    if (state.decision || state.flow.actor !== state.activePlayer
      || state.players.some(player => player.hand.length || player.deck.length !== 50)) errors.push("先后手确定前不能发牌或进入调度");
  } else if (state.status === "setup") {
    if (state.flow.kind !== "SETUP_MULLIGAN") errors.push("准备状态必须处于 SETUP_MULLIGAN");
    if (!state.decision || state.decision.kind !== "MULLIGAN") errors.push("准备状态必须存在调度决策");
    if (state.decision && state.flow.kind === "SETUP_MULLIGAN") {
      if (state.decision.actor !== state.flow.actor) errors.push("调度决策者与流程决策者不一致");
      const hand = new Set(state.players[state.decision.actor].hand);
      if (state.decision.choices.some((id) => !hand.has(id))) errors.push("调度候选包含非当前手牌");
    }
  }

  if (state.status === "playing") {
    if (state.flow.actor !== state.activePlayer) errors.push("流程行动者必须等于当前回合玩家");
    if (state.decision?.kind === "MULLIGAN") errors.push("进入游戏后不应残留调度决策");
    if (
      (state.decision?.kind === "SUMMON_PAYMENT" || state.decision?.kind === "SUMMON_DESTINATION")
      && !["ACTION", "BATTLE_RESPONSE", "TURN_RESPONSE"].includes(state.flow.kind)
    ) {
      errors.push("号召支付选择只能存在于号召或应对流程");
    }
    if (state.decision?.kind === "DISCARD_TO_LIMIT" && state.flow.kind !== "END_DISCARD") {
      errors.push("手牌上限选择只能存在于 END_DISCARD");
    }
    if (state.decision?.kind === "SUMMON_PAYMENT") {
      const player = state.players[state.decision.actor];
      const candidates = new Set([
        ...player.baseCards,
        ...player.baseCovered,
        ...Object.values(player.field).flat(),
      ]);
      if (new Set(state.decision.choices).size !== state.decision.choices.length) {
        errors.push("号召支付候选不能重复");
      }
      if (state.decision.choices.some((id) => !candidates.has(id))) {
        errors.push("号召支付候选必须仍在决策者场上");
      }
      if (!player.hand.includes(state.decision.continuation.cardId)) {
        errors.push("待支付号召卡必须仍在决策者手牌");
      }
      if (state.decision.requiredLevel < 4) errors.push("Lv3 或以下不应产生号召支付决策");
    }
    if (state.decision?.kind === "SUMMON_DESTINATION") {
      const player = state.players[state.decision.actor];
      if (!player.hand.includes(state.decision.continuation.cardId)) errors.push("待放置的高阶号召卡必须仍在手牌");
      if (state.decision.choices.length === 0 || state.decision.choices.some((choice) => !choice.startsWith("zone:"))) errors.push("高阶号召必须提供合法位置选择");
      if (state.decision.continuation.paymentCardIds.some((id) => !state.players[state.cards[id]?.owner]?.retreat.includes(id))) errors.push("高阶号召支付素材必须已经撤退");
    }
    if (state.decision?.kind === "DISCARD_TO_LIMIT") {
      if (state.decision.actor !== state.activePlayer) errors.push("弃至上限必须由当前回合玩家处理");
      const hand = new Set(state.players[state.decision.actor].hand);
      if (state.decision.choices.some((id) => !hand.has(id))) errors.push("弃牌候选必须仍在决策者手牌");
      if (state.decision.min !== state.decision.max) errors.push("弃至上限必须选择固定数量");
    }
    if (state.decision?.kind === "ORDER_CONTINUOUS") {
      const { actor, choices, min, max, continuation, id } = state.decision;
      const group = state.valueOrdering?.groups[0];
      const resume = state.valueOrdering?.resume;
      if (resume && (!state.cards[resume.effect.sourceCardId] || typeof resume.previousSucceeded !== "boolean"
        || state.effects.resolvedEffectIds.includes(resume.effect.id)
        || resume.trigger?.pending.some(item => !state.cards[item.sourceCardId] || item.id === resume.effect.id)
        || resume.trigger?.hands.flat().some(id => !state.cards[id]))) {
        errors.push("常驻排序的效果续段无效");
      }
      if (group?.decision.id !== id || group?.sources.length !== choices.length
        || group.decision.continuation.valueType !== continuation.valueType
        || group.decision.continuation.targetCardId !== continuation.targetCardId
        || !["range", "level", "power"].includes(continuation.valueType)
        || ![...state.players[actor].baseCards, ...Object.values(state.players[actor].field).flat()].includes(continuation.targetCardId)
        || min < 2 || min !== choices.length || max !== min || new Set(choices).size !== min
        || continuation.currentEffects.length !== min
        || continuation.currentEffects.some((item, i) => item.id !== choices[i] || !state.cards[item.sourceCardId])) {
        errors.push("常驻效果排序的目标、来源或顺序无效");
      }
    } else if (state.valueOrdering) errors.push("常驻效果排序缺少对应决策");
    if (state.decision?.kind === "ORDER_TRIGGERS") {
      const { currentEffects: current, orderedBefore, remainingEffects, afterOrder = [] } = state.decision.continuation;
      const pending = [...orderedBefore, ...current, ...remainingEffects, ...afterOrder];
      if (new Set(pending.map(effect => effect.id)).size !== pending.length) errors.push("待处理的触发效果实例不能重复");
      if (pending.some(effect => !state.cards[effect.sourceCardId])) errors.push("待处理的触发效果来源不存在");
      if (new Set(state.decision.choices).size !== state.decision.choices.length) errors.push("同时触发排序候选不能重复");
      if (current.some((effect) => effect.controller !== state.decision?.actor)) errors.push("同时触发排序只能包含决策者控制的效果");
      if (current.map((effect) => effect.id).join("|") !== state.decision.choices.join("|")) errors.push("同时触发排序候选与效果实例不一致");
      if (state.decision.min !== state.decision.choices.length || state.decision.max !== state.decision.choices.length) errors.push("同时触发排序必须覆盖全部候选");
    }
    if (state.decision?.kind === "OPTIONAL_EFFECT") {
      if (state.decision.continuation.effect.controller !== state.decision.actor) errors.push("可选效果必须由控制者决定");
      if (state.decision.choices.join("|") !== "resolve|skip") errors.push("可选效果决策选项非法");
    }
    if (state.decision?.kind === "EFFECT_TARGETS") {
      if (new Set(state.decision.choices).size !== state.decision.choices.length) errors.push("效果目标候选不能重复");
      if ((state.decision.choiceKind ?? "card") === "card" && state.decision.choices.some((id) => !state.cards[id])) errors.push("卡牌效果目标候选必须是已知实体卡");
      if (state.decision.choiceKind === "field_location" && state.decision.choices.some((id) => !/^zone:(vanguard|flankLeft|flankRight|rear|base)$/.test(id))) errors.push("效果位置候选必须是合法场上区域");
      if (state.decision.choiceKind === "deck_reorder") {
        const cards = state.decision.choices.filter((id) => Boolean(state.cards[id]));
        const splits = state.decision.choices.filter((id) => /^split:\d+$/.test(id));
        if (cards.length === 0 || splits.length !== cards.length + 1 || splits.some((id, index) => id !== `split:${index}`)) errors.push("卡组重排必须提供完整卡牌和分界选项");
      }
      const continuation = state.decision.continuation;
      if (continuation.kind === "RESUME_TRIGGER_EFFECT_TARGETS") {
        const { sourceCardId, controller, targetingActor } = continuation.effect;
        if (!state.cards[sourceCardId] || cardControllerV2(state, sourceCardId) !== controller) errors.push("触发效果来源必须由效果控制者控制");
        if (state.decision.actor !== (targetingActor ?? controller)) errors.push("触发效果目标决策者与指定玩家不一致");
      } else if (!state.cards[continuation.sourceCardId] || cardControllerV2(state, continuation.sourceCardId) !== state.decision.actor) {
        errors.push("效果目标决策来源必须由决策者控制");
      }
    }

    const battleFlows = new Set(["BATTLE_ADJUST", "BATTLE_NEXT", "BATTLE_FLANK_CHOICE", "BATTLE_ATTACK", "BATTLE_TARGET", "BATTLE_RESPONSE"]);
    if (battleFlows.has(state.flow.kind) !== Boolean(state.battle)) errors.push("战斗流程与 BattleContext 不一致");
    if ((state.flow.kind === "TURN_RESPONSE") !== Boolean(state.turnResponse)) errors.push("回合应对流程与上下文不一致");
  }

  for (const [seat, player] of state.players.entries()) {
    if (player.baseCards.length + player.baseCovered.length > 6) errors.push("基地区超过 6 张");
    for (const [zone, cards] of Object.entries(player.field)) {
      if (cards.length > 1) errors.push(`${zone} 超过 1 张角色`);
    }
    const onField = controlledFaceUpCardsV2(state, seat as PlayerIndex);
    if (onField.some(a => hasKeywordV2(state, a, "unique") && onField.some(b => a !== b && samePrintedNameV2(state, a, b)))) {
      errors.push(`玩家 ${seat} 场上存在重复【唯一】同名卡`);
    }
  }
  for (const [seat, attackedIds] of (state.usage.attackedCardIdsByPlayer ?? [[], []]).entries()) {
    if (new Set(attackedIds).size !== attackedIds.length) errors.push(`玩家 ${seat} 的已攻击角色记录重复`);
    // This records the seat at declaration. A borrowed attacker may since have left play.
    if (attackedIds.some((id) => state.cards[id]?.deckKind !== "main")) errors.push(`玩家 ${seat} 的已攻击角色记录包含无效卡牌`);
  }
  if ((state.usage.attackedTargetCardIdsThisTurn ?? []).some((id) => !state.cards[id])) errors.push("本回合被攻击目标记录包含无效卡牌");
  if ((state.usage.characterOnlyAdditionalAttackCardIds ?? []).some((id) => !state.cards[id])) errors.push("限制为角色目标的额外攻击记录包含无效卡牌");
  if (state.usage.suppressedCardIds?.some(id => !state.cards[id])) errors.push("效果失效记录包含无效卡牌");
  if ((state.usage.attackBlockedCardIds ?? []).some((id) => !state.cards[id])) errors.push("禁止攻击记录包含无效卡牌");
  if ((state.usage.summonPaymentBlockedCardIds ?? []).some((id) => !state.cards[id])) errors.push("禁止作为号召素材的记录包含无效卡牌");
  if (!Array.isArray(state.usage.minimumSummonPaymentLevelBlockedThisTurn) || state.usage.minimumSummonPaymentLevelBlockedThisTurn.length !== 2 || state.usage.minimumSummonPaymentLevelBlockedThisTurn.some((value) => value !== null && (!Number.isInteger(value) || value < 1))) errors.push("高等级号召素材限制记录非法");

  if (state.firstPlayer !== 0 && state.firstPlayer !== 1) errors.push("先攻玩家索引非法");
  if (state.status === "finished" && state.winner === null) errors.push("已结束对局必须有胜者");
  for (const card of Object.values(state.cards)) {
    if (card.level < 0 || card.range < 0 || card.power < 0) errors.push(`卡牌数值不能为负：${card.instanceId}`);
  }
  if (new Set(state.modifiers.map((modifier) => modifier.id)).size !== state.modifiers.length) {
    errors.push("修改器 ID 不能重复");
  }
  if (new Set((state.effectCopies ?? []).map((copy) => copy.id)).size !== (state.effectCopies ?? []).length) errors.push("效果复制记录 ID 不能重复");
  if ((state.effectCopies ?? []).some((copy) => !state.cards[copy.sourceCardId] || !state.cards[copy.targetCardId] || !state.cards[copy.copiedFromCardId])) errors.push("效果复制记录包含无效卡牌");
  for (const modifier of state.modifiers) {
    if (!state.cards[modifier.sourceCardId] || !state.cards[modifier.targetCardId]) errors.push(`修改器引用未知卡牌：${modifier.id}`);
  }
  const keywordGrants = state.keywordGrants ?? [];
  if (new Set(keywordGrants.map((grant) => grant.id)).size !== keywordGrants.length) errors.push("关键词授予 ID 不能重复");
  for (const grant of keywordGrants) {
    if (!state.cards[grant.sourceCardId] || !state.cards[grant.targetCardId]) errors.push(`关键词授予引用未知卡牌：${grant.id}`);
  }
  for (const cardId of state.usage.interceptUsedCardIds ?? []) {
    if (!state.cards[cardId]) errors.push(`拦截使用记录引用未知卡牌：${cardId}`);
  }
  if (new Set(state.effects.queue.map((effect) => effect.id)).size !== state.effects.queue.length) {
    errors.push("效果队列 ID 不能重复");
  }
  if (state.effects.queue.some((effect) => !state.cards[effect.sourceCardId])) errors.push("效果队列引用未知来源卡牌");
  if (state.effects.resolving && state.effects.queue.length === 0) errors.push("空效果队列不应保持 resolving");
  const attachedIds = Object.values(state.attachments).flat();
  if (new Set(attachedIds).size !== attachedIds.length) errors.push("同一张结附卡不能拥有多个宿主");
  for (const [hostId, cardIds] of Object.entries(state.attachments)) {
    if (!state.cards[hostId]) errors.push(`结附宿主不存在：${hostId}`);
    if (cardIds.includes(hostId)) errors.push(`卡牌不能结附于自身：${hostId}`);
    if (cardIds.some((id) => !state.cards[id])) errors.push(`结附关系包含未知卡牌：${hostId}`);
  }
  const visits = new Set<string>();
  const visiting = new Set<string>();
  const hasAttachmentCycle = (hostId: string): boolean => {
    if (visiting.has(hostId)) return true;
    if (visits.has(hostId)) return false;
    visiting.add(hostId);
    const cyclic = (state.attachments[hostId] ?? []).some(hasAttachmentCycle);
    visiting.delete(hostId);
    visits.add(hostId);
    return cyclic;
  };
  if (Object.keys(state.attachments).some(hasAttachmentCycle)) errors.push("结附关系不能形成循环");
  return errors;
}

export function assertStateInvariantsV2(state: GameStateV2): void {
  const errors = validateStateInvariantsV2(state);
  if (errors.length > 0) throw new Error(`V2 状态约束失败：${errors.join("；")}`);
}

export function otherPlayerV2(player: PlayerIndex): PlayerIndex {
  return player === 0 ? 1 : 0;
}
