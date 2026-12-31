import type { AtomicOperationV2, GameEventV2, GameStateV2, PlayerIndex } from "../model";
import { effectNumberV2 } from "../cards/reprints";
import { effectCardNosForInstanceV2 } from "./copying";

export interface EffectContextV2 {
  triggerEvent?: GameEventV2;
}

export interface EffectSemanticContractV2 {
  condition?: string;
  cost?: string;
  target?: string;
  resolution?: string;
  duration?: string;
  visibility?: string;
}

export interface EffectDefinitionV2 {
  cardNo: string;
  effectId: string;
  label?: string;
  ruleRefs?: string[];
  activation?: "action" | "response";
  trigger?: GameEventV2["type"];
  /** 被攻击时: also check new targets of the same attack (301.51 / R-032). */
  onAttackTarget?: true;
  /** 【战区】触发且后续结算依赖此卡仍结附于同一角色。 */
  requiresBattleHost?: true;
  /** Other events that represent the same printed timing (e.g. entering RETREAT). */
  additionalTriggers?: readonly GameEventV2["type"][];
  sourceZones?: Array<"hand" | "field" | "base" | "retreat" | "void" | "timeline" | "attachment">;
  optional?: boolean;
  /** A later step of the same printed effect, before any derived triggers (304.1.h). */
  continuation?: true;
  /** The preceding part of this printed clause. Presentation only, never a scheduling priority. */
  follows?: string;
  /** Who answers this effect's targeting prompt; effect operations still resolve for the source controller. */
  targetingActor?: "controller" | "opponent";
  /** The choice only supplies information, e.g. copying a printed value. */
  referenceOnly?: boolean;
  /** Resolve the initial operations even when immunity removes every optional follow-up target. */
  allowNoTargets?: boolean;
  /** 304.1.l: reconsider a mandatory hand requirement even when initially empty. */
  mandatoryHandCheck?: true;
  /** Select the projection strategy explicitly. Movement and placement can both be card/zone pairs. */
  destinationHint?: "cost-hand-zone" | "battle-base" | "cost-target-zone" | "distinct-names-zone" | "reveal-zone" | "discard-count-zone";
  usage?: "turn_once";
  /** 可逐项替换默认描述；未声明的维度会在能力报告中标记为 derived/embedded。 */
  contract?: EffectSemanticContractV2;
  eventFilter?: (state: GameStateV2, actor: PlayerIndex, sourceCardId: string, context: EffectContextV2) => boolean;
  condition?: (state: GameStateV2, actor: PlayerIndex, sourceCardId: string, context?: EffectContextV2) => boolean;
  targeting?: (state: GameStateV2, actor: PlayerIndex, sourceCardId: string, context?: EffectContextV2) => {
    choices: string[];
    min: number;
    max: number;
    prompt: string;
    choiceKind?: "card" | "field_location" | "mixed" | "deck_reorder";
  };
  canActivate?: (state: GameStateV2, actor: PlayerIndex, sourceCardId: string) => boolean;
  validateTargets?: (state: GameStateV2, actor: PlayerIndex, sourceCardId: string, targetCardIds: readonly string[], context?: EffectContextV2) => string | null;
  buildOperations: (state: GameStateV2, actor: PlayerIndex, sourceCardId: string, targetCardIds: readonly string[], context?: EffectContextV2) => AtomicOperationV2[];
}

export interface EffectRegistryRecordV2 {
  identity: string;
  cardNo: string;
  effectId: string;
  label: string;
  activation: EffectDefinitionV2["activation"] | null;
  trigger: GameEventV2["type"] | null;
  additionalTriggers?: readonly GameEventV2["type"][];
  sourceZones: string[];
  optional: boolean;
  usage: "turn_once" | null;
  ruleRefs: string[];
  targetingActor: "controller" | "opponent";
  requiresTargeting: boolean;
  hasCondition: boolean;
  hasEventFilter: boolean;
  hasActivationGuard: boolean;
  resolution: "atomic-operations";
  visibility: "public-event";
  semanticContract: {
    condition: string;
    cost: string;
    target: string;
    resolution: string;
    duration: string;
    visibility: string;
    sources: Record<keyof EffectSemanticContractV2, "declared" | "derived" | "embedded">;
  };
}

const definitions = new Map<string, EffectDefinitionV2>();

// Rebuild lazily after registration so replacing an identity keeps its original
// position in the Map. Registry order is observable in trigger IDs and replays.
function buildIndex() {
  const triggers = new Map<GameEventV2["type"], Map<string, EffectDefinitionV2[]>>();
  const activations = new Map<string, string[]>();
  const positions = new Map<EffectDefinitionV2, number>();
  for (const definition of definitions.values()) {
    const { trigger, cardNo, effectId } = definition;
    if (trigger) {
      positions.set(definition, positions.size);
      for (const timing of new Set([trigger, ...definition.additionalTriggers ?? []])) {
        const byCard = triggers.get(timing) ?? new Map<string, EffectDefinitionV2[]>();
        if (!triggers.has(timing)) triggers.set(timing, byCard);
        const matching = byCard.get(cardNo);
        if (matching) matching.push(definition);
        else byCard.set(cardNo, [definition]);
      }
    }
    if (definition.activation) {
      const ids = activations.get(cardNo);
      if (ids) ids.push(effectId);
      else activations.set(cardNo, [effectId]);
    }
  }
  for (const ids of activations.values()) ids.sort();
  return { triggers, activations, positions };
}

