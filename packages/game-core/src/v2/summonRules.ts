import { commandRejectionV2 } from "./commandPolicy";
import { controlledFaceUpCardsV2 } from "./control";
import { promoSummonPaymentForbiddenV2 } from "./cards/promoContinuous";
import { conflictsWithUniqueV2, hasKeywordV2 } from "./effects/keywords";
import { cardHasEffectIdentityV2 } from "./effects/copying";
import { isCardEffectSuppressedV2 } from "./effects/suppression";
import { battleFieldZonesV2 } from "./battleTargetRules";
import { effectiveValueV2 } from "./effects/effectiveValues";
import type { BattleBaseLocationV2, GameStateV2, PlayerIndex } from "./model";

export function summonRequiresPaymentV2(effectiveLevel: number): boolean {
  return effectiveLevel >= 4;
}

export function summonPaymentValueV2(state: GameStateV2, actor: PlayerIndex, cardId: string): number {
  return state.players[actor].baseCovered.includes(cardId) ? 1 : effectiveValueV2(state, cardId, "level");
}

export function actionSummonLimitV2(state: GameStateV2, actor: PlayerIndex): number {
  return actor === state.firstPlayer && state.turnNumber === 1 ? 1 : 3;
}

/** Direct summons use the current board. Paid summons use the board after retreat. */
export function availableSummonDestinationsV2(state: GameStateV2, actor: PlayerIndex): BattleBaseLocationV2[] {
  const player = state.players[actor];
  return [
    ...(player.baseCards.length + player.baseCovered.length < 6 ? ["base" as const] : []),
    ...battleFieldZonesV2.filter((zone) => player.field[zone].length === 0),
  ];
}

export function baseDeploymentIssueV2(state: GameStateV2, actor: PlayerIndex, cardId: string) {
  const player = state.players[actor];
  if (state.usage.baseDeployedThisTurn) return commandRejectionV2("LIMIT_REACHED", "本回合已经进行过基地部署");
  if (!player.hand.includes(cardId)) return commandRejectionV2("INVALID_SOURCE", "基地部署卡牌不在手牌中");
  if (player.baseCards.length + player.baseCovered.length >= 6) return commandRejectionV2("INVALID_TARGET", "基地区已满");
  if (player.deck.length === 0) return commandRejectionV2("DECK_EMPTY", "主卡组为空，无法完成基地部署抽卡");
  return null;
}

function paymentCandidatesV2(state: GameStateV2, actor: PlayerIndex): string[] {
  const player = state.players[actor];
  const level = (id: string) => summonPaymentValueV2(state, actor, id);
  const blockSix = controlledFaceUpCardsV2(state, actor === 0 ? 1 : 0)
    .some(id => cardHasEffectIdentityV2(state, id, "BP02-086") && !isCardEffectSuppressedV2(state, id));
  const blockedAt = state.usage.minimumSummonPaymentLevelBlockedThisTurn[actor];
  return [
    ...player.baseCards,
    ...player.baseCovered,
    ...player.field.vanguard,
    ...player.field.flankLeft,
    ...player.field.flankRight,
    ...player.field.rear,
  ].filter(id => !(state.usage.summonPaymentBlockedCardIds ?? []).includes(id)
    && !promoSummonPaymentForbiddenV2(state, id, level)
    && (!blockSix || level(id) !== 6)
    && (blockedAt === null || level(id) < blockedAt));
}

export function paymentLevelV2(state: GameStateV2, actor: PlayerIndex, cardIds: readonly string[]): number {
  return cardIds.reduce((sum, id) => sum + summonPaymentValueV2(state, actor, id), 0);
}

// A card contributes at most once. The board has at most ten payment cards.
// Compute sums lazily once per projection, never cache them across revisions.
function reachableLevels(state: GameStateV2, actor: PlayerIndex, candidates: readonly string[]) {
  const reachable = new Set([0]);
  for (const id of candidates) {
    const level = summonPaymentValueV2(state, actor, id);
    for (const sum of [...reachable]) reachable.add(sum + level);
  }
  return reachable;
}

