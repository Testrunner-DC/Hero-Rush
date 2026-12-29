import { promoAttackTargetRestrictionV2 } from "../../cards/promoContinuous";
import { effectiveValueV2 } from "../effectiveValues";
import { effectiveKeywordsV2, samePrintedNameV2 } from "../keywords";
import { isCardProtectedFromCharacterEffectV2 } from "../suppression";
import { legalAttackTargetsV2 } from "../../battleTargetRules";
import { cardControllerV2, controlledFaceUpCardsV2, isAttachmentV2 } from "../../control";
import type { AtomicOperationV2, CardInstanceIdV2, GameStateV2, PlayerStateV2 } from "../../model";

import { attachmentIssueV2 } from "../attachmentRules";

export function validateAtomicOperationV2(state: GameStateV2, operation: AtomicOperationV2): string[] {
  const issues: string[] = [];
  if (operation.kind === "GRANT_ACTIVATION" || operation.kind === "GRANT_EXTRA_ATTACK" || operation.kind === "AMPLIFY_POWER_LOSS" || operation.kind === "LOSE_KEYWORD") {
    if (!state.cards[operation.cardId]) issues.push("效果目标不存在");
    if (operation.kind === "AMPLIFY_POWER_LOSS" && (!Number.isInteger(operation.amount) || operation.amount <= 0)) issues.push("减幅必须为正整数");
  } else if (operation.kind === "BANISH_RANDOM_COVERED") {
    if (!state.cards[operation.sourceCardId] || !state.players[operation.actor]?.baseCovered.length) issues.push("随机裁剪需要来源和基地盖卡");
  } else if (operation.kind === "DRAW") {
    if (!Number.isInteger(operation.count) || operation.count <= 0) issues.push("抽牌数量必须是正整数");
  } else if (operation.kind === "DISCARD" || operation.kind === "BANISH") {
    if (operation.cardIds.length === 0) issues.push(`${operation.kind === "DISCARD" ? "舍弃" : "裁剪"}原子至少需要一张卡`);
    if (operation.cardIds.some((id) => !state.cards[id])) issues.push("卡牌移动目标包含不存在的实体");
  } else if (operation.kind === "DISCARD_DECK_TOP" || operation.kind === "BANISH_DECK_TOP" || operation.kind === "REVEAL_RANDOM_HAND") {
    if (!Number.isInteger(operation.count) || operation.count <= 0) issues.push("牌库顶舍弃数量必须是正整数");
  } else if (operation.kind === "RETREAT_RANDOM_BASE_COVERED") {
    if (operation.count !== undefined && (!Number.isInteger(operation.count) || operation.count < 1)) issues.push("随机撤退数量必须是正整数");
    if (state.players[operation.actor].baseCovered.length === 0) issues.push("随机撤退需要至少 1 张基地盖卡");
  } else if (operation.kind === "COVER_RANDOM_HAND") {
    if (state.players[operation.actor].hand.length === 0) issues.push("随机盖放需要至少 1 张手牌");
    if (state.players[operation.actor].baseCards.length + state.players[operation.actor].baseCovered.length >= 6) issues.push("随机盖放玩家的基地已满");
  } else if (operation.kind === "RETREAT") {
    if (operation.cardIds.length === 0) issues.push("撤退原子至少需要一张卡");
    if (operation.cardIds.some((id) => !state.cards[id])) issues.push("撤退目标包含不存在的卡牌实例");
    if (operation.fromZone === "void" && operation.cardIds.some(id => {
      const owner = state.cards[id]?.owner;
      return owner === undefined || !state.players[owner].void.includes(id);
    })) issues.push("指定卡牌已不在虚空区");
  } else if (operation.kind === "MOVE_FIELD" || operation.kind === "MOVE_BATTLE_BASE" || operation.kind === "MOVE_TO_BASE" || operation.kind === "PLACE_FIELD" || operation.kind === "COVER" || operation.kind === "FLIP_BASE_FACE_UP" || operation.kind === "MOVE_TO_DECK_BOTTOM" || operation.kind === "MOVE_TO_DECK_TOP") {
    if (!state.cards[operation.cardId]) issues.push("移动目标不存在");
    if (operation.kind === "PLACE_FIELD" || (operation.kind === "MOVE_TO_BASE" && operation.face === "up")) {
      if (state.players.some(p => p.baseCovered.includes(operation.cardId))) issues.push("盖卡必须先由效果翻开");
      if (isAttachmentV2(state, operation.cardId)) issues.push("结附卡必须先解除结附");
    }
    if (operation.kind === "PLACE_FIELD" && operation.controller !== undefined && operation.controller !== 0 && operation.controller !== 1) issues.push("放置控制者非法");
    if (operation.kind === "MOVE_TO_BASE" && operation.controller !== undefined && operation.controller !== 0 && operation.controller !== 1) issues.push("基地放置控制者非法");
  } else if (operation.kind === "RETURN_TO_HAND" || operation.kind === "MOVE_TO_HAND") {
    if (operation.cardIds.length === 0) issues.push("回手原子至少需要一张卡");
    if (operation.cardIds.some((id) => !state.cards[id])) issues.push("回手目标包含不存在的卡牌");
  } else if (operation.kind === "SWAP_POSITIONS") {
    if (operation.cardIds[0] === operation.cardIds[1]) issues.push("互相替换需要两张不同卡牌");
    if (operation.cardIds.some((id) => !state.cards[id])) issues.push("互相替换目标包含不存在的卡牌");
    if (operation.requireAttachment && !state.attachments[operation.cardIds[1]]?.includes(operation.cardIds[0])) {
      issues.push("结附关系已解除，不能替换宿主");
    }
  } else if (operation.kind === "REVEAL") {
    if (operation.cardIds.length === 0) issues.push("展示原子至少需要一张卡");
    if (operation.cardIds.some((id) => !state.cards[id])) issues.push("展示目标包含不存在的卡牌");
  } else if (operation.kind === "ADD_MODIFIER") {
    if (!state.cards[operation.modifier.sourceCardId]) issues.push("数值修正来源不存在");
    if (!state.cards[operation.modifier.targetCardId]) issues.push("数值修正目标不存在");
    if (!Number.isFinite(operation.modifier.value)) issues.push("数值修正必须是有限数值");
  } else if (operation.kind === "REMOVE_MODIFIER") {
    if (!operation.modifierId.trim()) issues.push("数值修正标识不能为空");
  } else if (operation.kind === "GRANT_KEYWORD") {
    if (!state.cards[operation.grant.sourceCardId]) issues.push("关键词来源不存在");
    if (!state.cards[operation.grant.targetCardId]) issues.push("关键词目标不存在");
    if (!operation.grant.id.trim()) issues.push("关键词授予标识不能为空");
    if (operation.grant.keyword === "unique") {
      const target = state.cards[operation.grant.targetCardId];
      const controller = cardControllerV2(state, operation.grant.targetCardId);
      if (target && controller !== null) {
        const onField = controlledFaceUpCardsV2(state, controller);
        if (onField.some((id) => id !== operation.grant.targetCardId && samePrintedNameV2(state, id, operation.grant.targetCardId))) {
          issues.push("不能向存在同名场上卡牌的角色授予【唯一】");
        }
      }
    }
  } else if (operation.kind === "REMOVE_KEYWORD") {
    if (!operation.grantId.trim()) issues.push("关键词授予标识不能为空");
    if ((state.keywordGrants ?? []).find((grant) => grant.id === operation.grantId)?.keyword === "unique") issues.push("【唯一】能力不能失去");
  } else if (operation.kind === "ATTACH") {
    const issue = attachmentIssueV2(state, operation.cardId, operation.hostCardId);
    if (issue) issues.push(issue);
  } else if (operation.kind === "DETACH") {
    if (!state.cards[operation.cardId]) issues.push("解除结附目标不存在");
    if (!Object.values(state.attachments).some((ids) => ids.includes(operation.cardId))) issues.push("解除目标当前不是结附卡");
    if (operation.destination === "base") {
      const controller = cardControllerV2(state, operation.cardId);
      if (controller !== null && state.players[controller].baseCards.length + state.players[controller].baseCovered.length >= 6) issues.push("解除目标的基地已满");
    } else if (["vanguard", "flankLeft", "flankRight", "rear"].includes(operation.destination)) {
      const controller = cardControllerV2(state, operation.cardId);
      if (controller !== null && state.players[controller].field[operation.destination as keyof PlayerStateV2["field"]].length > 0) issues.push("解除目标战区已有角色");
    }
  } else if (operation.kind === "MARK_EFFECT_USED") {
    if (!operation.key.trim()) issues.push("回合一次效果键不能为空");
    if (operation.suppressSelf !== undefined && !state.cards[operation.suppressSelf]) issues.push("失效的角色不存在");
  } else if (operation.kind === "FORBID_SUMMON_PAYMENT") {
    if (!state.cards[operation.cardId]) issues.push("禁止号召支付的角色不存在");
  } else if (operation.kind === "FORBID_HIGH_LEVEL_SUMMON_PAYMENT") {
    if (!Number.isInteger(operation.minimumLevel) || operation.minimumLevel < 1) issues.push("禁止号召支付的等级阈值必须为正整数");
  } else if (operation.kind === "FORBID_MOVE") {
    if (!state.cards[operation.cardId]) issues.push("禁止移动目标不存在");
  } else if (operation.kind === "REORDER_DECK_CARDS") {
    const all = [...operation.topCardIds, ...operation.bottomCardIds];
    if (operation.inspectedCardIds.length === 0) issues.push("重排卡组至少需要 1 张已查看卡牌");
    if (new Set(operation.inspectedCardIds).size !== operation.inspectedCardIds.length || new Set(all).size !== all.length) issues.push("重排卡组不能包含重复卡牌");
    if (all.length !== operation.inspectedCardIds.length || all.some((id) => !operation.inspectedCardIds.includes(id))) issues.push("卡组顶与卡组底分组必须完整覆盖已查看卡牌");
    if (operation.inspectedCardIds.some((id) => !state.players[operation.actor].deck.includes(id))) issues.push("已查看卡牌必须仍在该玩家主卡组中");
  } else if (operation.kind === "GRANT_COPIED_EFFECTS") {
    if (!state.cards[operation.grant.sourceCardId] || !state.cards[operation.grant.targetCardId] || !state.cards[operation.grant.copiedFromCardId]) issues.push("效果复制来源、目标或被复制卡不存在");
    if (!operation.grant.id.trim() || !operation.grant.copiedCardNo.trim()) issues.push("效果复制标识与卡号不能为空");
  } else if (operation.kind === "GRANT_ADDITIONAL_CHARACTER_ATTACK") {
    if (!state.cards[operation.cardId]) issues.push("额外攻击机会目标不存在");
  } else if (operation.kind === "REDIRECT_ATTACK_TARGET") {
    const attackerId = state.battle?.attackerId;
    if (!attackerId || !state.battle?.target) issues.push("当前没有可变更目标的攻击");
    else {
      const legal = legalAttackTargetsV2(state, state.activePlayer, attackerId, (id) => effectiveValueV2(state, id, "range"), (id, keyword) => effectiveKeywordsV2(state, id).includes(keyword), (id, candidate) => promoAttackTargetRestrictionV2(state, id, candidate, (cardId) => effectiveValueV2(state, cardId, "level")));
      if (!legal.some((target) => JSON.stringify(target) === JSON.stringify(operation.target))) issues.push("新目标不符合当前攻击规则");
      if (JSON.stringify(state.battle.target) === JSON.stringify(operation.target)) issues.push("新目标必须与当前目标不同");
    }
  } else if (operation.kind === "SKIP_BATTLE_PHASE") {
    if (operation.actor !== state.activePlayer) issues.push("只能令当前回合玩家跳过战斗阶段");
  } else if (operation.kind === "FORBID_ATTACK") {
    if (!state.cards[operation.cardId]) issues.push("禁止攻击目标不存在");
  }
  return issues;
}

