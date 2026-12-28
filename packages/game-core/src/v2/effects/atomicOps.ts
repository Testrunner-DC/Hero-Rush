import { otherPlayerV2 } from "../invariants";
import { attachedRangeReplacementV2 } from "../cards/attachedRange";
import { starterContinuousDeltaV2 } from "../cards/starterContinuous";
import { promoAttackTargetRestrictionV2, promoContinuousDeltaV2, promoContinuousReplacementV2, promoPowerReductionMitigationV2, promoPowerReductionMultiplierV2 } from "../cards/promoContinuous";
import { conflictsWithUniqueV2, effectiveKeywordsV2, samePrintedNameV2 } from "./keywords";
import { isCardProtectedFromCharacterEffectV2 } from "./suppression";
import { nextRandom } from "../random";
import { legalAttackTargetsV2 } from "../battleTargetRules";
import { cardControllerV2, controlledFaceUpCardsV2 } from "../control";
import { battleBaseMoveIssue, movedBattleBasePlayer } from "../battleBaseRules";
import { canMoveByEffect, fieldZoneOf } from "./selectors";
import { resetFieldStateV2, swapFieldStateV2 } from "./fieldState";
import type {
  AtomicOperationV2,
  AtomicOperationKindV2,
  CardInstanceIdV2,
  FieldZoneV2,
  GameEventV2,
  GameStateV2,
  ModifierStateV2,
  PlayerIndex,
  PlayerStateV2,
} from "../model";

export { ATOMIC_OPERATION_CATALOG_V2, type AtomicOperationDescriptorV2 } from "./operationCatalog";

const uniqueConflict = "违反【唯一】限制，场上已存在同名卡牌";

export interface AtomicExecutionTraceV2 {
  index: number;
  kind: AtomicOperationKindV2;
  validationIssues: string[];
  emittedEvents: GameEventV2["type"][];
  gameFinished: boolean;
  succeeded: boolean;
  /** Some requested cards were immune. The remaining operation ran, but cannot pay a full cost. */
  partial?: boolean;
}

