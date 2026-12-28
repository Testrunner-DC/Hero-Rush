import type {
  AttackTargetV2,
  BattleBaseLocationV2,
  CardInstanceIdV2,
  FlowStateV2,
  GameStateV2,
  PendingDecisionV2,
  PlayerIndex,
  BattleContextV2,
  TurnResponseContextV2,
  FieldZoneV2,
  OfficialKeywordV2,
} from "./model";
import { getEffectForCardInstanceV2, implementedEffectIdsForCardInstanceV2 } from "./effects/registry";
import { effectiveValueV2 } from "./effects/atomicOps";
import { attackOpportunityLimitV2, effectiveKeywordsV2 } from "./effects/keywords";
import { isCardEffectSuppressedV2 } from "./effects/suppression";
import { allowedCommandTypesV2 } from "./commandPolicy";
import { attackDistanceV2, battleFieldZonesV2 as fieldZones } from "./battleTargetRules";
import { battleBaseDestinations, battleBaseRestriction, type BattleBaseRestriction } from "./battleBaseRules";
import { attackTargetsV2, inspectInterceptV2 } from "./battleAdmission";
import { inspectActivationV2 } from "./effects/activation";
import { actionSummonLimitV2, availableSummonDestinationsV2, baseDeploymentIssueV2, createSummonInspectorV2, summonPaymentValueV2 } from "./summonRules";
import { controlledAttachmentsV2 } from "./control";
import { opposingCovers, playerDecision, type PlayerDecisionV2 } from "./decisionVisibility";

export type LegalActionV2 =
  | { type: "DEPLOY_BASE"; cardId: CardInstanceIdV2 }
  | { type: "SUMMON_CHARACTER"; cardId: CardInstanceIdV2; destinations: BattleBaseLocationV2[]; requiresPayment?: boolean }
  | { type: "MOVE_BATTLE_BASE"; cardId: CardInstanceIdV2; from: BattleBaseLocationV2; destinations: BattleBaseLocationV2[] }
  | { type: "ACTIVATE_EFFECT"; sourceCardId: CardInstanceIdV2; effectIds: string[] }
  | { type: "ACTIVATE_KEYWORD"; sourceCardId: CardInstanceIdV2; keyword: "intercept" }
  | { type: "DECLARE_ATTACK"; attackerId: CardInstanceIdV2; targets: AttackTargetV2[] };

export interface VisibleCardV2 {
  instanceId: CardInstanceIdV2;
  definitionId: string;
  level: number;
  range: number;
  power: number;
  effectiveLevel: number;
  effectiveRange: number;
  effectivePower: number;
  keywords: OfficialKeywordV2[];
  /** 当前通过持续条件或效果额外获得、并非卡面直接印刷的能力。 */
  gainedKeywords: OfficialKeywordV2[];
  /** Only on a face-up role for the player choosing a battle/base move. */
  moveRestriction?: BattleBaseRestriction;
  effectIds: string[];
}

export interface CombatPresentationV2 {
  attacker: {
    cardId: CardInstanceIdV2;
    seat: PlayerIndex;
    zone: FieldZoneV2;
    power: number;
    range: number;
  };
  target: {
    kind: "character";
    cardId: CardInstanceIdV2;
    seat: PlayerIndex;
    zone: FieldZoneV2;
    power: number;
  } | {
    kind: "breach";
    seat: PlayerIndex;
    zone: FieldZoneV2;
  } | null;
  distance: number | null;
  priorityPlayer: PlayerIndex | null;
  consecutivePasses: number;
}

export interface PlayerViewV2 {
  name: string;
  deckCount: number;
  rushDeckCount: number;
  handCount: number;
  hand: VisibleCardV2[];
  baseCards: VisibleCardV2[];
  baseCoveredCount: number;
  baseCovered: VisibleCardV2[];
  field: Record<"vanguard" | "flankLeft" | "flankRight" | "rear", VisibleCardV2[]>;
  timeline: VisibleCardV2[];
  retreat: VisibleCardV2[];
  void: VisibleCardV2[];
  attached: VisibleCardV2[];
  attackedCardIds: CardInstanceIdV2[];
  exhaustedCardIds: CardInstanceIdV2[];
}

