import type { CardInstanceIdV2, GameStateV2, ModifierStateV2, OfficialKeywordV2 } from "../model";
import { continuousRangeV2 } from "../cards/continuousRange";
import { starterContinuousDeltaV2, starterContinuousKeywordsV2 } from "../cards/starterContinuous";
import {
  promoContinuousDeltaV2, promoContinuousKeywordsV2, promoContinuousReplacementV2,
  promoPowerReductionMitigationV2, promoPowerReductionMultiplierV2,
} from "../cards/promoContinuous";
import { isCardEffectSuppressedV2 } from "./suppression";
import { cardHasEffectIdentityV2 } from "./copying";
import { keywordOrder } from "./keywordCatalog";

// Level can grant a keyword and keyword count can affect power. Both queries
// share the same recursion guard and never execute operations on the state.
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
  return resolveValue(state, cardId, type);
}

type RangeScan = { sources: Set<string>; hasReplacement: boolean };

function resolveValue(
  state: GameStateV2,
  cardId: CardInstanceIdV2,
  type: ModifierStateV2["type"],
  scan?: RangeScan,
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
    if (type === "range") {
      const paused = modifiers.find(m => m.pausedRangeSources)?.pausedRangeSources;
      const live = continuousRangeV2(state, cardId, (id, stat) => effectiveValueV2(state, id, stat), paused, scan?.sources);
      if (scan) scan.hasReplacement = live.replacement !== null;
      let range = (live.replacement ?? explicitReplacement) + live.delta;
      for (const modifier of modifiers) {
        if (modifier.mode === "replace") continue;
        if (modifier.duration === "while_source_present") {
          const key = "modifier/" + modifier.id;
          scan?.sources.add(key);
          if (paused?.includes(key) || (live.replacement !== null && state.rangeOrders?.[cardId]?.paused.includes(key))) continue;
        }
        range += modifier.value;
      }
      return Math.max(0, range);
    }
    const replaced = promoContinuousReplacementV2(state, cardId, type, (id) => effectiveValueV2(state, id, "range"))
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

export function activeRangeSources(state: GameStateV2, id: string) {
  const scan = { sources: new Set<string>(), hasReplacement: false };
  resolveValue(state, id, "range", scan);
  return scan;
}

function continuousSourcePresentV2(state: GameStateV2, sourceCardId: CardInstanceIdV2): boolean {
  return state.players.some((player) => (
    player.baseCards.includes(sourceCardId)
    || Object.values(player.field).some((cards) => cards.includes(sourceCardId))
  )) || Object.values(state.attachments).some((cards) => cards.includes(sourceCardId));
}

export function effectiveKeywordsV2(state: GameStateV2, cardId: CardInstanceIdV2): OfficialKeywordV2[] {
  const printed = state.cards[cardId]?.printedKeywords ?? [];
  const granted = (state.keywordGrants ?? [])
    .filter((grant) => grant.targetCardId === cardId)
    .filter((grant) => grant.duration !== "while_source_present" || continuousSourcePresentV2(state, grant.sourceCardId))
    .map((grant) => grant.keyword);
  const copiedPrinted = (state.effectCopies ?? [])
    .filter((copy) => copy.targetCardId === cardId)
    .flatMap((copy) => state.cards[copy.copiedFromCardId]?.printedKeywords ?? []);
  // 301.33.a also suppresses abilities granted after the effect started.
  // 305.6 keeps UNIQUE even if the card loses its other abilities.
  if (isCardEffectSuppressedV2(state, cardId)) {
    return printed.includes("unique") || copiedPrinted.includes("unique") || granted.includes("unique") ? ["unique"] : [];
  }
  const effective = new Set<OfficialKeywordV2>([...printed, ...copiedPrinted, ...granted, ...starterContinuousKeywordsV2(state, cardId), ...promoContinuousKeywordsV2(state, cardId, id => effectiveValueV2(state, id, "level"))]);
  const card = state.cards[cardId];
  if (card && state.activePlayer !== card.owner && state.players[card.owner].hand.includes(cardId)
    && card.features.some(feature => feature.includes("黑暗教团")) && effectiveValueV2(state, cardId, "level") === 4
    && Object.values(state.players[card.owner].field).some(([id]) => id && cardHasEffectIdentityV2(state, id, "SD06-013")
      && !isCardEffectSuppressedV2(state, id))) effective.add("counter");
  return keywordOrder.filter((keyword) => effective.has(keyword));
}