export function validateAtomicOperationV2(state: GameStateV2, operation: AtomicOperationV2): string[] {
  const issues: string[] = [];
  if (operation.kind === "DRAW") {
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
    if (!state.cards[operation.cardId] || !state.cards[operation.hostCardId]) issues.push("结附卡或宿主不存在");
    if (operation.cardId === operation.hostCardId) issues.push("卡牌不能结附到自身");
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

const effectiveValueEvaluationStackV2 = new WeakMap<GameStateV2, Set<string>>();

function explicitValueV2(
  state: GameStateV2,
  cardId: CardInstanceIdV2,
  type: ModifierStateV2["type"],
): number {
  const card = state.cards[cardId];
  if (!card) return 0;
  const base = type === "power" ? card.power : type === "range" ? card.range : card.level;
  const modifiers = state.modifiers.filter((modifier) => modifier.targetCardId === cardId && modifier.type === type);
  const replaced = modifiers.reduce((value, modifier) => modifier.mode === "replace" ? modifier.value : value, base);
  const delta = modifiers
    .filter((modifier) => (modifier.mode ?? "delta") === "delta")
    .reduce((sum, modifier) => sum + modifier.value, 0);
  return Math.max(0, replaced + delta);
}

export function effectiveValueV2(
  state: GameStateV2,
  cardId: CardInstanceIdV2,
  type: ModifierStateV2["type"],
): number {
  const card = state.cards[cardId];
  if (!card) return 0;
  const evaluationKey = `${cardId}:${type}`;
  const activeEvaluations = effectiveValueEvaluationStackV2.get(state) ?? new Set<string>();
  if (activeEvaluations.has(evaluationKey)) return explicitValueV2(state, cardId, type);
  if (!effectiveValueEvaluationStackV2.has(state)) effectiveValueEvaluationStackV2.set(state, activeEvaluations);
  activeEvaluations.add(evaluationKey);
  try {
    const base = type === "power" ? card.power : type === "range" ? card.range : card.level;
    const modifiers = state.modifiers.filter((modifier) => modifier.targetCardId === cardId && modifier.type === type);
    const explicitReplacement = modifiers.reduce((value, modifier) => modifier.mode === "replace" ? modifier.value : value, base);
    const replaced = attachedRangeReplacementV2(state, cardId, type)
      ?? promoContinuousReplacementV2(state, cardId, type, (id) => effectiveValueV2(state, id, "range"))
      ?? explicitReplacement;
    // Apply "any Power-reductions" to each loss before it meets positive bonuses.
    // Resolve the two continuous lookups lazily; most values have no negative component.
    let multiplier: number | undefined, mitigation: number | undefined;
    const powerLoss = (amount: number) => {
      multiplier ??= promoPowerReductionMultiplierV2(state, cardId);
      mitigation ??= promoPowerReductionMitigationV2(state, cardId, id => effectiveValueV2(state, id, "level"));
      return Math.max(0, amount * multiplier - mitigation);
    };
    let delta = 0;
    for (const modifier of modifiers) {
      if (modifier.mode === "replace") continue;
      delta += type === "power" && modifier.value < 0 ? -powerLoss(-modifier.value) : modifier.value;
    }
    delta += starterContinuousDeltaV2(state, cardId, type, (id, valueType) => effectiveValueV2(state, id, valueType), powerLoss);
    delta += promoContinuousDeltaV2(state, cardId, type, (id) => effectiveKeywordsV2(state, id).length,
      (id) => effectiveValueV2(state, id, "level"), (id) => effectiveValueV2(state, id, "range"),
      (id) => effectiveValueV2(state, id, "power"), powerLoss);
    return Math.max(0, replaced + delta);
  } finally {
    activeEvaluations.delete(evaluationKey);
    if (activeEvaluations.size === 0) effectiveValueEvaluationStackV2.delete(state);
  }
}

function faceUpCharacterIdsV2(state: GameStateV2): string[] {
  return [...new Set(state.players.flatMap((player) => [
    ...player.baseCards,
    ...Object.values(player.field).flat(),
    ...Object.values(state.attachments).flat(),
  ]))];
}

function valueSnapshotV2(state: GameStateV2): Map<string, { power: number; range: number }> {
  return new Map(faceUpCharacterIdsV2(state).map((id) => [id, {
    power: effectiveValueV2(state, id, "power"),
    range: effectiveValueV2(state, id, "range"),
  }]));
}

function operationSourceCardIdV2(operation: AtomicOperationV2): string | null {
  if (operation.kind === "ADD_MODIFIER") return operation.modifier.sourceCardId;
  if (operation.kind === "GRANT_KEYWORD") return operation.grant.sourceCardId;
  if ("sourceCardId" in operation && operation.sourceCardId) return operation.sourceCardId;
  if ("cardId" in operation) return operation.cardId;
  return null;
}

function filterCharacterEffectImmuneTargetsV2(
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

function valueChangeEventsV2(before: ReadonlyMap<string, { power: number; range: number }>, state: GameStateV2, sourceCardId: string | null, adjustmentOnly = false): GameEventV2[] {
  const after = valueSnapshotV2(state);
  const events: GameEventV2[] = [];
  for (const [targetCardId, previous] of before) {
    const current = after.get(targetCardId);
    if (!current) continue;
    const source = sourceCardId ?? targetCardId;
    if (current.power !== previous.power) events.push({ type: "CARD_VALUE_CHANGED", ...(adjustmentOnly ? { adjustmentOnly: true as const } : {}), sourceCardId: source, targetCardId, valueType: "power", delta: current.power - previous.power });
    if (current.range !== previous.range) events.push({ type: "CARD_VALUE_CHANGED", ...(adjustmentOnly ? { adjustmentOnly: true as const } : {}), sourceCardId: source, targetCardId, valueType: "range", delta: current.range - previous.range });
  }
  return events;
}

/** Detects continuous/replacement value changes caused by non-atomic rules transitions. */
export function detectValueChangeEventsV2(before: GameStateV2, after: GameStateV2, sourceCardId: string | null = null): GameEventV2[] {
  return valueChangeEventsV2(valueSnapshotV2(before), after, sourceCardId);
}

function removeFromFieldAndBase(player: PlayerStateV2, cardIds: ReadonlySet<string>): PlayerStateV2 {
  return {
    ...player,
    baseCards: player.baseCards.filter((id) => !cardIds.has(id)),
    baseCovered: player.baseCovered.filter((id) => !cardIds.has(id)),
    field: {
      vanguard: player.field.vanguard.filter((id) => !cardIds.has(id)),
      flankLeft: player.field.flankLeft.filter((id) => !cardIds.has(id)),
      flankRight: player.field.flankRight.filter((id) => !cardIds.has(id)),
      rear: player.field.rear.filter((id) => !cardIds.has(id)),
    },
  };
}

function attachmentClosure(state: GameStateV2, cardIds: readonly string[]): Set<string> {
  const selected = new Set(cardIds);
  const pending = [...cardIds];
  while (pending.length > 0) {
    const host = pending.pop()!;
    for (const attached of state.attachments[host] ?? []) {
      if (!selected.has(attached)) {
        selected.add(attached);
        pending.push(attached);
      }
    }
  }
  return selected;
}

export function retreatClosureCardIdsV2(state: GameStateV2, cardIds: readonly string[]): string[] {
  return [...attachmentClosure(state, cardIds)];
}

function followedAttachmentCardIdsV2(state: GameStateV2, cardIds: readonly string[]): string[] {
  const roots = new Set(cardIds);
  return retreatClosureCardIdsV2(state, cardIds).filter((id) => !roots.has(id));
}

function removeFromAllPlayerZones(player: PlayerStateV2, cardIds: ReadonlySet<string>): PlayerStateV2 {
  const without = removeFromFieldAndBase(player, cardIds);
  return {
    ...without,
    deck: without.deck.filter((id) => !cardIds.has(id)),
    rushDeck: without.rushDeck.filter((id) => !cardIds.has(id)),
    hand: without.hand.filter((id) => !cardIds.has(id)),
    timeline: without.timeline.filter((id) => !cardIds.has(id)),
    retreat: without.retreat.filter((id) => !cardIds.has(id)),
    void: without.void.filter((id) => !cardIds.has(id)),
  };
}

// Only borrowed characters need an override once the card is back with its owner.
function retreatControllers(state: GameStateV2, ids: readonly string[]) {
  const previousControllers: Record<string, PlayerIndex> = {};
  for (const id of ids) {
    const controller = cardControllerV2(state, id);
    if (controller !== null && controller !== state.cards[id]?.owner) previousControllers[id] = controller;
  }
  return Object.keys(previousControllers).length ? { previousControllers } : {};
}

export function retreatCardsV2(state: GameStateV2, cardIds: readonly string[]): GameStateV2 {
  const selected = attachmentClosure(state, cardIds);
  const players = state.players.map((player, seat) => {
    const without = removeFromAllPlayerZones(player, selected);
    const owned = [...selected].filter((id) => state.cards[id]?.owner === seat);
    return { ...without, retreat: [...without.retreat, ...owned.filter((id) => !without.retreat.includes(id))] };
  }) as GameStateV2["players"];
  const attachments = Object.fromEntries(
    Object.entries(state.attachments)
      .filter(([host]) => !selected.has(host))
      .map(([host, attached]) => [host, attached.filter((id) => !selected.has(id))])
      .filter(([, attached]) => attached.length > 0),
  );
  return resetFieldStateV2({ ...state, players, attachments }, selected);
}

function moveCardsToOwnerZoneV2(state: GameStateV2, cardIds: readonly string[], zone: "retreat" | "void"): GameStateV2 {
  const selected = new Set(cardIds);
  const players = state.players.map((player, seat) => {
    const without = removeFromAllPlayerZones(player, selected);
    const owned = [...selected].filter((id) => state.cards[id]?.owner === seat);
    return { ...without, [zone]: [...without[zone], ...owned.filter((id) => !without[zone].includes(id))] };
  }) as GameStateV2["players"];
  const attachments = Object.fromEntries(
    Object.entries(state.attachments).map(([host, cards]) => [host, cards.filter((id) => !selected.has(id))]).filter(([, cards]) => cards.length > 0),
  );
  return resetFieldStateV2({ ...state, players, attachments }, selected);
}

function moveCardsToOwnerHandsV2(state: GameStateV2, cardIds: readonly string[]): GameStateV2 {
  const selected = attachmentClosure(state, cardIds);
  const players = state.players.map((player, seat) => {
    const without = removeFromAllPlayerZones(player, selected);
    const owned = [...selected].filter((id) => state.cards[id]?.owner === seat);
    return { ...without, hand: [...without.hand, ...owned.filter((id) => !without.hand.includes(id))] };
  }) as GameStateV2["players"];
  const attachments = Object.fromEntries(
    Object.entries(state.attachments)
      .filter(([host]) => !selected.has(host))
      .map(([host, cards]) => [host, cards.filter((id) => !selected.has(id))])
      .filter(([, cards]) => cards.length > 0),
  );
  return resetFieldStateV2({ ...state, players, attachments }, selected);
}

function fieldLocationV2(state: GameStateV2, cardId: string) {
  for (const controller of [0, 1] as const) {
    const zone = fieldZoneOf(state, controller, cardId);
    if (zone) return { controller, zone };
  }
  return null;
}

function coverCardV2(state: GameStateV2, cardId: string, controller = cardControllerV2(state, cardId)): GameStateV2 {
  if (controller === null) return state;
  const attachments = state.attachments[cardId] ?? [];
  let next = attachments.length ? retreatCardsV2(state, attachments) : state;
  const selected = new Set([cardId]);
  const players = next.players.map((player, seat) => {
    const without = removeFromAllPlayerZones(player, selected);
    return seat === controller ? { ...without, baseCovered: [...without.baseCovered, cardId] } : without;
  }) as GameStateV2["players"];
  const nextAttachments = Object.fromEntries(Object.entries(next.attachments)
    .filter(([host]) => host !== cardId)
    .map(([host, ids]) => [host, ids.filter(id => id !== cardId)] as const)
    .filter(([, ids]) => ids.length));
  return resetFieldStateV2({ ...next, players, attachments: nextAttachments }, selected);
}

/** 303.2.a.6.1.2.1 also applies to new turn effects created during expiry. */
export function expireTurnEffectsV2(input: GameStateV2): { state: GameStateV2; events: GameEventV2[] } {
  const modifiers = input.modifiers.filter(modifier => modifier.duration !== "turn");
  const keywordGrants = (input.keywordGrants ?? []).filter(grant => grant.duration !== "turn");
  const effectCopies = (input.effectCopies ?? []).filter(copy => copy.duration !== "turn");
  if (modifiers.length === input.modifiers.length && keywordGrants.length === input.keywordGrants?.length
    && effectCopies.length === input.effectCopies?.length) return applyStateBasedActionsV2(input);
  const expired = { ...input, modifiers, keywordGrants, effectCopies };
  const changes = valueChangeEventsV2(valueSnapshotV2(input), expired, null, true);
  const checked = applyStateBasedActionsV2(expired);
  return { state: checked.state, events: [...changes, ...checked.events] };
}

function dropAbsentSources(state: GameStateV2): GameStateV2 {
  const grants = state.keywordGrants ?? [];
  if (!state.modifiers.some(m => m.duration === "while_source_present")
    && !grants.some(g => g.duration === "while_source_present")) return state;
  const present = new Set(faceUpCharacterIdsV2(state));
  const modifiers = state.modifiers.filter(m => m.duration !== "while_source_present" || present.has(m.sourceCardId));
  const keywordGrants = grants.filter(g => g.duration !== "while_source_present" || present.has(g.sourceCardId));
  return modifiers.length === state.modifiers.length && keywordGrants.length === grants.length
    ? state : { ...state, modifiers, keywordGrants };
}

export function applyStateBasedActionsV2(
  input: GameStateV2,
  sourceCardId: string | null = null,
  powerTargetId?: string,
): { state: GameStateV2; events: GameEventV2[] } {
  if (input.status === "finished") return { state: input, events: [] };
  let state = dropAbsentSources(input);
  const events: GameEventV2[] = [];
  if (state !== input) events.push(...detectValueChangeEventsV2(input, state, sourceCardId));
  // Each pass removes a nonempty group simultaneously. Losing its continuous
  // support can cause another group to reach zero before anyone can act.
  while (state.status === "playing") {
    const zeroPower = state.players.flatMap(player => [...player.baseCards, ...Object.values(player.field).flat()])
      .filter(id => effectiveValueV2(state, id, "power") === 0);
    if (!zeroPower.length) break;
    const before = state;
    const retreated = retreatClosureCardIdsV2(state, zeroPower);
    const followedAttachmentCardIds = followedAttachmentCardIdsV2(state, zeroPower);
    state = dropAbsentSources(retreatCardsV2(state, zeroPower));
    const directTargetId = powerTargetId && zeroPower.includes(powerTargetId) ? powerTargetId : undefined;
    events.push({ type: "CARDS_RETREATED", cardIds: retreated, reason: "state", fromFieldCardIds: zeroPower, ...retreatControllers(before, zeroPower),
      ...(directTargetId ? { directTargetId } : {}), ...(followedAttachmentCardIds.length ? { followedAttachmentCardIds } : {}), ...(sourceCardId ? { sourceCardId } : {}) });
    events.push({ type: "STATE_BASED_RETREAT", cardIds: retreated });
    events.push(...detectValueChangeEventsV2(before, state, sourceCardId));
  }
  return applyVictoryConditionsV2(state, events);
}

/** Draws can finish a game without needing a full scan of battlefield modifiers. */
export function applyVictoryConditionsV2(
  state: GameStateV2,
  events: GameEventV2[],
): { state: GameStateV2; events: GameEventV2[] } {
  if (state.status !== "playing") return { state, events };
  for (const seat of [0, 1] as const) {
    const player = state.players[seat];
    const reason = player.timeline.length >= 9 ? "timeline" : player.deck.length === 0 ? "deck_empty" : null;
    if (!reason) continue;
    const winner = reason === "timeline" ? seat : otherPlayerV2(seat);
    return {
      state: {
        ...state,
        status: "finished",
        flow: { kind: "FINISHED", actor: winner },
        battle: null,
        turnResponse: null,
        decision: null,
        winner,
      },
      events: [...events, { type: "GAME_WON", winner, reason }],
    };
  }
  return { state, events };
}

export function applyAtomicOperationsV2(
  input: GameStateV2,
  operations: readonly AtomicOperationV2[],
  effectSourceCardId?: CardInstanceIdV2,
): { state: GameStateV2; events: GameEventV2[]; trace: AtomicExecutionTraceV2[] } {
  let state = input;
  const events: GameEventV2[] = [];
  const trace: AtomicExecutionTraceV2[] = [];
  let previousSucceeded = true;
  for (const [index, requestedOperation] of operations.entries()) {
    const eventOffset = events.length;
    if (requestedOperation.requiresPreviousSuccess && !previousSucceeded) {
      trace.push({ index, kind: requestedOperation.kind, validationIssues: ["前段未完整成功，依照『如此做后』不处理本原子"], emittedEvents: [], gameFinished: state.status === "finished", succeeded: false });
      previousSucceeded = false;
      continue;
    }
    const operation = filterCharacterEffectImmuneTargetsV2(state, requestedOperation, effectSourceCardId);
    if (!operation) {
      trace.push({ index, kind: requestedOperation.kind, validationIssues: ["目标免疫该角色卡效果"], emittedEvents: [], gameFinished: state.status === "finished", succeeded: false });
      previousSucceeded = false;
      continue;
    }
    const validationIssues = validateAtomicOperationV2(state, operation);
    // Check the board at this step. An earlier operation in the same batch
    // may have removed the conflicting card or introduced a new one.
    if (!validationIssues.length && (operation.kind === "PLACE_FIELD"
      || (operation.kind === "MOVE_TO_BASE" && operation.face === "up"))) {
      const controller = operation.controller ?? state.cards[operation.cardId].owner;
      if (conflictsWithUniqueV2(state, controller, operation.cardId)) validationIssues.push(uniqueConflict);
    }
    if (validationIssues.length > 0) {
      trace.push({ index, kind: operation.kind, validationIssues, emittedEvents: [], gameFinished: state.status === "finished", succeeded: false });
      previousSucceeded = false;
      continue;
    }
    const valuesBefore = valueSnapshotV2(state);
    // 301.40.b–d: keep the display delta, but only a new ± is a gain/loss trigger.
    const adjustmentOnly = operation.kind === "REMOVE_MODIFIER" || operation.kind === "SWAP_POSITIONS"
      || (operation.kind === "ADD_MODIFIER" && (operation.modifier.mode === "replace"
        || state.modifiers.some(m => m.id === operation.modifier.id)));
    let operationSucceeded = true;
    if (operation.kind === "DRAW") {
      const player = state.players[operation.actor];
      const drawn = player.deck.slice(0, operation.count);
      const nextPlayer = { ...player, deck: player.deck.slice(drawn.length), hand: [...player.hand, ...drawn] };
      const players: GameStateV2["players"] = operation.actor === 0
        ? [nextPlayer, state.players[1]]
        : [state.players[0], nextPlayer];
      state = { ...state, players };
      // Only the automatic turn draw has no source. Some effects provide it on the queue entry.
      const sourceCardId = operation.sourceCardId ?? effectSourceCardId;
      events.push({ type: "TURN_CARDS_DRAWN", actor: operation.actor, count: drawn.length, ...(sourceCardId ? { sourceCardId } : {}), ...(operation.contextValue !== undefined ? { contextValue: operation.contextValue } : {}) });
      operationSucceeded = drawn.length === operation.count;
    } else if (operation.kind === "DISCARD") {
      const legal = operation.cardIds.every((id) => {
        const owner = state.cards[id]?.owner;
        return owner !== undefined && (state.players[owner].hand.includes(id) || state.players[owner].deck.includes(id));
      });
      operationSucceeded = legal;
      if (legal) {
        state = moveCardsToOwnerZoneV2(state, operation.cardIds, "retreat");
        events.push({ type: "CARDS_DISCARDED", cardIds: [...operation.cardIds] });
      }
    } else if (operation.kind === "DISCARD_DECK_TOP") {
      const player = state.players[operation.actor];
      const discarded = player.deck.slice(0, operation.count);
      const nextPlayer = { ...player, deck: player.deck.slice(discarded.length), retreat: [...player.retreat, ...discarded] };
      state = { ...state, players: operation.actor === 0 ? [nextPlayer, state.players[1]] : [state.players[0], nextPlayer] };
      events.push({ type: "CARDS_DISCARDED", cardIds: discarded });
      operationSucceeded = discarded.length === operation.count;
    } else if (operation.kind === "BANISH_DECK_TOP") {
      const player = state.players[operation.actor];
      const banished = player.deck.slice(0, operation.count);
      const nextPlayer = { ...player, deck: player.deck.slice(banished.length), void: [...player.void, ...banished] };
      state = { ...state, players: operation.actor === 0 ? [nextPlayer, state.players[1]] : [state.players[0], nextPlayer] };
      events.push({ type: "CARDS_BANISHED", cardIds: banished, ...(operation.sourceCardId ? { sourceCardId: operation.sourceCardId } : {}) });
      operationSucceeded = banished.length === operation.count;
    } else if (operation.kind === "REVEAL_RANDOM_HAND") {
      const hand = [...state.players[operation.actor].hand];
      const selected: string[] = [];
      let randomState = state.randomState;
      while (selected.length < operation.count && hand.length > 0) {
        const next = nextRandom(randomState);
        randomState = next.state;
        selected.push(...hand.splice(Math.floor(next.value * hand.length), 1));
      }
      state = { ...state, randomState };
      events.push({ type: "CARDS_REVEALED", cards: selected.map((instanceId) => ({ instanceId, definitionId: state.cards[instanceId].definitionId })), ...(operation.sourceCardId ? { sourceCardId: operation.sourceCardId } : {}) });
      operationSucceeded = selected.length === operation.count;
    } else if (operation.kind === "RETREAT_RANDOM_BASE_COVERED") {
      const covered = [...state.players[operation.actor].baseCovered];
      if (covered.length === 0) operationSucceeded = false;
      else {
        const cardIds: string[] = [];
        let randomState = state.randomState;
        while (covered.length && cardIds.length < (operation.count ?? 1)) {
          const next = nextRandom(randomState);
          randomState = next.state;
          cardIds.push(...covered.splice(Math.floor(next.value * covered.length), 1));
        }
        state = { ...retreatCardsV2(state, cardIds), randomState };
        const sourceCardId = operation.sourceCardId ?? effectSourceCardId;
        events.push({ type: "CARDS_RETREATED", cardIds, reason: "effect", ...(sourceCardId ? { sourceCardId } : {}) });
        operationSucceeded = cardIds.length === (operation.count ?? 1);
      }
    } else if (operation.kind === "COVER_RANDOM_HAND") {
      const hand = state.players[operation.actor].hand;
      if (hand.length === 0 || state.players[operation.actor].baseCards.length + state.players[operation.actor].baseCovered.length >= 6) operationSucceeded = false;
      else {
        const next = nextRandom(state.randomState);
        const cardId = hand[Math.floor(next.value * hand.length)];
        state = { ...coverCardV2(state, cardId), randomState: next.state };
        events.push({ type: "CARDS_PLACED_IN_BASE", actor: operation.actor, cardIds: [cardId], face: "down", ...(operation.sourceCardId ? { sourceCardId: operation.sourceCardId } : {}) });
      }
    } else if (operation.kind === "RETREAT" && operation.fromZone === "void") {
      // Moving back from VOID never counts as leaving the field or discarding.
      const sourceCardId = operation.sourceCardId ?? effectSourceCardId;
      state = moveCardsToOwnerZoneV2(state, operation.cardIds, "retreat");
      events.push({ type: "CARDS_RETREATED", cardIds: [...operation.cardIds], reason: "effect", fromFieldCardIds: [], ...(sourceCardId ? { sourceCardId } : {}) });
    } else if (operation.kind === "RETREAT") {
      const fromFieldCardIds: CardInstanceIdV2[] = [];
      const fromFieldZones: Record<CardInstanceIdV2, FieldZoneV2> = {};
      operationSucceeded = operation.cardIds.every(id => {
        const location = fieldLocationV2(state, id);
        if (location) {
          fromFieldCardIds.push(id);
          fromFieldZones[id] = location.zone;
          return true;
        }
        if (state.players.some(player => player.baseCards.includes(id))) {
          fromFieldCardIds.push(id);
          return true;
        }
        return state.players.some(player => player.baseCovered.includes(id))
          || Object.values(state.attachments).some(cards => cards.includes(id));
      });
      if (operationSucceeded) {
        const retreated = retreatClosureCardIdsV2(state, operation.cardIds);
        const followedAttachmentCardIds = followedAttachmentCardIdsV2(state, operation.cardIds);
        const controllers = retreatControllers(state, fromFieldCardIds);
        state = retreatCardsV2(state, operation.cardIds);
        const sourceCardId = operation.sourceCardId ?? effectSourceCardId;
        events.push({ type: "CARDS_RETREATED", cardIds: retreated, reason: "effect", fromFieldCardIds, ...controllers, ...(Object.keys(fromFieldZones).length ? { fromFieldZones } : {}), ...(followedAttachmentCardIds.length ? { followedAttachmentCardIds } : {}), ...(sourceCardId ? { sourceCardId } : {}) });
      }
    } else if (operation.kind === "BANISH") {
      const fromRetreatCardIds = operation.cardIds.filter((id) => {
        const owner = state.cards[id]?.owner;
        return owner !== undefined && state.players[owner].retreat.includes(id);
      });
      const attached = operation.cardIds.flatMap((id) => state.attachments[id] ?? []);
      if (attached.length) {
        const retreated = retreatClosureCardIdsV2(state, attached);
        state = retreatCardsV2(state, attached);
        events.push({ type: "CARDS_RETREATED", cardIds: retreated, reason: "effect", followedAttachmentCardIds: retreated });
      }
      state = moveCardsToOwnerZoneV2(state, operation.cardIds, "void");
      events.push({ type: "CARDS_BANISHED", cardIds: [...operation.cardIds], ...(operation.sourceCardId ? { sourceCardId: operation.sourceCardId } : {}), ...(fromRetreatCardIds.length ? { fromRetreatCardIds } : {}) });
    } else if (operation.kind === "MOVE_TO_BASE") {
      const owner = state.cards[operation.cardId]?.owner;
      const controller = operation.controller ?? owner;
      const isPlacement = owner !== undefined && !state.players.some((player) => Object.values(player.field).flat().includes(operation.cardId) || player.baseCards.includes(operation.cardId) || player.baseCovered.includes(operation.cardId));
      if (owner !== undefined && controller !== undefined && state.players[controller].baseCards.length + state.players[controller].baseCovered.length < 6) {
        if (operation.face === "down") {
          const attached = retreatClosureCardIdsV2(state, state.attachments[operation.cardId] ?? []);
          state = coverCardV2(state, operation.cardId, controller);
          if (attached.length) events.push({ type: "CARDS_RETREATED", cardIds: attached, reason: "effect" });
        }
        else {
          const selected = new Set([operation.cardId]);
          const players = state.players.map((player, seat) => {
            const without = removeFromAllPlayerZones(player, selected);
            return seat === controller ? { ...without, baseCards: [...without.baseCards, operation.cardId] } : without;
          }) as GameStateV2["players"];
          state = { ...state, players };
        }
        events.push({ type: "CARDS_PLACED_IN_BASE", actor: controller, cardIds: [operation.cardId], face: operation.face, ...(operation.sourceCardId ? { sourceCardId: operation.sourceCardId } : {}) });
        if (operation.face === "up" && isPlacement && state.cards[operation.cardId]?.deckKind === "main") {
          state = { ...state, usage: { ...state.usage, enteredThisTurn: [...state.usage.enteredThisTurn, operation.cardId] } };
          events.push({ type: "CHARACTER_PLACED", actor: controller, cardId: operation.cardId, destination: "base", placementKind: "effect" });
        }
      } else operationSucceeded = false;
    } else if (operation.kind === "PLACE_FIELD") {
      const owner = state.cards[operation.cardId]?.owner;
      const controller = operation.controller ?? owner;
      if (owner !== undefined && controller !== undefined && state.players[controller].field[operation.destination].length === 0) {
        const ownerPlayer = state.players[owner];
        const fromZone = ownerPlayer.hand.includes(operation.cardId) ? "hand"
          : ownerPlayer.retreat.includes(operation.cardId) ? "retreat"
            : ownerPlayer.void.includes(operation.cardId) ? "void"
              : ownerPlayer.baseCards.includes(operation.cardId) || ownerPlayer.baseCovered.includes(operation.cardId) ? "base"
                : ownerPlayer.deck.includes(operation.cardId) ? "deck"
                  : Object.values(state.players).some((player) => Object.values(player.field).flat().includes(operation.cardId)) ? "field"
                    : Object.values(state.attachments).flat().includes(operation.cardId) ? "attachment"
                      : "unknown";
        const selected = new Set([operation.cardId]);
        const players = state.players.map((player, seat) => {
          const without = removeFromAllPlayerZones(player, selected);
          return seat === controller ? { ...without, field: { ...without.field, [operation.destination]: [operation.cardId] } } : without;
        }) as GameStateV2["players"];
        state = { ...state, players, usage: { ...state.usage, enteredThisTurn: [...state.usage.enteredThisTurn, operation.cardId] } };
        events.push({ type: "CARD_PLACED_FIELD_BY_EFFECT", actor: controller, cardId: operation.cardId, destination: operation.destination, fromZone, ...(operation.sourceCardId ? { sourceCardId: operation.sourceCardId } : {}) });
        events.push({ type: "CHARACTER_PLACED", actor: controller, cardId: operation.cardId, destination: operation.destination, placementKind: "effect" });
      } else operationSucceeded = false;
    } else if (operation.kind === "COVER") {
      const controller = cardControllerV2(state, operation.cardId);
      const alreadyInBase = controller !== null && state.players[controller].baseCards.includes(operation.cardId);
      if (controller !== null && (alreadyInBase || state.players[controller].baseCards.length + state.players[controller].baseCovered.length < 6)) {
        const attached = retreatClosureCardIdsV2(state, state.attachments[operation.cardId] ?? []);
        state = coverCardV2(state, operation.cardId, controller);
        if (attached.length) events.push({ type: "CARDS_RETREATED", cardIds: attached, reason: "effect" });
        events.push({ type: "CARDS_COVERED", cardIds: [operation.cardId] });
      } else operationSucceeded = false;
    } else if (operation.kind === "REVEAL") {
      events.push({ type: "CARDS_REVEALED", cards: operation.cardIds.map((instanceId) => ({ instanceId, definitionId: state.cards[instanceId].definitionId })), ...(operation.sourceCardId ? { sourceCardId: operation.sourceCardId } : {}) });
    } else if (operation.kind === "FLIP_BASE_FACE_UP") {
      const controller = cardControllerV2(state, operation.cardId);
      if (controller !== null && state.players[controller].baseCovered.includes(operation.cardId)
        && conflictsWithUniqueV2(state, controller, operation.cardId)) {
        // 301.22.d: a blocked flip reveals only this face, never a successful flip.
        operationSucceeded = false;
        events.push({ type: "CARDS_REVEALED", cards: [{ instanceId: operation.cardId, definitionId: state.cards[operation.cardId].definitionId }] });
      } else if (controller !== null && state.players[controller].baseCovered.includes(operation.cardId)) {
        const player = state.players[controller];
        const nextPlayer = { ...player, baseCovered: player.baseCovered.filter((id) => id !== operation.cardId), baseCards: [...player.baseCards, operation.cardId] };
        state = { ...state, players: controller === 0 ? [nextPlayer, state.players[1]] : [state.players[0], nextPlayer] };
        events.push({ type: "BASE_CARD_FLIPPED", actor: controller, cardId: operation.cardId });
      } else operationSucceeded = false;
    } else if (operation.kind === "MOVE_TO_DECK_BOTTOM" || operation.kind === "MOVE_TO_DECK_TOP") {
      // 301.25.e–i: host first, then each attachment in attachment order, to its owner's deck.
      const moved = attachmentClosure(state, [operation.cardId]);
      const top = operation.kind === "MOVE_TO_DECK_TOP";
      const players = state.players.map((player, seat) => {
        const without = removeFromAllPlayerZones(player, moved);
        const owned = [...moved].filter(id => state.cards[id].owner === seat);
        return { ...without, deck: top ? [...owned.reverse(), ...without.deck] : [...without.deck, ...owned] };
      }) as GameStateV2["players"];
      const attachments = Object.fromEntries(Object.entries(state.attachments)
        .filter(([host]) => !moved.has(host))
        .map(([host, ids]) => [host, ids.filter(id => !moved.has(id))] as const)
        .filter(([, ids]) => ids.length));
      state = resetFieldStateV2({ ...state, players, attachments }, moved);
      for (const cardId of moved) {
        const actor = state.cards[cardId].owner;
        events.push(operation.kind === "MOVE_TO_DECK_TOP"
          ? { type: "CARD_MOVED_TO_DECK_TOP", actor, cardId, ...(operation.sourceCardId ? { sourceCardId: operation.sourceCardId } : {}) }
          : { type: "CARD_MOVED_TO_DECK_BOTTOM", actor, cardId });
      }
    } else if (operation.kind === "MOVE_FIELD") {
      const { cardId, destination } = operation;
      const location = fieldLocationV2(state, cardId);
      if (!location || !canMoveByEffect(state, cardId) || state.players[location.controller].field[destination].length > 0) operationSucceeded = false;
      else {
        const { controller: actor, zone: from } = location;
        const player = state.players[actor];
        const updated = { ...player, field: { ...player.field, [from]: [], [destination]: [cardId] } };
        state = { ...state, players: actor === 0 ? [updated, state.players[1]] : [state.players[0], updated] };
        events.push({ type: "CARD_MOVED_BY_EFFECT", actor, cardId, from, destination });
      }
    } else if (operation.kind === "MOVE_BATTLE_BASE") {
      const { cardId, destination } = operation;
      const actor = cardControllerV2(state, cardId);
      const from = actor === null ? "base" : fieldZoneOf(state, actor, cardId) ?? "base";
      const move = { from, destination, cardId } as const;
      if (actor === null || battleBaseMoveIssue(state, actor, move, "effect")) {
        operationSucceeded = false;
      } else {
        const updated = movedBattleBasePlayer(state.players[actor], move);
        state = {
          ...state,
          players: actor === 0 ? [updated, state.players[1]] : [state.players[0], updated],
        };
        events.push({ type: "BATTLE_BASE_MOVED", actor, cardId, from, destination,
          ...(operation.sourceCardId ? { sourceCardId: operation.sourceCardId } : {}) });
      }
    } else if (operation.kind === "RETURN_TO_HAND" || operation.kind === "MOVE_TO_HAND") {
      operationSucceeded = operation.cardIds.every((id) => {
        const owner = state.cards[id]?.owner;
        if (owner === undefined) return false;
        const player = state.players[owner];
        if (player.hand.includes(id)) return false;
        return operation.kind === "MOVE_TO_HAND" || (!player.deck.includes(id) && !player.rushDeck.includes(id));
      });
      if (operationSucceeded) {
        const moved = [...attachmentClosure(state, operation.cardIds)];
        state = moveCardsToOwnerHandsV2(state, operation.cardIds);
        events.push({ type: "CARDS_RETURNED_TO_HAND", cardIds: moved });
      }
    } else if (operation.kind === "SWAP_POSITIONS") {
      const [firstId, secondId] = operation.cardIds;
      const beforeSwap = state;
      let entering: string | undefined;
      const firstField = fieldLocationV2(state, firstId);
      const secondField = fieldLocationV2(state, secondId);
      const firstBase = state.players.findIndex(player => player.baseCards.includes(firstId));
      const secondBase = state.players.findIndex(player => player.baseCards.includes(secondId));
      const firstOwner = state.cards[firstId]?.owner;
      const secondOwner = state.cards[secondId]?.owner;
      const firstRetreat = firstOwner !== undefined && state.players[firstOwner].retreat.includes(firstId);
      const secondRetreat = secondOwner !== undefined && state.players[secondOwner].retreat.includes(secondId);
      const firstHand = firstOwner !== undefined && state.players[firstOwner].hand.includes(firstId);
      const secondHand = secondOwner !== undefined && state.players[secondOwner].hand.includes(secondId);
      const firstHost = Object.entries(state.attachments).find(([, cards]) => cards.includes(firstId))?.[0];
      const secondHost = Object.entries(state.attachments).find(([, cards]) => cards.includes(secondId))?.[0];
      // 301.18: cards already on the field move, incoming cards from off-field are placed.
      if (firstId === secondId || (!firstHand && !firstRetreat && !canMoveByEffect(state, firstId))
        || (!secondHand && !secondRetreat && !canMoveByEffect(state, secondId))) {
        operationSucceeded = false;
      } else if (firstHost === secondId || secondHost === firstId) {
        const attachedId = firstHost === secondId ? firstId : secondId;
        const hostId = attachedId === firstId ? secondId : firstId;
        const hostField = hostId === firstId ? firstField : secondField;
        const seat = hostField?.controller ?? ([0, 1] as const).find((index) => state.players[index].baseCards.includes(hostId));
        if (seat === undefined) operationSucceeded = false;
        else {
          // Both cards are already on the field. The common swap below
          // exchanges their roles and preserves the attachment stack order.
          const player = state.players[seat];
          const updated = hostField
            ? { ...player, field: { ...player.field, [hostField.zone]: [attachedId] } }
            : { ...player, baseCards: player.baseCards.map((id) => id === hostId ? attachedId : id) };
          state = { ...state, players: seat === 0 ? [updated, state.players[1]] : [state.players[0], updated] };
          events.push(
            { type: "CARD_DETACHED", cardId: attachedId, destination: hostField?.zone ?? "base", swap: true },
            { type: "CARD_ATTACHED", cardId: hostId, hostCardId: attachedId, ...(operation.sourceCardId ? { sourceCardId: operation.sourceCardId } : {}) },
          );
        }
      } else if (firstField?.controller === secondBase || secondField?.controller === firstBase) {
        // Simultaneous, including a full base. Neither role enters the field.
        const { controller: actor, zone } = (firstField ?? secondField)!;
        const [out, incoming] = firstField ? [firstId, secondId] : [secondId, firstId];
        const player = state.players[actor];
        const updated = { ...player, field: { ...player.field, [zone]: [incoming] },
          baseCards: player.baseCards.map(id => id === incoming ? out : id) };
        state = { ...state, players: actor === 0 ? [updated, state.players[1]] : [state.players[0], updated] };
        events.push(
          { type: "BATTLE_BASE_MOVED", actor, cardId: out, from: zone, destination: "base", swap: true },
          { type: "BATTLE_BASE_MOVED", actor, cardId: incoming, from: "base", destination: zone, swap: true },
        );
      } else if (firstField && secondField && firstField.controller === secondField.controller) {
        const actor = firstField.controller;
        const player = state.players[actor];
        const updated = { ...player, field: { ...player.field, [firstField.zone]: [secondId], [secondField.zone]: [firstId] } };
        state = { ...state, players: actor === 0 ? [updated, state.players[1]] : [state.players[0], updated] };
        events.push(
          { type: "CARD_MOVED_BY_EFFECT", actor, cardId: firstId, from: firstField.zone, destination: secondField.zone },
          { type: "CARD_MOVED_BY_EFFECT", actor, cardId: secondId, from: secondField.zone, destination: firstField.zone },
        );
      } else {
        const incomingId = (firstRetreat || firstHand) && (secondField || secondBase >= 0) ? firstId
          : (secondRetreat || secondHand) && (firstField || firstBase >= 0) ? secondId : null;
        const outgoingId = incomingId === firstId ? secondId : incomingId === secondId ? firstId : null;
        const outgoingField = outgoingId === firstId ? firstField : secondField;
        const incomingOwner = incomingId ? state.cards[incomingId]?.owner : undefined;
        const incomingFromHand = incomingId === firstId ? firstHand : incomingId === secondId ? secondHand : false;
        const destination = outgoingField?.zone ?? "base";
        const controller = outgoingField?.controller ?? (outgoingId === firstId ? firstBase : secondBase);
        if (!incomingId || !outgoingId || incomingOwner === undefined || incomingOwner !== controller) operationSucceeded = false;
        else {
          // This is simultaneous, not a normal return followed by placement.
          // The outgoing card alone leaves. Its attachments stay in the slot.
          entering = incomingId;
          const returnZone = incomingFromHand ? "hand" : "retreat";
          const players = state.players.map((player, seat) => {
            const returned = player[returnZone].filter(id => id !== incomingId);
            if (seat === state.cards[outgoingId].owner) returned.push(outgoingId);
            const next = { ...player, [returnZone]: returned };
            if (seat !== incomingOwner) return next;
            return destination === "base"
              ? { ...next, baseCards: player.baseCards.map(id => id === outgoingId ? incomingId : id) }
              : { ...next, field: { ...player.field, [destination]: [incomingId] } };
          }) as GameStateV2["players"];
          state = { ...state, players };
          if (incomingFromHand) events.push({ type: "CARDS_RETURNED_TO_HAND", cardIds: [outgoingId] });
          else events.push({ type: "CARDS_RETREATED", cardIds: [outgoingId], reason: "effect", fromFieldCardIds: [outgoingId], previousControllers: { [outgoingId]: incomingOwner }, ...(destination === "base" ? {} : { fromFieldZones: { [outgoingId]: destination } }) });
          const origin = operation.sourceCardId ? { sourceCardId: operation.sourceCardId } : {};
          events.push(destination === "base"
            ? { type: "CARDS_PLACED_IN_BASE", actor: incomingOwner, cardIds: [incomingId], face: "up", swap: true, ...origin }
            : { type: "CARD_PLACED_FIELD_BY_EFFECT", actor: incomingOwner, cardId: incomingId, destination, fromZone: incomingFromHand ? "hand" : "retreat", ...origin });
          events.push({ type: "CHARACTER_PLACED", actor: incomingOwner, cardId: incomingId, destination, placementKind: "effect" });
        }
      }
      if (operationSucceeded) {
        state = swapFieldStateV2(state, firstId, secondId, entering);
        // Check the final set, so an outgoing UNIQUE does not block its own replacement.
        const conflict = operation.cardIds.some(id => {
          const actor = cardControllerV2(state, id);
          if (actor === null) return false;
          const faceUp = controlledFaceUpCardsV2(state, actor);
          return faceUp.includes(id) && conflictsWithUniqueV2(state, actor, id, faceUp);
        });
        if (conflict) {
          validationIssues.push(uniqueConflict);
          state = beforeSwap;
          events.length = eventOffset;
          operationSucceeded = false;
        }
      }
    } else if (operation.kind === "ADD_MODIFIER") {
      state = {
        ...state,
        // 301.41.a/k: a replacement ends earlier non-continuous adjustments to this stat only.
        modifiers: [...state.modifiers.filter(item => item.id !== operation.modifier.id
          && !(operation.modifier.mode === "replace" && item.targetCardId === operation.modifier.targetCardId
            && item.type === operation.modifier.type && item.duration !== "while_source_present")), operation.modifier],
      };
    } else if (operation.kind === "REMOVE_MODIFIER") {
      state = { ...state, modifiers: state.modifiers.filter((item) => item.id !== operation.modifierId) };
    } else if (operation.kind === "GRANT_KEYWORD") {
      state = {
        ...state,
        keywordGrants: [...(state.keywordGrants ?? []).filter((item) => item.id !== operation.grant.id), operation.grant],
      };
      events.push({ type: "KEYWORD_GRANTED", sourceCardId: operation.grant.sourceCardId, targetCardId: operation.grant.targetCardId, keyword: operation.grant.keyword, grantId: operation.grant.id });
    } else if (operation.kind === "REMOVE_KEYWORD") {
      const grant = (state.keywordGrants ?? []).find((item) => item.id === operation.grantId);
      if (grant && grant.keyword !== "unique") {
        state = { ...state, keywordGrants: (state.keywordGrants ?? []).filter((item) => item.id !== operation.grantId) };
        events.push({ type: "KEYWORD_REMOVED", grantId: operation.grantId, keyword: grant.keyword });
      } else operationSucceeded = false;
    } else if (operation.kind === "ATTACH") {
      const hostIsFaceUp = state.players.some((player) => player.baseCards.includes(operation.hostCardId) || Object.values(player.field).flat().includes(operation.hostCardId));
      if (hostIsFaceUp && !Object.values(state.attachments).flat().includes(operation.hostCardId)) {
        // A former host becoming an attachment is no longer a character (301.25.l).
        const followers = retreatClosureCardIdsV2(state, state.attachments[operation.cardId] ?? []);
        if (followers.length) {
          state = retreatCardsV2(state, followers);
          events.push({ type: "CARDS_RETREATED", reason: "effect", cardIds: followers, followedAttachmentCardIds: followers });
        }
        const selected = new Set([operation.cardId]);
        const players = state.players.map((player) => removeFromAllPlayerZones(player, selected)) as GameStateV2["players"];
        const attachments = Object.fromEntries(
          Object.entries(state.attachments).map(([host, cards]) => [host, cards.filter((id) => id !== operation.cardId)]),
        );
        attachments[operation.hostCardId] = [...(attachments[operation.hostCardId] ?? []), operation.cardId];
        state = { ...state, players, attachments };
        events.push({ type: "CARD_ATTACHED", cardId: operation.cardId, hostCardId: operation.hostCardId, ...(operation.sourceCardId ? { sourceCardId: operation.sourceCardId } : {}) });
      } else operationSucceeded = false;
    } else if (operation.kind === "DETACH") {
      const playerIndex = operation.destination === "hand" || operation.destination === "retreat"
        ? state.cards[operation.cardId]?.owner : cardControllerV2(state, operation.cardId);
      if (playerIndex != null) {
        const attached = Object.values(state.attachments).some((ids) => ids.includes(operation.cardId));
        const fieldDestination = (["vanguard", "flankLeft", "flankRight", "rear"] as const).find((zone) => zone === operation.destination);
        const capacity = operation.destination !== "base" || state.players[playerIndex].baseCards.length + state.players[playerIndex].baseCovered.length < 6;
        const destinationOpen = !fieldDestination || state.players[playerIndex].field[fieldDestination].length === 0;
        if (!attached || !capacity || !destinationOpen || !canMoveByEffect(state, operation.cardId)) {
          operationSucceeded = false;
        } else {
        const player = state.players[playerIndex];
        const destination = operation.destination;
        const nextPlayer: PlayerStateV2 = destination === "base"
          ? { ...player, baseCards: [...player.baseCards, operation.cardId] }
          : fieldDestination
            ? { ...player, field: { ...player.field, [fieldDestination]: [operation.cardId] } }
            : { ...player, [destination]: [...player[destination as "hand" | "retreat"], operation.cardId] };
        const players: GameStateV2["players"] = playerIndex === 0 ? [nextPlayer, state.players[1]] : [state.players[0], nextPlayer];
        const attachments = Object.fromEntries(
          Object.entries(state.attachments).map(([host, cards]) => [host, cards.filter((id) => id !== operation.cardId)]),
        );
        state = { ...state, players, attachments };
        if (destination === "hand" || destination === "retreat") state = resetFieldStateV2(state, new Set([operation.cardId]));
        events.push({ type: "CARD_DETACHED", cardId: operation.cardId, destination: operation.destination });
        }
      } else operationSucceeded = false;
    } else if (operation.kind === "MARK_EFFECT_USED") {
      state = { ...state, usage: { ...state.usage, effectUseKeysThisTurn: [...new Set([...(state.usage.effectUseKeysThisTurn ?? []), operation.key])] } };
      events.push({ type: "EFFECT_USE_MARKED", key: operation.key });
    } else if (operation.kind === "FORBID_SUMMON_PAYMENT") {
      state = { ...state, usage: { ...state.usage, summonPaymentBlockedCardIds: [...new Set([...(state.usage.summonPaymentBlockedCardIds ?? []), operation.cardId])] } };
      events.push({ type: "SUMMON_PAYMENT_FORBIDDEN", cardId: operation.cardId });
    } else if (operation.kind === "FORBID_HIGH_LEVEL_SUMMON_PAYMENT") {
      const blocked: [number | null, number | null] = [...state.usage.minimumSummonPaymentLevelBlockedThisTurn];
      blocked[operation.actor] = blocked[operation.actor] === null ? operation.minimumLevel : Math.min(blocked[operation.actor]!, operation.minimumLevel);
      state = { ...state, usage: { ...state.usage, minimumSummonPaymentLevelBlockedThisTurn: blocked } };
      events.push({ type: "HIGH_LEVEL_SUMMON_PAYMENT_FORBIDDEN", actor: operation.actor, minimumLevel: operation.minimumLevel });
    } else if (operation.kind === "FORBID_MOVE") {
      state = { ...state, usage: { ...state.usage, movementBlockedCardIds: [...new Set([...(state.usage.movementBlockedCardIds ?? []), operation.cardId])] } };
      events.push({ type: "CARD_MOVE_FORBIDDEN", cardId: operation.cardId, ...(operation.sourceCardId ? { sourceCardId: operation.sourceCardId } : {}) });
    } else if (operation.kind === "REORDER_DECK_CARDS") {
      const inspected = new Set(operation.inspectedCardIds);
      const player = state.players[operation.actor];
      const nextPlayer: PlayerStateV2 = { ...player, deck: [...operation.topCardIds, ...player.deck.filter((id) => !inspected.has(id)), ...operation.bottomCardIds] };
      state = { ...state, players: operation.actor === 0 ? [nextPlayer, state.players[1]] : [state.players[0], nextPlayer] };
      events.push({ type: "DECK_CARDS_REORDERED", actor: operation.actor, topCardIds: [...operation.topCardIds], bottomCardIds: [...operation.bottomCardIds], ...(operation.sourceCardId ? { sourceCardId: operation.sourceCardId } : {}) });
    } else if (operation.kind === "GRANT_COPIED_EFFECTS") {
      state = { ...state, effectCopies: [...(state.effectCopies ?? []).filter((item) => item.id !== operation.grant.id), operation.grant] };
      events.push({ type: "CARD_EFFECTS_COPIED", sourceCardId: operation.grant.sourceCardId, targetCardId: operation.grant.targetCardId, copiedFromCardId: operation.grant.copiedFromCardId, copiedCardNo: operation.grant.copiedCardNo, grantId: operation.grant.id });
    } else if (operation.kind === "GRANT_ADDITIONAL_CHARACTER_ATTACK") {
      state = { ...state, usage: { ...state.usage, characterOnlyAdditionalAttackCardIds: [...new Set([...(state.usage.characterOnlyAdditionalAttackCardIds ?? []), operation.cardId])] } };
      events.push({ type: "ADDITIONAL_CHARACTER_ATTACK_GRANTED", cardId: operation.cardId });
    } else if (operation.kind === "REDIRECT_ATTACK_TARGET") {
      const attackerId = state.battle?.attackerId;
      const previousTarget = state.battle?.target;
      if (!attackerId || !previousTarget) operationSucceeded = false;
      else {
        state = {
          ...state,
          battle: { ...state.battle!, target: operation.target, consecutivePasses: 0 },
          usage: operation.target.kind === "character"
            ? { ...state.usage, attackedTargetCardIdsThisTurn: [...(state.usage.attackedTargetCardIdsThisTurn ?? []), operation.target.cardId] }
            : state.usage,
        };
        events.push({ type: "ATTACK_TARGET_REDIRECTED", sourceCardId: operation.sourceCardId, attackerId, previousTarget, target: operation.target });
      }
    } else if (operation.kind === "SKIP_BATTLE_PHASE") {
      state = { ...state, usage: { ...state.usage, battlePhaseSkippedThisTurn: true } };
      events.push({ type: "BATTLE_PHASE_SKIP_MARKED", actor: operation.actor, sourceCardId: operation.sourceCardId });
    } else if (operation.kind === "FORBID_ATTACK") {
      state = { ...state, usage: { ...state.usage, attackBlockedCardIds: [...new Set([...(state.usage.attackBlockedCardIds ?? []), operation.cardId])] } };
      events.push({ type: "CARD_ATTACK_FORBIDDEN", cardId: operation.cardId, ...(operation.sourceCardId ? { sourceCardId: operation.sourceCardId } : {}) });
    }
    // Resolve every unprotected member of a group, but a partial payment
    // cannot unlock an "If you do" clause.
    const partial = "cardIds" in requestedOperation && "cardIds" in operation
      && requestedOperation.cardIds.length !== operation.cardIds.length;
    if (operationSucceeded) events.push(...valueChangeEventsV2(valuesBefore, state, operationSourceCardIdV2(operation), adjustmentOnly));
    const checked = applyStateBasedActionsV2(state, operationSourceCardIdV2(operation),
      operation.kind === "ADD_MODIFIER" && operation.modifier.type === "power" ? operation.modifier.targetCardId : undefined);
    state = checked.state;
    events.push(...checked.events);
    trace.push({
      index,
      kind: operation.kind,
      validationIssues,
      emittedEvents: events.slice(eventOffset).map((event) => event.type),
      gameFinished: state.status === "finished",
      succeeded: operationSucceeded,
      ...(partial && operationSucceeded ? { partial: true } : {}),
    });
    previousSucceeded = operationSucceeded && !partial;
    if (state.status === "finished") break;
  }
  return { state, events, trace };
}