export interface BattleViewV2 {
  matchId: string;
  rulesetVersion: "1.04";
  engineVersion: string;
  revision: number;
  stateHash: string;
  status: GameStateV2["status"];
  winner: PlayerIndex | null;
  viewer: PlayerIndex;
  firstPlayer: PlayerIndex;
  activePlayer: PlayerIndex;
  turnNumber: number;
  actionUsage: {
    summonsUsed: number;
    summonLimit: number;
    baseDeploymentsUsed: number;
    baseDeploymentLimit: 1;
  };
  flow: FlowStateV2;
  players: [PlayerViewV2, PlayerViewV2];
  pendingDecision: PlayerDecisionV2 | null;
  /** Full card snapshots for hidden-zone choices, exposed only to the decision actor. */
  decisionCards: Array<VisibleCardV2 & {
    paymentValue?: number;
    destinationChoices?: string[];
    partnerChoices?: string[];
    /** Exact selections for conditional costs, with the zone always last. */
    placementOptions?: string[][];
  }>;
  battle: BattleContextV2 | null;
  turnResponse: TurnResponseContextV2 | null;
  attachments: Record<CardInstanceIdV2, CardInstanceIdV2[]>;
  availableActions: string[];
  /** Exact server-authoritative sources and targets for direct board interaction. */
  legalActions: LegalActionV2[];
  combat: CombatPresentationV2 | null;
}

export type ObserverViewpointV2 = "public" | "referee" | "admin";

export interface ObserverBattleViewV2 extends Omit<BattleViewV2, "viewer" | "flow" | "pendingDecision"> {
  viewer: ObserverViewpointV2;
  flow: FlowStateV2 | { kind: string };
  pendingDecision: PendingDecisionV2 | null;
}

const summonDestinations: BattleBaseLocationV2[] = ["base", ...fieldZones];

