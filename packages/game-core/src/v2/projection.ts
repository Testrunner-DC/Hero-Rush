import type {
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
import { cardsInBase } from "./effects/baseCards";
import type { ModifierStateV2 } from "./model";
import { traceValueV2, effectiveValueV2 } from "./effects/effectiveValues";
import { attackOpportunityLimitV2, effectiveKeywordsV2, OFFICIAL_KEYWORD_CATALOG_V2 } from "./effects/keywords";
import { isCardEffectSuppressedV2 } from "./effects/suppression";
import { allowedCommandTypesV2 } from "./commandPolicy";
import { attackBlockedV2, movementBlockedV2, attackDistanceV2, battleFieldZonesV2 as fieldZones } from "./battleTargetRules";
import { battleBaseRestriction, type BattleBaseRestriction } from "./battleBaseRules";
import { actionSummonLimitV2, summonPaymentValueV2 } from "./summonRules";
import { controlledAttachmentsV2 } from "./control";
import { opposingCovers, playerDecision, type PlayerDecisionV2 } from "./decisionVisibility";

import { projectLegalActions, type LegalActionV2 } from "./legalActions";
export type { LegalActionV2 } from "./legalActions";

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
  inactiveKeywords?: OfficialKeywordV2[];
  disabledKeywords?: OfficialKeywordV2[];
  traits?: {
    entered?: true; moved?: true; noMove?: true; noAttack?: true; used?: true; suppressed?: true; remaining?: number;
    copied?: true; extraAttack?: true; extraActivation?: true; noPayment?: true; lossBonus?: number;
    characterOnlyExtra?: true;
  };
  contributions?: { source?: string; type: ModifierStateV2["type"]; mode: "delta" | "replace"; duration: ModifierStateV2["duration"] }[];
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
  appearance?:GameStateV2["players"][0]["appearance"];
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
    /** For a grouped placement cost, choose one card per decision-local group. */
    costGroup?: number;
    /** Select this role, the listed number of hand cards, and one zone. */
    requiredDiscards?: number;
    destinationChoices?: string[];
    partnerChoices?: string[];
    /** A variable pair can have both valid solo and mandatory paired choices. */
    selectableAlone?: boolean;
    /** Disjoint public buckets for fixed mixed payments, local to this prompt. */
    selectionGroup?: { id: number; required: number };
    /** Exact selections for conditional costs, with a required zone last, or just the card for reveal-only. */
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

function visibleCard(state: GameStateV2, id: CardInstanceIdV2, publicIds?: ReadonlySet<string>): VisibleCardV2 {
  const card = state.cards[id];
  if (!card) throw new Error(`无法投影未知卡牌实体：${id}`);
  const keywords = effectiveKeywordsV2(state, id);
  const printedKeywords = new Set(card.printedKeywords ?? []);
  const contributions: VisibleCardV2["contributions"] = [];
  // Show the actual net value, not raw modifier amounts before mitigation.
  // A continuous source may be paused by an ordered or limited replacement.
  const valueOf = (type: ModifierStateV2["type"]) => {
    const value = effectiveValueV2(state, id, type);
    if (!publicIds || value === card[type]) return value;
    const note = (id: string, mode: "delta" | "replace", duration: ModifierStateV2["duration"]) => {
      const source = publicIds.has(id) ? id : undefined;
      if (!contributions.some(c => c.type === type && c.source === source && c.mode === mode && c.duration === duration))
        contributions.push({ type, mode, duration, ...(source && {source}) });
    };
    const modifiers = state.modifiers.filter(m => m.targetCardId === id && m.type === type);
    const trace = traceValueV2(state, id, type);
    const order = state.valueOrders?.[type + "/" + id];
    const paused = modifiers.find(m => m.pausedValueSources)?.pausedValueSources;
    const active = trace.replacements.filter(r => !paused?.includes(r.key));
    const winner = active.find(r => !order?.order.includes(r.key)) ??
      active.sort((a,b) => order!.order.indexOf(b.key) - order!.order.indexOf(a.key))[0];
    const direct = modifiers.filter(m => m.duration !== "while_source_present");
    const set = direct.filter(m => m.mode === "replace").at(-1);
    if (winner) note(winner.sourceCardId, "replace", "while_source_present");
    else if (set) note(set.sourceCardId, "replace", set.duration);
    for (const m of direct) if (m.mode !== "replace" && m.value) note(m.sourceCardId, "delta", m.duration);
    for (const key of trace.additions) {
      if (!paused?.includes(key) && !(winner && order?.paused.includes(key)))
        note(key.slice(0,key.indexOf("/")), "delta", "while_source_present");
    }
    return value;
  };
  return {
    instanceId: id,
    definitionId: card.artworkId??card.definitionId,
    level: card.level,
    range: card.range,
    power: card.power,
    effectiveLevel: valueOf("level"),
    effectiveRange: valueOf("range"),
    effectivePower: valueOf("power"),
    keywords,
    ...(contributions.length && { contributions }),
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
  const publicIds = new Set(state.players.flatMap((p, i) =>
    [...p.baseCards, ...Object.values(p.field).flat(), ...p.retreat, ...p.void, ...controlledAttachmentsV2(state, i as PlayerIndex)]));
  const roles = (ids: string[]) => ids.map(id => {
    const card = visibleCard(state, id, publicIds);
    const traits: NonNullable<VisibleCardV2["traits"]> = {};
    const usage = state.usage;
    if (usage.enteredThisTurn.includes(id)) traits.entered = true;
    if (usage.movedCardIds.includes(id)) traits.moved = true;
    if (movementBlockedV2(state, id)) traits.noMove = true;
    if (attackBlockedV2(state, id)) traits.noAttack = true;
    if (usage.effectUseKeysThisTurn.some(key => key.startsWith(id + ":"))) traits.used = true;
    if (isCardEffectSuppressedV2(state, id)) traits.suppressed = true;
    if (!traits.suppressed && state.effectCopies.some(copy => copy.targetCardId === id)) traits.copied = true;
    if (usage.extraAttacks?.includes(id)) traits.extraAttack = true;
    if (usage.activationCredits?.some(key => key.startsWith(id + ":"))) traits.extraActivation = true;
    if (usage.summonPaymentBlockedCardIds.includes(id)) traits.noPayment = true;
    if (usage.characterOnlyAdditionalAttackCardIds.includes(id)) traits.characterOnlyExtra = true;
    const loss = usage.lossBonuses?.reduce((sum, b) => b.targetCardId === id ? sum + b.amount : sum, 0);
    if (loss) traits.lossBonus = loss;
    const zone = locateFieldCard(state, seat, id);
    const inactive = card.keywords.filter(k => {
      const entry = OFFICIAL_KEYWORD_CATALOG_V2.find(entry => entry.keyword === k);
      // 302.2.b, 305.3–5: these field abilities only apply to attacks from the battle zone.
      const attacks = entry?.atom.kind === "SET_ATTACK_OPPORTUNITY_LIMIT"
        || entry?.atom.kind === "BREACH_AFTER_BATTLE_WIN" || entry?.atom.kind === "PERMIT_OCCUPIED_BREACH";
      return entry?.activeZone === "hand" || (!zone && (entry?.activeZone === "battle" || attacks));
    });
    if (inactive.length) card.inactiveKeywords = inactive;
    const disabled = (state.cards[id].printedKeywords ?? []).filter(k => !card.keywords.includes(k));
    if (usage.lostIntercept?.includes(id) && !disabled.includes("intercept")) disabled.push("intercept");
    if (disabled.length) card.disabledKeywords = disabled;
    if (state.battle && seat === state.activePlayer && zone && !traits.noAttack) {
      const limit = attackOpportunityLimitV2(state, id);
      if (limit > 1) traits.remaining = Math.max(0, limit - state.battle.attackedCardIds.filter(used => used === id).length);
    }
    if (Object.keys(traits).length) card.traits = traits;
    return card;
  });
  const attackUses = state.usage.attackedCardIdsByPlayer?.[seat] ?? [];
  const battleUses = state.battle?.attackedCardIds ?? [];
  const passed = state.usage.passedAttackCardIdsByPlayer?.[seat];
  const exhaustedCardIds = fieldZones
    .flatMap((zone) => player.field[zone])
    .filter((id) => seat === state.activePlayer && state.battle
      ? battleUses.filter((usedId) => usedId === id).length >= attackOpportunityLimitV2(state, id)
      : attackUses.includes(id) || passed?.includes(id));
  return {
    name: player.name,
    ...(player.appearance&&{appearance:{...player.appearance}}),
    deckCount: player.deck.length,
    rushDeckCount: player.rushDeck.length,
    handCount: player.hand.length,
    hand: ownView ? map(player.hand) : [],
    baseCards: roles(player.baseCards),
    baseCoveredCount: player.baseCovered.length,
    baseCovered: ownView ? map(player.baseCovered) : [],
    field: {
      vanguard: roles(player.field.vanguard),
      flankLeft: roles(player.field.flankLeft),
      flankRight: roles(player.field.flankRight),
      rear: roles(player.field.rear),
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
  const cardPair = (decision.min === 1 || decision.min === 2) && decision.max === 2 && cards.length === decision.choices.length;
  const optionalPlacement = decision.min === 1 && decision.max === 3;
  const resume = decision.continuation;
  const effect = resume.kind === "RESUME_TRIGGER_EFFECT_TARGETS" ? resume.effect : resume;
  const definition = getEffectForCardInstanceV2(state, effect.sourceCardId, effect.effectId);
  if (decision.min === 3 && decision.max === 3 && cards.length === decision.choices.length) {
    // Roles here are disjoint by construction. Do not enumerate O(hand³)
    // combinations or expose any private zone of the other player.
    const own = state.players[decision.actor];
    const base = new Set(cardsInBase(state, decision.actor));
    const battle = new Set(Object.values(own.field).flat());
    const groups = definition?.effectId === "widows-bite" ? [battle, base]
      : definition?.effectId === "shadowing-panther" ? [base]
      : definition?.effectId === "pym-arrow-hawkeye" ? [new Set(own.hand)] : null;
    if (groups) return cards.map(card => {
      const id = groups.findIndex(group => group.has(card.instanceId));
      return { ...card, selectionGroup: { id, required: id === 0 && groups.length === 1 ? 2 : 1 } };
    });
  }
  if (!cardPair && decision.choiceKind !== "mixed") return cards;
  const optionalReinforcement = definition?.effectId === "spider-nemesis-kingpin";
  if (optionalPlacement && definition?.destinationHint !== "cost-hand-zone"
      && definition?.destinationHint !== "distinct-names-zone" && !optionalReinforcement) return cards;
  const validate = definition?.validateTargets;
  if (!validate) return cards;
  const zones = decision.choices.filter(id => id.startsWith("zone:"));
  const context = resume.kind === "RESUME_TRIGGER_EFFECT_TARGETS" ? { triggerEvent: resume.effect.triggerEvent } : undefined;
  const controller = resume.kind === "RESUME_TRIGGER_EFFECT_TARGETS" ? resume.effect.controller : decision.actor;
  const accepts = (ids: string[]) => !validate(state, controller, effect.sourceCardId, ids, context);
  if (cardPair || optionalReinforcement) return cards.map(card => ({
    ...card,
    ...(decision.min === 1 ? { selectableAlone: accepts([card.instanceId]) } : {}),
    partnerChoices: cards.map(other => other.instanceId).filter(id => id !== card.instanceId &&
      (optionalReinforcement ? zones.length > 0 && accepts([card.instanceId, id, zones[0]]) : accepts([card.instanceId, id]))),
  }));
  if (!zones.length) return cards;
  // A reveal can require a free slot for one card and forbid it for
  // another. Export legal tuples only, using the same predicate as submission.
  if (definition.destinationHint === "reveal-zone") {
    return cards.map(card => {
      const id = card.instanceId;
      const options = [[id], ...zones.map(zone => [id, zone])];
      return { ...card, placementOptions: options.filter(accepts) };
    });
  }
  if (definition.destinationHint === "discard-count-zone") {
    // Hand payments and open zones are interchangeable for this strategy.
    // Probe a single representative per count, never the powerset of the hand.
    const hand = new Set(state.players[controller].hand);
    const payments = decision.choices.filter(id => hand.has(id));
    return cards.map(card => {
      if (hand.has(card.instanceId)) return card;
      for (let n = decision.min - 2; n <= decision.max - 2 && n <= payments.length; n++) {
        if (accepts([...payments.slice(0, n), card.instanceId, zones[0]])) return { ...card, requiredDiscards: n };
      }
      return card;
    });
  }
  if (definition.destinationHint === "distinct-names-zone") {
    // 201.7: match canonical names across printings without enumerating every triple.
    const groups = new Map<string, number>();
    return cards.map(card => {
      const name = state.cards[card.instanceId].name;
      if (!groups.has(name)) groups.set(name, groups.size);
      return { ...card, costGroup: groups.get(name)! };
    });
  }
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
