import { catalogContinuousV2, catalogKeywordsV2 } from "../cards/catalogContinuous";
import { continuousValues, type Stat, type ValueTrace } from "./continuousValues";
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
import { zoneCardsV2 } from "../fieldSelectors";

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


function resolveValue(
  state: GameStateV2,
  cardId: CardInstanceIdV2,
  type: ModifierStateV2["type"],
  trace?: ValueTrace,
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
    const paused = modifiers.find(m => m.pausedValueSources)?.pausedValueSources;
    const sink = continuousValues(state, cardId, type, paused, trace);
    catalogContinuousV2(state, cardId, type, (id, stat) => effectiveValueV2(state, id, stat), sink);
    if (type === "range") continuousRangeV2(state, cardId, (id, stat) => effectiveValueV2(state, id, stat), sink);
    if (type === "level") promoContinuousReplacementV2(state, cardId, type, id => effectiveValueV2(state, id, "range"), sink.replace, id => effectiveValueV2(state, id, "level"));
    // Apply "any Power-reductions" to each loss before it meets positive bonuses.
    // Resolve the two continuous lookups lazily; most values have no negative component.
    let multiplier: number | undefined, mitigation: number | undefined;
    const powerLoss = (amount: number) => {
      if (amount <= 0) return 0;
      multiplier ??= promoPowerReductionMultiplierV2(state, cardId);
      mitigation ??= promoPowerReductionMitigationV2(state, cardId, id => effectiveValueV2(state, id, "level"));
      const bonus = state.usage.lossBonuses?.reduce((n, b) => b.targetCardId === cardId ? n + b.amount : n, 0) ?? 0;
      return Math.max(0, amount * multiplier + bonus - mitigation);
    };
    let explicit = base;
    let delta = 0;
    for (const m of modifiers) {
      const value = type === "power" && m.mode !== "replace" && m.value < 0 ? -powerLoss(-m.value) : m.value;
      if (m.duration === "while_source_present") {
        if (isCardEffectSuppressedV2(state, m.sourceCardId)) continue;
        const grant = m.mode === "replace" ? sink.replace : sink.add;
        grant(m.sourceCardId, "modifier/" + m.id, value);
      } else if (m.mode === "replace") explicit = value;
      else delta += value;
    }
    if (type !== "range") {
      starterContinuousDeltaV2(state, cardId, type, (id, valueType) => effectiveValueV2(state, id, valueType), powerLoss, sink.add);
      promoContinuousDeltaV2(state, cardId, type, (id) => effectiveKeywordsV2(state, id).length,
        (id) => effectiveValueV2(state, id, "level"), (id) => effectiveValueV2(state, id, "range"),
        (id) => effectiveValueV2(state, id, "power"), powerLoss, sink.add);
    }
    return Math.max(0, sink.total(explicit) + delta);
  } finally {
    activeEvaluations.delete(evaluationKey);
    if (activeEvaluations.size === 0) effectiveValueEvaluationStackV2.delete(state);
  }
}

export function traceValueV2(state: GameStateV2, id: string, type: Stat, onActiveAddition?: ValueTrace["onActiveAddition"]) {
  const trace: ValueTrace = { replacements: [], additions: [], onActiveAddition };
  resolveValue(state, id, type, trace);
  return trace;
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
    && zoneCardsV2(state, Object.values(state.players[card.owner].field).flat()).some(id => cardHasEffectIdentityV2(state, id, "SD06-013")
      && !isCardEffectSuppressedV2(state, id))) effective.add("counter");
  catalogKeywordsV2(state, cardId, effective, id => effectiveValueV2(state, id, "level"));
  if (state.usage.lostIntercept?.includes(cardId)) effective.delete("intercept");
  return keywordOrder.filter((keyword) => effective.has(keyword));
}
