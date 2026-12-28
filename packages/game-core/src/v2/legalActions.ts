import type { AttackTargetV2, BattleBaseLocationV2, CardInstanceIdV2, GameStateV2, PlayerIndex, FieldZoneV2 } from "./model";
import { allowedCommandTypesV2 } from "./commandPolicy";
import { battleFieldZonesV2 as fieldZones } from "./battleTargetRules";
import { battleBaseDestinations } from "./battleBaseRules";
import { attackTargetsV2, inspectInterceptV2 } from "./battleAdmission";
import { inspectActivationV2 } from "./effects/activation";
import { baseDeploymentIssueV2, createSummonInspectorV2 } from "./summonRules";

export type LegalActionV2 =
  | { type: "DEPLOY_BASE"; cardId: CardInstanceIdV2 }
  | { type: "SUMMON_CHARACTER"; cardId: CardInstanceIdV2; destinations: BattleBaseLocationV2[]; requiresPayment?: boolean }
  | { type: "MOVE_BATTLE_BASE"; cardId: CardInstanceIdV2; from: BattleBaseLocationV2; destinations: BattleBaseLocationV2[] }
  | { type: "ACTIVATE_EFFECT"; sourceCardId: CardInstanceIdV2; effectIds: string[] }
  | { type: "ACTIVATE_KEYWORD"; sourceCardId: CardInstanceIdV2; keyword: "intercept" }
  | { type: "DECLARE_ATTACK"; attackerId: CardInstanceIdV2; targets: AttackTargetV2[] };

// Reuse the visible stats and effect IDs for this projection only. Commands always
// check the authoritative state again. No hidden card data is needed here.
type CandidateCard = { instanceId: string; effectiveLevel: number; effectIds: readonly string[] };
type CandidateZones = Record<"hand" | "baseCards" | "void" | "attached" | "retreat" | "timeline", readonly CandidateCard[]>
  & { field: Record<FieldZoneV2, readonly CandidateCard[]> };

export function projectLegalActions(
  state: GameStateV2,
  actor: PlayerIndex,
  own: CandidateZones,
  availableActions: ReturnType<typeof allowedCommandTypesV2>,
): LegalActionV2[] {
  const available = new Set(availableActions);
  const player = state.players[actor];
  const actions: LegalActionV2[] = [];
  if (state.flow.kind === "ACTION" && state.flow.actor !== actor) return actions;

  if (available.has("DEPLOY_BASE")) {
    for (const cardId of player.hand) {
      if (!baseDeploymentIssueV2(state, actor, cardId)) actions.push({ type: "DEPLOY_BASE", cardId });
    }
  }

  if (available.has("SUMMON_CHARACTER")) {
    const inspect = createSummonInspectorV2(state, actor);
    for (const { instanceId: cardId, effectiveLevel } of own.hand) {
      const admission = inspect(cardId, effectiveLevel);
      if (!admission.ok) continue;
      if (admission.destinations.length) actions.push({
        type: "SUMMON_CHARACTER", cardId, destinations: [...admission.destinations],
        ...(admission.candidates ? { requiresPayment: true } : {}),
      });
    }
  }

  if (available.has("MOVE_BATTLE_BASE")) {
    const sources: Array<{ cardId: string; from: BattleBaseLocationV2 }> = [
      ...player.baseCards.map((cardId) => ({ cardId, from: "base" as const })),
      ...player.baseCovered.map((cardId) => ({ cardId, from: "base" as const })),
      ...fieldZones.flatMap((from) => player.field[from].map((cardId) => ({ cardId, from }))),
    ];
    for (const source of sources) {
      const destinations = battleBaseDestinations(state, actor, source.cardId, "action");
      if (destinations.length) actions.push({ type: "MOVE_BATTLE_BASE", ...source, destinations });
    }
  }

  if (available.has("ACTIVATE_EFFECT")) {
    // Reuse visibleCard's registry lookup. Covered cards are never effect sources.
    const zones = [
      own.hand, own.baseCards, ...fieldZones.map(zone => own.field[zone]),
      own.void, own.attached, own.retreat, own.timeline,
    ];
    for (const cards of zones) {
      for (const { instanceId: sourceCardId, effectIds: candidates } of cards) {
        if (!candidates.length) continue;
        const effectIds = candidates.filter(effectId => inspectActivationV2(state, actor, sourceCardId, effectId).ok);
        if (effectIds.length) actions.push({ type: "ACTIVATE_EFFECT", sourceCardId, effectIds });
      }
    }
  }

  if (available.has("ACTIVATE_KEYWORD")) {
    for (const sourceCardId of fieldZones.flatMap((zone) => player.field[zone])) {
      if (inspectInterceptV2(state, actor, { type: "ACTIVATE_KEYWORD", sourceCardId, keyword: "intercept" }).ok) {
        actions.push({ type: "ACTIVATE_KEYWORD", sourceCardId, keyword: "intercept" });
      }
    }
  }

  if (available.has("DECLARE_ATTACK") && (state.flow.kind === "BATTLE_ATTACK" || state.flow.kind === "BATTLE_TARGET")) {
    const attackerId = state.flow.attackerId;
    const targets = state.battle?.attackerId === attackerId ? attackTargetsV2(state, actor, attackerId) : [];
    if (targets.length) actions.push({ type: "DECLARE_ATTACK", attackerId, targets });
  }

  return actions;
}