const allSummonSlots: readonly BattleBaseLocationV2[] = ["base", ...battleFieldZonesV2];

export function createSummonInspectorV2(state: GameStateV2, actor: PlayerIndex) {
  const player = state.players[actor];
  const controlled = controlledFaceUpCardsV2(state, actor);
  let open: BattleBaseLocationV2[] | undefined;
  let payment: { candidates: string[]; levels: Set<number> } | undefined;

  return function inspect(cardId: string, visibleLevel?: number) {
    const summonKind = state.flow.kind === "BATTLE_RESPONSE" ? "battle_response" as const
      : state.flow.kind === "TURN_RESPONSE" ? "turn_response" as const : "action" as const;
    if (state.flow.kind === "BATTLE_RESPONSE") {
      if (!state.battle || state.battle.priorityPlayer !== actor || state.flow.priority !== actor) {
        return commandRejectionV2("WRONG_ACTOR", "当前不由该玩家持有战斗应对优先权");
      }
      if (state.battle.responseSummoned[actor]) {
        return commandRejectionV2("LIMIT_REACHED", "该玩家本战斗阶段已进行过应对号召");
      }
    } else if (state.flow.kind === "TURN_RESPONSE") {
      if (!state.turnResponse || state.turnResponse.priorityPlayer !== actor || state.flow.priority !== actor) {
        return commandRejectionV2("WRONG_ACTOR", "当前不由该玩家持有回合应对优先权");
      }
      if (state.turnResponse.responseSummoned[actor]) {
        return commandRejectionV2("LIMIT_REACHED", "该玩家本回合应对已进行过应对号召");
      }
    }
    if (!player.hand.includes(cardId)) return commandRejectionV2("INVALID_SOURCE", "号召卡牌不在手牌中");
    const card = state.cards[cardId];
    if (!card || card.deckKind !== "main") return commandRejectionV2("INVALID_SOURCE", "只能号召角色卡");
    if ((cardHasEffectIdentityV2(state, cardId, "SD05-012") || cardHasEffectIdentityV2(state, cardId, "PB02-004")) && !isCardEffectSuppressedV2(state, cardId)) {
      return commandRejectionV2("EFFECT_NOT_AVAILABLE", "此卡在手牌中不能被号召");
    }
    if (summonKind !== "action" && !hasKeywordV2(state, cardId, "counter")) {
      return commandRejectionV2("EFFECT_NOT_AVAILABLE", "该手牌角色不具备【应对】，不能进行应对号召");
    }
    if (conflictsWithUniqueV2(state, actor, cardId, controlled)) {
      return commandRejectionV2("LIMIT_REACHED", "己方场上已经存在同名【唯一】卡牌");
    }
    if (summonKind === "action" && state.usage.summonsThisTurn[actor] >= actionSummonLimitV2(state, actor)) {
      return commandRejectionV2("LIMIT_REACHED", "本回合行动号召次数已用完");
    }
    const summonLevel = visibleLevel ?? effectiveValueV2(state, cardId, "level");
    if (!summonRequiresPaymentV2(summonLevel)) {
      open ??= availableSummonDestinationsV2(state, actor);
      return { ok: true, summonKind, summonLevel, candidates: null, destinations: open } as const;
    }
    if (!payment) {
      const candidates = paymentCandidatesV2(state, actor);
      payment = { candidates, levels: reachableLevels(state, actor, candidates) };
    }
    if (!payment.levels.has(summonLevel)) {
      return commandRejectionV2("COST_MISMATCH", "己方场上没有可精确支付该 Lv 的撤退组合");
    }
    // 301.43: a payment can free any occupied slot. Recheck after the retreat.
    return { ok: true, summonKind, summonLevel, candidates: payment.candidates, destinations: allSummonSlots } as const;
  };
}