function projectLegalActions(
  state: GameStateV2,
  actor: PlayerIndex,
  own: PlayerViewV2,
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
    const open = availableSummonDestinationsV2(state, actor);
    for (const { instanceId: cardId, effectiveLevel } of own.hand) {
      const admission = inspect(cardId, effectiveLevel);
      if (!admission.ok) continue;
      // Admission is per card. Payment defers the choice of slot until after retreat,
      // so the initial action must still advertise every potential destination.
      if (admission.candidates) {
        actions.push({ type: "SUMMON_CHARACTER", cardId, destinations: [...summonDestinations], requiresPayment: true });
      } else if (open.length) {
        actions.push({ type: "SUMMON_CHARACTER", cardId, destinations: [...open] });
      }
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

function visibleCard(state: GameStateV2, id: CardInstanceIdV2): VisibleCardV2 {
  const card = state.cards[id];
  if (!card) throw new Error(`无法投影未知卡牌实体：${id}`);
  const keywords = effectiveKeywordsV2(state, id);
  const printedKeywords = new Set(card.printedKeywords ?? []);
  return {
    instanceId: id,
    definitionId: card.definitionId,
    level: card.level,
    range: card.range,
    power: card.power,
    effectiveLevel: effectiveValueV2(state, id, "level"),
    effectiveRange: effectiveValueV2(state, id, "range"),
    effectivePower: effectiveValueV2(state, id, "power"),
    keywords,
    gainedKeywords: keywords.filter((keyword) => !printedKeywords.has(keyword)),
    effectIds: isCardEffectSuppressedV2(state, id) ? [] : implementedEffectIdsForCardInstanceV2(state, id),
  };
}

function locateFieldCard(state: GameStateV2, seat: PlayerIndex, cardId: CardInstanceIdV2): FieldZoneV2 | null {
  return fieldZones.find((zone) => state.players[seat].field[zone].includes(cardId)) ?? null;
}

function projectCombat(state: GameStateV2): CombatPresentationV2 | null {
  const attackerId = state.battle?.attackerId
    ?? ((state.flow.kind === "BATTLE_ATTACK" || state.flow.kind === "BATTLE_TARGET") ? state.flow.attackerId : null);
  if (!attackerId) return null;
  const attackerSeat = state.activePlayer;
  const attackerZone = locateFieldCard(state, attackerSeat, attackerId);
  if (!attackerZone) return null;
  const defender: PlayerIndex = attackerSeat === 0 ? 1 : 0;
  const battleTarget = state.battle?.target ?? null;
  const target = battleTarget?.kind === "character"
    ? (() => {
        const zone = locateFieldCard(state, defender, battleTarget.cardId);
        return zone ? {
          kind: "character" as const,
          cardId: battleTarget.cardId,
          seat: defender,
          zone,
          power: effectiveValueV2(state, battleTarget.cardId, "power"),
        } : null;
      })()
    : battleTarget?.kind === "breach"
      ? { kind: "breach" as const, seat: defender, zone: battleTarget.zone }
      : null;
  return {
    attacker: {
      cardId: attackerId,
      seat: attackerSeat,
      zone: attackerZone,
      power: effectiveValueV2(state, attackerId, "power"),
      range: effectiveValueV2(state, attackerId, "range"),
    },
    target,
    distance: target ? attackDistanceV2(state, attackerSeat, attackerId, attackerZone, target, target.zone) : null,
    priorityPlayer: state.battle?.priorityPlayer ?? null,
    consecutivePasses: state.battle?.consecutivePasses ?? 0,
  };
}

function projectPlayer(
  state: GameStateV2,
  seat: PlayerIndex,
  viewer: PlayerIndex,
): PlayerViewV2 {
  const player = state.players[seat];
  const ownView = seat === viewer;
  const map = (ids: CardInstanceIdV2[]) => ids.map((id) => visibleCard(state, id));
  const attackUses = state.usage.attackedCardIdsByPlayer?.[seat] ?? [];
  const battleUses = state.battle?.attackedCardIds ?? [];
  const exhaustedUses = seat === state.activePlayer && state.battle ? battleUses : attackUses;
  const exhaustedCardIds = fieldZones
    .flatMap((zone) => player.field[zone])
    .filter((id) => seat === state.activePlayer && state.battle
      ? exhaustedUses.filter((usedId) => usedId === id).length >= attackOpportunityLimitV2(state, id)
      : exhaustedUses.includes(id));
  return {
    name: player.name,
    deckCount: player.deck.length,
    rushDeckCount: player.rushDeck.length,
    handCount: player.hand.length,
    hand: ownView ? map(player.hand) : [],
    baseCards: map(player.baseCards),
    baseCoveredCount: player.baseCovered.length,
    baseCovered: ownView ? map(player.baseCovered) : [],
    field: {
      vanguard: map(player.field.vanguard),
      flankLeft: map(player.field.flankLeft),
      flankRight: map(player.field.flankRight),
      rear: map(player.field.rear),
    },
    timeline: map(player.timeline),
    retreat: map(player.retreat),
    void: map(player.void),
    attached: map(controlledAttachmentsV2(state, seat)),
    attackedCardIds: [...attackUses],
    exhaustedCardIds,
  };
}

/** Only the decision owner receives these hints. They are never written to the game state. */
function projectDecisionCards(state: GameStateV2, decision: PendingDecisionV2): BattleViewV2["decisionCards"] {
  const hidden = opposingCovers(state, decision.actor);
  const cards = decision.choices.filter(id => Boolean(state.cards[id]) && !hidden.includes(id)).map(id => visibleCard(state, id));
  if (decision.kind === "SUMMON_PAYMENT") {
    return cards.map(card => ({ ...card, paymentValue: summonPaymentValueV2(state, decision.actor, card.instanceId) }));
  }
  // Use the same pure predicate as ANSWER_DECISION. Variable mixed decisions
  // require an explicit strategy, since the number of choices cannot tell us their roles.
  if (decision.kind !== "EFFECT_TARGETS") return cards;
  const cardPair = decision.min === 2 && decision.max === 2 && cards.length === decision.choices.length;
  if (!cardPair && decision.choiceKind !== "mixed") return cards;
  const optionalPlacement = decision.min === 1 && decision.max === 3;
  const resume = decision.continuation;
  const effect = resume.kind === "RESUME_TRIGGER_EFFECT_TARGETS" ? resume.effect : resume;
  const definition = getEffectForCardInstanceV2(state, effect.sourceCardId, effect.effectId);
  if (optionalPlacement && definition?.destinationHint !== "cost-hand-zone") return cards;
  const validate = definition?.validateTargets;
  if (!validate) return cards;
  const zones = decision.choices.filter(id => id.startsWith("zone:"));
  const context = resume.kind === "RESUME_TRIGGER_EFFECT_TARGETS" ? { triggerEvent: resume.effect.triggerEvent } : undefined;
  const controller = resume.kind === "RESUME_TRIGGER_EFFECT_TARGETS" ? resume.effect.controller : decision.actor;
  const accepts = (ids: string[]) => !validate(state, controller, effect.sourceCardId, ids, context);
  if (cardPair) return cards.map(card => ({
    ...card, partnerChoices: decision.choices.filter(id => id !== card.instanceId && accepts([card.instanceId, id])),
  }));
  if (!zones.length) return cards;
  if (definition.destinationHint === "cost-target-zone") {
    // Bounded by four costs, four opposing characters and four zones.
    const options: string[][] = [];
    for (const cost of cards) {
      if (!fieldZones.some(zone => state.players[controller].field[zone].includes(cost.instanceId))) continue;
      for (const zone of zones) {
        const ids = [cost.instanceId, zone];
        if (accepts(ids)) options.push(ids);
        else for (const target of cards) {
          const triple = [cost.instanceId, target.instanceId, zone];
          if (accepts(triple)) options.push(triple);
        }
      }
    }
    return cards.map(card => ({ ...card, placementOptions: options.filter(option => option[0] === card.instanceId) }));
  }
  if (!optionalPlacement && (decision.min !== 2 || decision.max !== 2)) return cards;
  if (!optionalPlacement) return cards.map(card => ({
    ...card, destinationChoices: zones.filter(zone => accepts([card.instanceId, zone])),
  }));

  // By contract any offered non-payment hand card represents the whole group.
  // Validate each cost/zone once, without enumerating all hand combinations.
  const payable = new Set(cards.filter(card => accepts([card.instanceId])).map(card => card.instanceId));
  const hand = cards.find(card => !payable.has(card.instanceId) && state.players[decision.actor].hand.includes(card.instanceId));
  if (!payable.size || !hand) return cards;
  return cards.map(card => payable.has(card.instanceId) ? {
    ...card, destinationChoices: zones.filter(zone => accepts([card.instanceId, hand.instanceId, zone])),
  } : card);
}

// Observers must never build a player's private decision or inspect their legal actions.
function sharedViewV2(state: GameStateV2, stateHash: string) {
  const battle = structuredClone(state.battle);
  if (battle) {
    delete battle.departedAttackerId;
    delete battle.pendingComboCardId;
  }
  return {
    matchId: state.match.matchId,
    rulesetVersion: state.match.rulesetVersion,
    engineVersion: state.match.engineVersion,
    revision: state.revision,
    stateHash,
    status: state.status,
    winner: state.winner,
    firstPlayer: state.firstPlayer,
    activePlayer: state.activePlayer,
    turnNumber: state.turnNumber,
    actionUsage: {
      summonsUsed: state.usage.summonsThisTurn[state.activePlayer],
      summonLimit: actionSummonLimitV2(state, state.activePlayer),
      baseDeploymentsUsed: state.usage.baseDeployedThisTurn ? 1 : 0,
      baseDeploymentLimit: 1 as const,
    },
    battle,
    turnResponse: structuredClone(state.turnResponse),
    attachments: structuredClone(state.attachments),
    combat: projectCombat(state),
  };
}

export function projectBattleViewV2(
  state: GameStateV2,
  viewer: PlayerIndex,
  stateHash: string,
): BattleViewV2 {
  return projectPlayableView(state, viewer, stateHash, [projectPlayer(state, 0, viewer), projectPlayer(state, 1, viewer)]);
}

/** Only the one-owner practice room can see both hands and play for either seat. */
export function projectSandboxBattleViewV2(state: GameStateV2, stateHash: string): BattleViewV2 {
  const priority = state.flow.kind === "BATTLE_RESPONSE" || state.flow.kind === "TURN_RESPONSE"
    ? state.flow.priority : undefined;
  const actor = state.decision?.actor ?? priority ?? state.flow.actor ?? state.activePlayer;
  return projectPlayableView(state, actor, stateHash, [projectPlayer(state, 0, 0), projectPlayer(state, 1, 1)]);
}

function projectPlayableView(
  state: GameStateV2, viewer: PlayerIndex, stateHash: string, players: BattleViewV2["players"],
): BattleViewV2 {
  const ownsDecision = state.decision?.actor === viewer;
  const availableActions = allowedCommandTypesV2(state, viewer);
  const decision = state.decision;
  if (ownsDecision && decision?.kind === "EFFECT_TARGETS" && decision.choiceKind === "mixed") {
    const resume = decision.continuation;
    const effect = resume.kind === "RESUME_TRIGGER_EFFECT_TARGETS" ? resume.effect : resume;
    const definition = getEffectForCardInstanceV2(state, effect.sourceCardId, effect.effectId);
    if (definition?.destinationHint === "battle-base") {
      const side = players[viewer];
      for (const card of [...Object.values(side.field).flat(), ...side.baseCards]) {
        if (decision.choices.includes(card.instanceId)) continue;
        const reason = battleBaseRestriction(state, viewer, card.instanceId);
        if (reason) card.moveRestriction = reason;
      }
    }
  }
  return {
    ...sharedViewV2(state, stateHash),
    viewer,
    flow: state.flow,
    players,
    pendingDecision: ownsDecision && state.decision ? playerDecision(state, state.decision) : null,
    decisionCards: ownsDecision && state.decision ? projectDecisionCards(state, state.decision) : [],
    availableActions,
    legalActions: projectLegalActions(state, viewer, players[viewer], availableActions),
  };
}

export function projectObserverBattleViewV2(
  state: GameStateV2,
  viewer: ObserverViewpointV2,
  stateHash: string,
): ObserverBattleViewV2 {
  const privileged = viewer === "referee" || viewer === "admin";
  const hiddenViewer = (seat: PlayerIndex): PlayerIndex => seat === 0 ? 1 : 0;
  return {
    ...sharedViewV2(state, stateHash),
    viewer,
    flow: privileged ? structuredClone(state.flow) : { kind: state.flow.kind },
    players: [
      projectPlayer(state, 0, privileged ? 0 : hiddenViewer(0)),
      projectPlayer(state, 1, privileged ? 1 : hiddenViewer(1)),
    ],
    pendingDecision: privileged ? structuredClone(state.decision) : null,
    decisionCards: privileged && state.decision
      ? state.decision.choices.filter((id) => Boolean(state.cards[id])).map((id) => visibleCard(state, id))
      : [],
    availableActions: [],
    legalActions: [],
  };
}