let index: ReturnType<typeof buildIndex> | undefined;
function effectIndex() {
  return index ??= buildIndex();
}

/** Copied triggers share the source instance and preserve global registration order. */
export function triggerLookupV2(state: GameStateV2, trigger: GameEventV2["type"]) {
  const { triggers, positions } = effectIndex();
  const byCard = triggers.get(trigger);
  if (!byCard) return null;
  if (!state.effectCopies?.length) return (id: string) => byCard.get(effectNumberV2(state.cards[id].cardNo));
  const copied = new Set(state.effectCopies.map(copy => copy.targetCardId));
  return (id: string) => {
    if (!copied.has(id)) return byCard.get(effectNumberV2(state.cards[id].cardNo));
    const identities = effectCardNosForInstanceV2(state, id);
    return identities.flatMap(no => byCard.get(no) ?? []).sort((a, b) => positions.get(a)! - positions.get(b)!);
  };
}

function key(cardNo: string, effectId: string): string {
  return `${cardNo}:${effectId}`;
}

export function registerEffectV2(definition: EffectDefinitionV2): void {
  definitions.set(key(definition.cardNo, definition.effectId), definition);
  index = undefined;
}

export function getEffectV2(cardNo: string, effectId: string): EffectDefinitionV2 | null {
  return definitions.get(key(effectNumberV2(cardNo), effectId)) ?? null;
}

export function getEffectForCardInstanceV2(state: GameStateV2, cardId: string, effectId: string): EffectDefinitionV2 | null {
  for (const cardNo of effectCardNosForInstanceV2(state, cardId)) {
    const definition = getEffectV2(cardNo, effectId);
    if (definition) return definition;
  }
  return null;
}

export function implementedEffectIdsForCardInstanceV2(state: GameStateV2, cardId: string): string[] {
  if (!state.effectCopies?.length) return implementedEffectIdsForCardV2(state.cards[cardId]?.cardNo);
  const ids = effectCardNosForInstanceV2(state, cardId).flatMap(implementedEffectIdsForCardV2);
  return [...new Set(ids)].sort();
}

export function implementedCardNosV2(): string[] {
  return [...new Set([...definitions.values()].map((definition) => definition.cardNo))].sort();
}

export function implementedEffectDefinitionsV2(): EffectDefinitionV2[] {
  return [...definitions.values()];
}

/** Serializable administration/sandbox view; executable callbacks never leave the server. */
export function effectRegistrySnapshotV2(): EffectRegistryRecordV2[] {
  return [...definitions.values()].map((definition): EffectRegistryRecordV2 => ({
    identity: key(definition.cardNo, definition.effectId),
    cardNo: definition.cardNo,
    effectId: definition.effectId,
    label: definition.label ?? definition.effectId,
    activation: definition.activation ?? null,
    trigger: definition.trigger ?? null,
    ...(definition.additionalTriggers ? { additionalTriggers: definition.additionalTriggers } : {}),
    sourceZones: [...(definition.sourceZones ?? [])],
    optional: definition.optional ?? false,
    usage: definition.usage ?? null,
    ruleRefs: [...(definition.ruleRefs ?? [])],
    targetingActor: definition.targetingActor ?? "controller",
    requiresTargeting: Boolean(definition.targeting),
    hasCondition: Boolean(definition.condition),
    hasEventFilter: Boolean(definition.eventFilter),
    hasActivationGuard: Boolean(definition.canActivate),
    resolution: "atomic-operations" as const,
    visibility: "public-event" as const,
    semanticContract: {
      condition: definition.contract?.condition
        ?? (definition.condition || definition.eventFilter || definition.canActivate ? "explicit-runtime-guard" : "flow-and-source-zone"),
      cost: definition.contract?.cost ?? "embedded-in-resolution",
      target: definition.contract?.target
        ?? (definition.targeting ? `explicit:${definition.targetingActor ?? "controller"}` : "none-or-embedded"),
      resolution: definition.contract?.resolution ?? "atomic-operations",
      duration: definition.contract?.duration
        ?? (definition.usage === "turn_once" ? "turn-once-usage" : "operation-defined"),
      visibility: definition.contract?.visibility ?? "public-event",
      sources: {
        condition: definition.contract?.condition ? "declared" : "derived",
        cost: definition.contract?.cost ? "declared" : "embedded",
        target: definition.contract?.target ? "declared" : definition.targeting ? "derived" : "embedded",
        resolution: definition.contract?.resolution ? "declared" : "derived",
        duration: definition.contract?.duration ? "declared" : definition.usage === "turn_once" ? "derived" : "embedded",
        visibility: definition.contract?.visibility ? "declared" : "derived",
      },
    },
  })).sort((left, right) => left.cardNo.localeCompare(right.cardNo) || left.effectId.localeCompare(right.effectId));
}

export function implementedEffectIdsForCardV2(cardNo: string): string[] {
  return effectIndex().activations.get(effectNumberV2(cardNo))?.slice() ?? [];
}

export function clearEffectRegistryForTestsV2(): void {
  definitions.clear();
  index = undefined;
}