export function validateAtomicOperationsV2(state: GameStateV2, operations: readonly AtomicOperationV2[]): string[] {
  return operations.flatMap((operation, index) => validateAtomicOperationV2(state, operation).map((issue) => `原子 ${index + 1}（${operation.kind}）：${issue}`));
}

export function filterCharacterEffectImmuneTargetsV2(
  state: GameStateV2,
  operation: AtomicOperationV2,
  effectSourceCardId?: CardInstanceIdV2,
): AtomicOperationV2 | null {
  if (!effectSourceCardId || !state.cards[effectSourceCardId]) return operation;
  const sourceLevel = effectiveValueV2(state, effectSourceCardId, "level");
  const protectedTarget = (cardId: string): boolean => isCardProtectedFromCharacterEffectV2(state, cardId, effectSourceCardId, sourceLevel);

  if (operation.kind === "DISCARD" || operation.kind === "RETREAT" || operation.kind === "BANISH" || operation.kind === "REVEAL" || operation.kind === "RETURN_TO_HAND" || operation.kind === "MOVE_TO_HAND") {
    const cardIds = operation.cardIds.filter((id) => !protectedTarget(id));
    return cardIds.length > 0 ? { ...operation, cardIds } as AtomicOperationV2 : null;
  }
  if (operation.kind === "SWAP_POSITIONS") return operation.cardIds.some(protectedTarget) ? null : operation;
  if (operation.kind === "ADD_MODIFIER") return protectedTarget(operation.modifier.targetCardId) ? null : operation;
  if (operation.kind === "REMOVE_MODIFIER") {
    const target = state.modifiers.find((item) => item.id === operation.modifierId)?.targetCardId;
    return target && protectedTarget(target) ? null : operation;
  }
  if (operation.kind === "GRANT_ACTIVATION" || operation.kind === "GRANT_EXTRA_ATTACK" || operation.kind === "AMPLIFY_POWER_LOSS" || operation.kind === "LOSE_KEYWORD") return protectedTarget(operation.cardId) ? null : operation;
  if (operation.kind === "GRANT_KEYWORD") return protectedTarget(operation.grant.targetCardId) ? null : operation;
  if (operation.kind === "GRANT_COPIED_EFFECTS") return protectedTarget(operation.grant.targetCardId) ? null : operation;
  if (operation.kind === "REMOVE_KEYWORD") {
    const target = (state.keywordGrants ?? []).find((item) => item.id === operation.grantId)?.targetCardId;
    return target && protectedTarget(target) ? null : operation;
  }
  if (operation.kind === "ATTACH") return protectedTarget(operation.cardId) || protectedTarget(operation.hostCardId) ? null : operation;
  if (operation.kind === "MOVE_TO_BASE" || operation.kind === "PLACE_FIELD" || operation.kind === "COVER" || operation.kind === "FLIP_BASE_FACE_UP" || operation.kind === "MOVE_TO_DECK_BOTTOM" || operation.kind === "MOVE_TO_DECK_TOP" || operation.kind === "MOVE_FIELD" || operation.kind === "MOVE_BATTLE_BASE" || operation.kind === "DETACH" || operation.kind === "FORBID_SUMMON_PAYMENT" || operation.kind === "FORBID_MOVE" || operation.kind === "FORBID_ATTACK" || operation.kind === "GRANT_ADDITIONAL_CHARACTER_ATTACK") {
    return protectedTarget(operation.cardId) ? null : operation;
  }
  return operation;
}
