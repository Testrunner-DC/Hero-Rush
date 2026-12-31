import { battleDistanceV2, battleNumbersV2, type BattleViewV2, type FieldZoneV2, type GameCommandV2, type VisibleCardV2 } from "@hero-rush/game-core";

import type { PracticeLevelV2 as PracticeLevel } from "@hero-rush/protocol";

export type { PracticeLevel };

type PracticeWeights = Readonly<{
  deployPlayablePenalty: number;
  paidSummonLevelCost: number;
  reserveShortfallCost: number;
  removalPowerThreshold: number;
  freeSummonBeforeDeployPower: number;
  combatTradeValue: number;
  counterDiscipline: number;
  formationTradeValue: number;
  positionAwareness: number;
  conserveSummonCost: number;
  boardInvestment: number;
  boardTempo: number;
  enterEffectValue: number;
  responseTactics: number;
  followupAttack: number;
  firstTurnSetup: number;
  formationCoverage: number;
  developCommitment: number;
  deployReserve: number;
  paidCommitment: number;
  timingPatience: number;
  developmentPosition: number;
  attackProtection: number;
  earlyActivation: number;
  formationChains: number;
  openingCurve: number;
  tacticalPayment: number;
  turnReaction: number;
  materialTargets: number;
  developmentMargin: number;
  paidOpportunityCost: number;
}>;

export const baselinePracticeWeights: PracticeWeights = Object.freeze({
  deployPlayablePenalty: 3500,
  paidSummonLevelCost: 200,
  reserveShortfallCost: 1200,
  removalPowerThreshold: 4000,
  freeSummonBeforeDeployPower: 0,
  combatTradeValue: 0,
  counterDiscipline: 0,
  formationTradeValue: 0,
  positionAwareness: 0,
  conserveSummonCost: 0,
  boardInvestment: 0,
  boardTempo: 0,
  enterEffectValue: 0,
  responseTactics: 0,
  followupAttack: 0,
  firstTurnSetup: 0,
  formationCoverage: 0,
  developCommitment: 0,
  deployReserve: 0,
  paidCommitment: 0,
  timingPatience: 0,
  developmentPosition: 0,
  attackProtection: 0,
  earlyActivation: 0,
  formationChains: 0,
  openingCurve: 0,
  tacticalPayment: 0,
  turnReaction: 0,
  materialTargets: 0,
  developmentMargin: 0,
  paidOpportunityCost: 0,
});

export const advancedPracticeWeights: PracticeWeights = Object.freeze({
  deployPlayablePenalty: 4500,
  paidSummonLevelCost: 250,
  reserveShortfallCost: 800,
  removalPowerThreshold: 8000,
  freeSummonBeforeDeployPower: 2000,
  combatTradeValue: 25,
  counterDiscipline: 0,
  formationTradeValue: 0,
  positionAwareness: 0,
  conserveSummonCost: 0,
  boardInvestment: 0,
  boardTempo: 0,
  enterEffectValue: 0,
  responseTactics: 0,
  followupAttack: 0,
  firstTurnSetup: 0,
  formationCoverage: 0,
  developCommitment: 0,
  deployReserve: 0,
  paidCommitment: 0,
  timingPatience: 0,
  developmentPosition: 0,
  attackProtection: 0,
  earlyActivation: 0,
  formationChains: 0,
  openingCurve: 0,
  tacticalPayment: 0,
  turnReaction: 0,
  materialTargets: 0,
  developmentMargin: 0,
  paidOpportunityCost: 0,
});
const lanes: FieldZoneV2[] = ["vanguard", "flankLeft", "flankRight", "rear"];
const strength = (card?: VisibleCardV2) => card ? card.effectivePower + 150 * card.effectiveRange : 0;

// Only a seat projection is accepted. Never simulate against the private room state.
type Input = Pick<BattleViewV2, "viewer" | "firstPlayer" | "turnNumber" | "players" | "flow" | "availableActions" | "legalActions" | "pendingDecision" | "decisionCards" | "combat" | "attachments" | "actionUsage" | "battle">;

export const PRACTICE_DEVELOPMENT_FEATURE_COUNT = 22;
export const PRACTICE_TEMPO_FEATURE_COUNT = 33;
export type PracticeDevelopmentModel = Readonly<{
  coefficients: readonly number[];
  incumbentMargin: number;
  phaseCoefficients?: readonly [readonly number[], readonly number[]];
}>;

type PracticeDecisionKind = "development" | "attack" | "mulligan";
export type PracticeActionModels = Readonly<Partial<Record<PracticeDecisionKind, PracticeDevelopmentModel>>>;

export function adjustPracticeDevelopmentModel(model: PracticeDevelopmentModel, weights: Partial<PracticeWeights>): PracticeDevelopmentModel {
  const offsets = [weights.developCommitment, weights.paidCommitment, weights.developCommitment,
    weights.deployReserve, weights.timingPatience];
  const incumbentMargin = weights.developmentMargin ? weights.developmentMargin / 1000 : model.incumbentMargin;
  if (!offsets.some(Boolean)) return incumbentMargin === model.incumbentMargin ? model : { ...model, incumbentMargin };
  const adjust = (coefficients: readonly number[]) => {
    const adjusted = [...coefficients];
    for (const [index, value] of offsets.entries()) {
      if (value) adjusted[index] += (value - 100) / 1000;
    }
    return adjusted;
  };
  return { ...model, incumbentMargin, coefficients: adjust(model.coefficients), phaseCoefficients: model.phaseCoefficients
    && [adjust(model.phaseCoefficients[0]), adjust(model.phaseCoefficients[1])] };
}

export function practiceDecisionKind(view: Input, command: GameCommandV2 | null): PracticeDecisionKind | undefined {
  if (!view.pendingDecision) {
    if (view.availableActions.includes("END_ACTION_PHASE")) return "development";
    if (command?.type === "DECLARE_ATTACK" || command?.type === "PASS_ATTACK_OPPORTUNITY") return "attack";
  }
  if (command?.type === "SUBMIT_MULLIGAN") return "mulligan";
}

export function refinePracticeCommand(view: Input, command: GameCommandV2, kind: PracticeDecisionKind,
  models: PracticeActionModels | undefined, weights: PracticeWeights | undefined, laneOnly = false): GameCommandV2 {
  const model = models?.[kind];
  if (kind === "attack") return model ? rankPracticeAttack(view, command, model) : command;
  if (kind === "mulligan") return model ? rankPracticeMulligan(view, command, model) : command;
  if (model) {
    command = rankPracticeDevelopment(view, command, model, weights?.enterEffectValue ?? 0,
      laneOnly ? 0 : weights?.developmentPosition ?? 0, weights?.earlyActivation ?? 0,
      weights?.paidOpportunityCost ?? 0);
  }
  if (weights && laneOnly) command = choosePracticeDevelopmentPosition(view, command, weights.developmentPosition);
  if (weights?.firstTurnSetup) command = rankPracticeOpening(view, command, weights.firstTurnSetup);
  return command;
}

export const PRACTICE_MULLIGAN_FEATURE_COUNT = 14;

export function practiceMulliganOptions(view: Input, suggested: GameCommandV2): GameCommandV2[] {
  const decision = view.pendingDecision;
  if (decision?.kind !== "MULLIGAN" || decision.actor !== view.viewer || suggested.type !== "SUBMIT_MULLIGAN") return [suggested];
  const own = view.players[view.viewer];
  const offered = own.hand.filter(card => decision.choices.includes(card.instanceId));
  const expensive = offered.filter(card => card.effectiveLevel >= 4);
  const cards = [...offered].sort((a, b) => mulliganValue(a) - mulliganValue(b));
  const trial = [suggested.cardIds, [], expensive.map(card => card.instanceId),
    cards.slice(0, 2).map(card => card.instanceId), cards.slice(0, 3).map(card => card.instanceId),
    cards.slice(0, 4).map(card => card.instanceId),
    cards.filter(card => mulliganValue(card) < 1.8).map(card => card.instanceId)];
  const seen = new Set<string>();
  const options: GameCommandV2[] = [];
  for (const ids of trial) {
    const cardIds = ids.slice(0, decision.max);
    const key = [...cardIds].sort().join("\0");
    if (seen.has(key)) continue;
    seen.add(key);
    options.push({ type: "SUBMIT_MULLIGAN", cardIds });
  }
  return options;
}

function mulliganValue(card: VisibleCardV2) {
  return card.effectivePower / 4000 + card.effectiveRange * 0.38 + (card.effectiveLevel <= 3 ? 0.95 : -0.6)
    + (card.keywords.includes("counter") ? 0.25 : 0) + (card.keywords.includes("assault") || card.keywords.includes("airRaid") ? 0.3 : 0);
}

function curveMulligan(view: Input, offered: VisibleCardV2[], limit: number, mode: number) {
  const first = view.firstPlayer === view.viewer;
  const priority = (card: VisibleCardV2) => {
    if (card.effectiveLevel >= 4) return 0;
    const range = card.effectiveRange;
    if (!range) return card.keywords.includes("counter") ? 800 : 0;
    const ready = card.effectivePower + Math.min(range, 3) * (first ? 280 : 480);
    const bonus = (card.keywords.includes("intercept") ? 850 : 0)
      + (card.keywords.includes("assault") || card.keywords.includes("airRaid") ? 650 : 0)
      + (card.keywords.includes("counter") ? 700 : 0);
    return ready + bonus;
  };
  const ranked = [...offered].sort((a, b) => priority(b) - priority(a));
  const retained = new Set<string>();
  const keep: string[] = [];
  let early = 0, longRange = false;
  for (const card of ranked) {
    if (priority(card) < (mode >= 2 ? 3150 : 2500) || early >= (first ? 3 : 4)) continue;
    if (retained.has(card.definitionId) && early >= 2) continue;
    retained.add(card.definitionId);
    keep.push(card.instanceId);
    early++;
    longRange ||= card.effectiveRange >= 2;
  }
  if (early >= 3 && longRange && mode === 1) {
    const payoff = best(offered.filter(card => card.effectiveLevel === 4), card =>
      strength(card) + (card.keywords.includes("assault") || card.keywords.includes("intercept") ? 1200 : 0));
    if (payoff) keep.push(payoff.instanceId);
  }
  return ranked.reverse().filter(card => !keep.includes(card.instanceId)).slice(0, limit).map(card => card.instanceId);
}

export function practiceMulliganFeatures(view: Input, command: GameCommandV2) {
  const own = view.players[view.viewer];
  const cards = command.type === "SUBMIT_MULLIGAN" ? command.cardIds : [];
  const kept = own.hand.filter(card => !cards.includes(card.instanceId));
  const free = kept.filter(card => card.effectiveLevel <= 3);
  const attackers = free.filter(card => card.effectiveRange > 0);
  return [cards.length / 6, free.length / 6, attackers.length / 6, (kept.length - free.length) / 6,
    Math.max(0, ...attackers.map(card => card.effectivePower)) / 8000,
    Math.max(0, ...attackers.map(card => card.effectiveRange)) / 6,
    free.filter(card => card.keywords.includes("counter")).length / 6,
    kept.filter(card => card.keywords.includes("assault") || card.keywords.includes("airRaid")).length / 6,
    kept.reduce((total, card) => total + mulliganValue(card), 0) / 24,
    Number(attackers.length === 0), Number(attackers.length >= 2), Number(attackers.length >= 3),
    Number(new Set(kept.map(card => card.definitionId)).size < kept.length), Number(cards.length === 0)];
}

export function rankPracticeMulligan(view: Input, suggested: GameCommandV2, model: PracticeDevelopmentModel) {
  const choices = practiceMulliganOptions(view, suggested);
  if (choices.length < 2) return suggested;
  return best(choices, (candidate) => practiceMulliganFeatures(view, candidate)
    .reduce((score, feature, i) => score + feature * model.coefficients[i], candidate === choices[0] ? model.incumbentMargin : 0)) ?? suggested;
}

// The offline evaluator uses the same public features that can be evaluated
// inside a live practice room. Card and player identifiers are kept out.
export function practiceDevelopmentFeatures(view: Input, command: GameCommandV2, context = practiceDevelopmentContext(view), includeAttack = true, includeTempo = false): number[] {
  const own = view.players[view.viewer];
  const summon = command.type === "SUMMON_CHARACTER";
  const move = command.type === "MOVE_BATTLE_BASE";
  const deploy = command.type === "DEPLOY_BASE";
  const id = summon || move || deploy ? command.cardId : undefined;
  const card = id ? context.cards.get(id) : undefined;
  const lane = summon || move ? command.destination : undefined;
  const paid = summon && !lane;
  const attack = includeAttack && card && lane && lane !== "base" ? positionValue(view, card, lane, 100) / 8000 : 0;
  const features = [Number(summon && !paid), Number(paid), Number(move), Number(deploy), Number(command.type === "END_ACTION_PHASE"),
    Number(command.type === "ACTIVATE_EFFECT"), (card?.effectivePower ?? 0) / 8000,
    (card?.effectiveRange ?? 0) / 6, attack, Number(lane === "vanguard"), (card?.effectiveLevel ?? 0) / 8,
    Number(paid) * own.baseCoveredCount / 6, Number(paid) * context.ownCount / 4,
    Number(move) * own.baseCoveredCount / 6, Number(deploy) * (1 - own.baseCoveredCount / 6), Number(deploy) * own.deckCount / 50,
    Number(deploy) * own.hand.length / 10, Number(move || summon) * (4 - context.ownCount) / 4,
    Number(move || summon) * Number(context.danger), Number(command.type === "END_ACTION_PHASE") * context.ownCount / 4,
    Number(command.type === "END_ACTION_PHASE") * context.enemyCount / 4,
    Number(move || summon) * Number(Boolean(card?.keywords.includes("assault") || card?.keywords.includes("airRaid")))];
  if (!includeTempo) return features;
  const keywords = card?.keywords ?? [];
  const role = move || summon;
  const usable = (card?.effectiveRange ?? 0) > 0;
  const power = (card?.effectivePower ?? 0) / 8000;
  const range = (card?.effectiveRange ?? 0) / 6;
  const canCover = (card?.effectiveRange ?? 0) >= (lane === "vanguard" ? 1 : lane === "rear" ? 3 : 2);
  const end = command.type === "END_ACTION_PHASE";
  return [...features, Number(role && usable) * power, Number(deploy && usable) * power,
    Number(role) * range * power, Number(role && canCover && Boolean(lane)),
    Number(role && keywords.includes("onslaught")), Number(role && keywords.includes("combo")),
    Number(role && keywords.includes("intercept")), Number(deploy && keywords.includes("counter")),
    Number(paid) * own.baseCards.length / 6,
    Number(end) * own.handCount / 10, Number(end) * (view.actionUsage.summonLimit - view.actionUsage.summonsUsed) / 3];
}

export function practiceDevelopmentContext(view: Input) {
  const own = view.players[view.viewer];
  const opposing = enemy(view);
  const count = (side: Input["players"][number]) =>
    side.field.vanguard.length + side.field.flankLeft.length + side.field.flankRight.length + side.field.rear.length;
  const cards = new Map<string, VisibleCardV2>();
  for (const zone of [own.hand, own.baseCards]) {
    for (const card of zone) cards.set(card.instanceId, card);
  }
  return { cards,
    ownCount: count(own), enemyCount: count(opposing), danger: opposing.rushDeckCount <= 2 };
}

export function practiceDevelopmentPhase(view: Input): 0 | 1 | 2 {
  if (view.players[0].rushDeckCount <= 3 || view.players[1].rushDeckCount <= 3) return 2;
  return view.turnNumber <= 2 ? 1 : 0;
}

export function practiceDevelopmentOptions(view: Input, suggested: GameCommandV2, includeSupport = false): GameCommandV2[] {
  if (!view.availableActions.includes("END_ACTION_PHASE") || view.pendingDecision) return [suggested];
  const options: GameCommandV2[] = [suggested];
  visitDevelopmentOptions(view, suggested, includeSupport, option => { options.push(option); });
  return options;
}

function visitDevelopmentOptions(view: Input, suggested: GameCommandV2, includeSupport: boolean,
  visit: (command: GameCommandV2) => void) {
  const own = view.players[view.viewer];
  const originalId = "cardId" in suggested ? suggested.cardId : undefined;
  const originalLane = "destination" in suggested ? suggested.destination : undefined;
  const add = (option: GameCommandV2) => {
    if (option.type !== suggested.type || ("cardId" in option && option.cardId !== originalId)
      || ("destination" in option && option.destination !== originalLane)) visit(option);
  };
  add({ type: "END_ACTION_PHASE" });
  for (const action of view.legalActions) {
    if (action.type === "DEPLOY_BASE" && own.deckCount > 1) add(action);
    if (action.type === "SUMMON_CHARACTER") {
      if (action.requiresPayment) add({ type: action.type, cardId: action.cardId });
      else for (const destination of action.destinations) {
        if (destination !== "base" || (includeSupport && byId(own.hand, action.cardId)?.effectIds.includes(frontRangeEffect))) {
          add({ type: action.type, cardId: action.cardId, destination });
        }
      }
    }
    if (action.type === "MOVE_BATTLE_BASE" && action.from === "base") {
      for (const destination of action.destinations) add({ type: action.type, cardId: action.cardId, from: action.from, destination });
    }
  }
}

function rankLinearDevelopment(view: Input, suggested: GameCommandV2, model: PracticeDevelopmentModel,
  c: readonly number[], positionWeight: number, paidOpportunityCost: number) {
  const own = view.players[view.viewer], rival = enemy(view);
  const ownCount = own.field.vanguard.length + own.field.flankLeft.length + own.field.flankRight.length + own.field.rear.length;
  const ownField = ownCount / 4;
  const rivalField = (rival.field.vanguard.length + rival.field.flankLeft.length + rival.field.flankRight.length + rival.field.rear.length) / 4;
  const reserve = own.baseCoveredCount / 6;
  const deployBonus = (1 - reserve) * c[14];
  const deckBonus = own.deckCount / 50 * c[15];
  const handBonus = own.hand.length / 10 * c[16];
  const roomBonus = (4 - ownCount) / 4 * c[17];
  const dangerBonus = rival.rushDeckCount <= 2 ? c[18] : 0;
  const originalId = "cardId" in suggested ? suggested.cardId : undefined;
  const originalLane = "destination" in suggested ? suggested.destination : undefined;
  const cardAt = (kind: string, id: string) => kind === "MOVE_BATTLE_BASE"
    ? byId(own.baseCards, id)
    : byId(own.hand, id);
  let position: ReturnType<typeof developmentPositionScorer> | undefined;
  let paidCost: ReturnType<typeof developmentCosts> | undefined;
  const end = (margin: number) => margin + c[4] + ownField * c[19] + rivalField * c[20];
  const cardScore = (kind: string, card: VisibleCardV2 | undefined, lane: FieldZoneV2 | "base" | undefined, margin: number) => {
    const deploy = kind === "DEPLOY_BASE";
    const move = kind === "MOVE_BATTLE_BASE";
    const paid = !deploy && !move && lane === undefined;
    let score = margin + (deploy ? c[3] : move ? c[2] : paid ? c[1] : c[0]);
    if (card) {
      score += card.effectivePower / 8000 * c[6];
      score += card.effectiveRange / 6 * c[7];
    }
    if (lane === "vanguard") score += c[9];
    if (card) score += card.effectiveLevel / 8 * c[10];
    if (paid) {
      score += reserve * c[11];
      score += ownField * c[12];
      if (paidOpportunityCost && card) {
        paidCost ??= developmentCosts(view, paidOpportunityCost);
        score -= Math.min(12000, paidCost(card.effectiveLevel)) / 60000;
      }
    }
    if (move) score += reserve * c[13];
    if (deploy) return score + deployBonus + deckBonus + handBonus;
    score += roomBonus;
    if (rival.rushDeckCount <= 2) score += dangerBonus;
    if (card && (card.keywords.includes("assault") || card.keywords.includes("airRaid"))) score += c[21];
    if (positionWeight && card && lane && lane !== "base") {
      position ??= developmentPositionScorer(view, positionWeight / 100);
      score += position(card, lane);
    }
    return score;
  };
  let selected = suggested;
  let bestScore = suggested.type === "END_ACTION_PHASE" ? end(model.incumbentMargin)
    : suggested.type === "ACTIVATE_EFFECT" ? model.incumbentMargin + c[5]
    : suggested.type === "DEPLOY_BASE" || suggested.type === "MOVE_BATTLE_BASE" || suggested.type === "SUMMON_CHARACTER"
      ? cardScore(suggested.type, cardAt(suggested.type, suggested.cardId), originalLane, model.incumbentMargin)
      : model.incumbentMargin;
  if (suggested.type !== "END_ACTION_PHASE" && end(0) > bestScore) {
    selected = { type: "END_ACTION_PHASE" };
    bestScore = end(0);
  }
  for (const action of view.legalActions) {
    if (action.type === "DEPLOY_BASE") {
      if (own.deckCount <= 1 || (suggested.type === action.type && originalId === action.cardId)) continue;
      const score = cardScore(action.type, cardAt(action.type, action.cardId), undefined, 0);
      if (score > bestScore) { bestScore = score; selected = action; }
      continue;
    }
    if (action.type !== "SUMMON_CHARACTER" && (action.type !== "MOVE_BATTLE_BASE" || action.from !== "base")) continue;
    const card = cardAt(action.type, action.cardId);
    if (action.type === "SUMMON_CHARACTER" && action.requiresPayment) {
      if (suggested.type === action.type && originalId === action.cardId) continue;
      const score = cardScore(action.type, card, undefined, 0);
      if (score > bestScore) { bestScore = score; selected = { type: action.type, cardId: action.cardId }; }
      continue;
    }
    for (const lane of action.destinations) {
      if (action.type === "SUMMON_CHARACTER" && lane === "base") continue;
      if (suggested.type === action.type && originalId === action.cardId && originalLane === lane) continue;
      const score = cardScore(action.type, card, lane, 0);
      if (score <= bestScore) continue;
      bestScore = score;
      selected = action.type === "SUMMON_CHARACTER" ? { type: action.type, cardId: action.cardId, destination: lane }
        : { type: action.type, cardId: action.cardId, from: action.from, destination: lane };
    }
  }
  return selected;
}

export function rankPracticeDevelopment(view: Input, suggested: GameCommandV2, model: PracticeDevelopmentModel,
  enterEffectValue = 0, developmentPosition = 0, earlyActivation = 0, paidOpportunityCost = 0): GameCommandV2 {
  if (!view.availableActions.includes("END_ACTION_PHASE") || view.pendingDecision) return suggested;
  const phase = model.phaseCoefficients ? practiceDevelopmentPhase(view) : 0;
  const coefficients = model.phaseCoefficients?.[phase - 1] ?? model.coefficients;
  const includeTempo = coefficients.length === PRACTICE_TEMPO_FEATURE_COUNT;
  if (!includeTempo && coefficients[8] === 0 && !enterEffectValue && !earlyActivation) {
    return rankLinearDevelopment(view, suggested, model, coefficients, developmentPosition, paidOpportunityCost);
  }
  const context = practiceDevelopmentContext(view);
  let position: ReturnType<typeof developmentPositionScorer> | undefined;
  let valueEntry: ReturnType<typeof entryEffectScorer> | undefined;
  let paidCost: ReturnType<typeof developmentCosts> | undefined;
  let selected = suggested, bestScore = -Infinity;
  const effect = earlyActivation && suggested.type !== "ACTIVATE_EFFECT" ? activation(view, false) : undefined;
  const consider = (candidate: GameCommandV2) => {
    const margin = candidate === suggested ? model.incumbentMargin : 0;
    const developsCard = candidate.type === "SUMMON_CHARACTER" || candidate.type === "MOVE_BATTLE_BASE";
    const card = developsCard ? context.cards.get(candidate.cardId) : undefined;
    let score = margin;
    const features = practiceDevelopmentFeatures(view, candidate, context, coefficients[8] !== 0, includeTempo);
    for (let i = 0; i < features.length; i++) score += features[i] * coefficients[i];
    if (paidOpportunityCost && card && candidate.type === "SUMMON_CHARACTER" && !candidate.destination) {
      paidCost ??= developmentCosts(view, paidOpportunityCost);
      score -= Math.min(12000, paidCost(card.effectiveLevel)) / 60000;
    }
    if (earlyActivation && candidate.type === "ACTIVATE_EFFECT") score += (earlyActivation - 100) / 1000;
    if (developmentPosition && card && developsCard && candidate.destination && candidate.destination !== "base") {
      position ??= developmentPositionScorer(view, developmentPosition / 100);
      score += position(card, candidate.destination);
    }
    if (enterEffectValue && developsCard) {
      if (candidate.destination === "base") {
        const utility = card?.effectIds.includes(frontRangeEffect) ? baseRangeValue(view) : 0;
        score += enterEffectValue * utility / 10000;
      } else if (card?.effectIds.some(effect => materialEntryEffects.has(effect))) {
        valueEntry ??= entryEffectScorer(view);
        score += enterEffectValue * valueEntry(card, candidate.destination, candidate.type === "SUMMON_CHARACTER") / 10000;
      }
    }
    if (score > bestScore) { selected = candidate; bestScore = score; }
  };
  consider(suggested);
  visitDevelopmentOptions(view, suggested, enterEffectValue > 0, consider);
  if (effect) consider(effect);
  return selected;
}

const publicDistances = Object.fromEntries(lanes.map(from =>
  [from, lanes.map(to => battleDistanceV2(0, from, 1, to))])) as Record<FieldZoneV2, number[]>;
const laneIndex = { vanguard: 0, flankLeft: 1, flankRight: 2, rear: 3 } as const;
const nearestPublicDistance = lanes.map(zone => Math.min(...publicDistances[zone]));

function developmentPositionScorer(view: Input, weight: number) {
  const rival = enemy(view);
  const foes = [rival.field.vanguard[0], rival.field.flankLeft[0], rival.field.flankRight[0], rival.field.rear[0]];
  const threatUnit = rival.rushDeckCount <= 3 ? 0.1 : 0.055;
  const breachRange = [0, 0, 0, 0];
  const threats = [0, 0, 0, 0];
  const occupied: number[] = [];
  for (let i = 0; i < foes.length; i++) {
    const foe = foes[i];
    if (foe) {
      occupied.push(i);
      if (!foe.keywords.includes("airRaid")) threats[i] = foe.keywords.includes("onslaught") ? threatUnit * 2 : threatUnit;
    }
  }
  for (let from = 0; from < lanes.length; from++) {
    const distances = publicDistances[lanes[from]];
    let distance = Infinity;
    for (let i = 0; i < foes.length; i++) {
      if (!foes[i] && distances[i] < distance) distance = distances[i];
    }
    breachRange[from] = distance;
  }
  return (card: VisibleCardV2, zone: FieldZoneV2) => {
    const index = laneIndex[zone];
    const distances = publicDistances[zone];
    const airRaid = card.keywords.includes("airRaid");
    const assault = card.keywords.includes("assault");
    const range = card.effectiveRange;
    const power = card.effectivePower;
    const breach = range >= breachRange[index] || (airRaid && range >= nearestPublicDistance[index]);
    let attack = breach ? 0.105 : 0;
    let defense = 0;
    for (const i of occupied) {
      const foe = foes[i];
      if (distances[i] <= range && power > foe.effectivePower) attack = Math.max(attack, assault ? 0.14 : 0.06);
      if (threats[i] > defense && distances[i] <= foe.effectiveRange && power >= foe.effectivePower) defense = threats[i];
    }
    return (attack + defense) * weight;
  };
}

export function choosePracticeDevelopmentPosition(view: Input, suggested: GameCommandV2, weight: number) {
  const isSummon = suggested.type === "SUMMON_CHARACTER";
  if (!weight || (!isSummon && suggested.type !== "MOVE_BATTLE_BASE") || !suggested.destination || suggested.destination === "base") {
    return suggested;
  }
  const own = view.players[view.viewer];
  const source = isSummon ? byId(own.hand, suggested.cardId)
    : byId(own.baseCards, suggested.cardId);
  if (!source) return suggested;
  const action = view.legalActions.find(c => c.type === suggested.type && c.cardId === suggested.cardId);
  if (!action || (action.type !== "SUMMON_CHARACTER" && action.type !== "MOVE_BATTLE_BASE")) return suggested;
  const position = developmentPositionScorer(view, weight / 100);
  let lane = suggested.destination;
  let value = position(source, lane) + 0.025;
  for (const next of action.destinations) {
    if (next === "base" || next === lane) continue;
    const score = position(source, next);
    if (score > value) { lane = next; value = score; }
  }
  return lane === suggested.destination ? suggested : { ...suggested, destination: lane };
}

const frontRangeEffect = "continuous-interstellar-range";

export function rankPracticeOpening(view: Input, suggested: GameCommandV2, setup: number): GameCommandV2 {
  if (view.turnNumber !== 1 || view.actionUsage.summonLimit !== 1 || !setup) return suggested;
  if (!view.availableActions.includes("END_ACTION_PHASE") || view.pendingDecision) return suggested;
  const own = view.players[view.viewer];
  const available = practiceDevelopmentOptions(view, suggested, true);
  const hasFront = !!own.field.vanguard[0];
  const bias = setup / 100;
  let selected = suggested, bestValue = 0;
  for (const command of available) {
    if (command.type !== "SUMMON_CHARACTER" || !command.destination) continue;
    const card = byId(own.hand, command.cardId);
    if (!card) continue;
    const support = command.destination === "base" && card.effectIds.includes(frontRangeEffect);
    if (!support && command.destination !== "vanguard") continue;
    const frontline = support ? 0 : card.effectivePower * 0.65 + Math.min(card.effectiveRange, 3) * 430
      + (card.keywords.includes("intercept") ? 1000 : 0);
    const otherFree = support ? own.hand.filter(ally => ally !== card && ally.effectiveLevel <= 3) : [];
    const rangeValue = support && !own.baseCards.some(ally => ally.effectIds.includes(frontRangeEffect))
      ? Math.min(4, otherFree.filter(ally => ally.effectiveRange === 1 && ally.effectivePower >= 2700).length) * 1000 : 0;
    const value = bias * (rangeValue - (hasFront ? 0 : 700) + frontline) - 2600;
    if (value > bestValue) { selected = command; bestValue = value; }
  }
  return selected;
}

function baseRangeValue(view: Input) {
  const own = view.players[view.viewer], opposing = enemy(view);
  const enemySeat = view.viewer === 0 ? 1 : 0;
  const open = lanes.filter(zone => opposing.field[zone].length === 0)
    .map(zone => battleDistanceV2(view.viewer, "vanguard", enemySeat, zone));
  const nearest = Math.min(...open);
  if (!Number.isFinite(nearest)) return 0;
  const available = [...field(own), ...own.hand.filter(card => card.effectiveLevel <= 3)];
  let gain = 0;
  for (const card of available) {
    if (card.effectiveRange > 0 && card.effectiveRange + 1 === nearest && !card.keywords.includes("airRaid")) {
      gain = Math.max(gain, card.keywords.includes("onslaught") ? 1.1 : 0.7);
    }
  }
  return gain;
}

const materialEntryEffects = new Set(["giant-crash", "swarming-assault", "genius-burden", "peerless-blade",
  "peerless-spear", "black-tongue", "amass-cosmos", "drain-cosmos", "red-eyes"]);

// Estimate immediate swing from publicly described entry effects. Fees and
// targets still come from the next authoritative decision.
function entryEffectScorer(view: Input) {
  const own = view.players[view.viewer], rival = enemy(view);
  const allied = field(own);
  const opposing = field(rival);
  const most = (cards: VisibleCardV2[], eligible: (card: VisibleCardV2) => boolean) =>
    cards.reduce((power, card) => eligible(card) ? Math.max(power, strength(card)) : power, 0);
  const injured = most(opposing, card => card.effectiveLevel <= 5 && card.effectivePower < card.power);
  const lowLevel = most(opposing, card => card.effectiveLevel <= 4);
  const displace = baseOpen(rival) ? most(opposing, card => card.effectiveLevel <= 3 && !card.moveRestriction) : 0;
  const zeroRange = most(opposing, card => card.effectiveRange === 0);
  const enoughDeck = own.deckCount > 3;
  const canPrune = own.retreat.length > 0;
  const canBoost = most(allied, card => card.effectiveRange > 0) > 0;
  const enemies = opposing.length > 0;
  return (card: VisibleCardV2, destination: FieldZoneV2 | "base" | undefined, summon: boolean) => {
    const front = destination === "vanguard" || (destination === undefined && !own.field.vanguard.length);
    let value = 0;
    for (const effect of card.effectIds) {
      if (enoughDeck && effect === "giant-crash") value = Math.max(value, displace / 5500);
      if (enoughDeck && effect === "swarming-assault" && enemies && canBoost) value = Math.max(value, 0.21);
      if (!summon || !canPrune) continue;
      if (effect === "genius-burden") value = Math.max(value, lowLevel / 6500);
      if (effect === "peerless-blade" && front) value = Math.max(value, injured / 7000);
      if (effect === "peerless-spear" && front) value = Math.max(value, zeroRange / 10000);
      if (effect === "black-tongue" && enemies) value = Math.max(value, front ? 0.38 : 0.18);
      if (effect === "amass-cosmos" && card.effectiveRange > 0 && canBoost) value = Math.max(value, front ? 0.34 : 0.19);
      if (enoughDeck && effect === "drain-cosmos") value = Math.max(value, 0.12);
      if (effect === "red-eyes") value = Math.max(value, 0.13);
    }
    return value;
  };
}

export const PRACTICE_ATTACK_FEATURE_COUNT = 18;
export function practiceAttackOptions(view: Input, suggested: GameCommandV2): GameCommandV2[] {
  const attack = view.legalActions.find(action => action.type === "DECLARE_ATTACK");
  if (!attack || view.pendingDecision) return [suggested];
  const others: GameCommandV2[] = [suggested];
  for (const target of attack.targets) {
    if (suggested.type === "DECLARE_ATTACK" && suggested.target.kind === target.kind
      && (target.kind === "breach" ? suggested.target.kind === "breach" && suggested.target.zone === target.zone
        : suggested.target.kind === "character" && suggested.target.cardId === target.cardId)) continue;
    others.push({ type: attack.type, attackerId: attack.attackerId, target });
  }
  if (suggested.type !== "PASS_ATTACK_OPPORTUNITY" && view.availableActions.includes("PASS_ATTACK_OPPORTUNITY")) {
    others.push({ type: "PASS_ATTACK_OPPORTUNITY", attackerId: attack.attackerId });
  }
  return others;
}

function attackFeatures(view: Input, command: GameCommandV2, own: Input["players"][number], rival: Input["players"][number]) {
  const attack = command.type === "DECLARE_ATTACK";
  const breach = attack && command.target.kind === "breach";
  const target = attack && command.target.kind === "character" ? byId(field(rival), command.target.cardId) : undefined;
  const attackerId = attack || command.type === "PASS_ATTACK_OPPORTUNITY" ? command.attackerId : undefined;
  const source = attackerId ? byId(field(own), attackerId) : undefined;
  const power = view.combat?.attacker.power ?? source?.effectivePower ?? 0;
  const fight = attack && source ? battleNumbersV2(power, target?.effectivePower ?? null, source.keywords, own.rushDeckCount) : undefined;
  const pass = command.type === "PASS_ATTACK_OPPORTUNITY";
  const loss = !!target && !!fight && !fight.won && !fight.protectedByQuickAttack;
  const gain = !!target && !!fight && (fight.won || fight.tied);
  const reward = fight?.rushCount ?? 0;
  return [Number(breach), Number(!!target), Number(pass), Number(gain), Number(loss), reward / 2,
    Number(reward > 0 && reward === own.rushDeckCount), Number(loss) * (source?.effectivePower ?? 0) / 8000,
    Number(gain) * (target?.effectivePower ?? 0) / 8000, Number(gain) * (target?.effectiveRange ?? 0) / 6,
    Number(breach) * rival.handCount / 10, Number(breach) * Number(field(rival).some(card => card.keywords.includes("intercept"))),
    Number(gain && rival.rushDeckCount <= 2), Number(gain && own.rushDeckCount <= 2), Number(pass) * (source?.effectivePower ?? 0) / 8000,
    Number(breach) * Number(source?.keywords.includes("airRaid")), Number(gain) * Number(source?.keywords.includes("quickAttack")),
    Number(loss && rival.rushDeckCount <= 2)];
}

export function practiceAttackFeatures(view: Input, command: GameCommandV2) {
  return attackFeatures(view, command, view.players[view.viewer], enemy(view));
}

export function rankPracticeAttack(view: Input, suggested: GameCommandV2, model: PracticeDevelopmentModel): GameCommandV2 {
  const own = view.players[view.viewer], rival = enemy(view);
  let selected = suggested, bestScore = -Infinity;
  for (const candidate of practiceAttackOptions(view, suggested)) {
    const features = attackFeatures(view, candidate, own, rival);
    let score = candidate === suggested ? model.incumbentMargin : 0;
    for (let i = 0; i < features.length; i++) score += features[i] * model.coefficients[i];
    if (score > bestScore) { selected = candidate; bestScore = score; }
  }
  return selected;
}

function payment(view: Input, required: number, choices: string[], conserve: number, tactical = 0): string[] | undefined {
  // Minimize lost board power for each reachable total, in projection order.
  const own = view.players[view.viewer];
  const reserve = new Set([...own.baseCards, ...own.baseCovered].map(c => c.instanceId));
  const covered = new Set(own.baseCovered.map(c => c.instanceId));
  const opposing = tactical ? enemy(view) : undefined;
  const visibleFoes = opposing ? lanes.map(zone => opposing.field[zone][0]) : [];
  if (required <= 0) return required === 0 ? [] : undefined;
  const plans = new Map([[0, { cost: 0, previous: null as PaymentSelection | null }]]);
  for (const card of view.decisionCards) {
    if (!card.paymentValue || !choices.includes(card.instanceId)) continue;
    const inReserve = reserve.has(card.instanceId);
    const deployablePower = card.effectiveRange > 0 ? strength(card) : 0;
    let loss = conserve === 0 ? (inReserve ? 1 : Math.max(10, strength(card)))
      : inReserve ? 1 + conserve * deployablePower / (covered.has(card.instanceId) ? 150 : 100)
        : Math.max(10, strength(card)) + (card.effectiveRange > 0 ? 1800 : 0);
    const lane = opposing && !inReserve ? lanes.find(zone => own.field[zone].some(ally => ally.instanceId === card.instanceId)) : undefined;
    if (lane && opposing) {
      const distances = publicDistances[lane];
      const exposed = visibleFoes.some((foe, i) => distances[i] <= card.effectiveRange
        && (!foe || card.keywords.includes("airRaid") || foe.effectivePower < card.effectivePower));
      const loot = card.keywords.includes("onslaught") || card.keywords.includes("combo") ? 2 : 1;
      const guards = visibleFoes.some((foe, i) => foe && foe.effectivePower <= card.effectivePower
        && !foe.keywords.includes("airRaid") && foe.effectiveRange >= distances[i]);
      loss += tactical * ((exposed ? loot * 1750 : -1450) + (guards && opposing.rushDeckCount <= 3 ? 2200 : 0)) / 100;
    }
    for (const [level, plan] of [...plans]) {
      const total = level + card.paymentValue;
      if (total > required) continue;
      const cost = plan.cost + loss;
      if (cost < (plans.get(total)?.cost ?? Infinity)) {
        plans.set(total, { cost, previous: { id: card.instanceId, previous: plan.previous } });
      }
    }
  }
  const plan = plans.get(required);
  if (!plan) return undefined;
  const ids: string[] = [];
  for (let selected = plan.previous; selected; selected = selected.previous) ids.push(selected.id);
  return ids.reverse();
}

type PaymentSelection = { id: string; previous: PaymentSelection | null };

type TargetDecision = Extract<NonNullable<Input["pendingDecision"]>, { kind: "EFFECT_TARGETS" }>;
const byId = (cards: VisibleCardV2[], id: string) => cards.find(c => c.instanceId === id);
const contains = (cards: VisibleCardV2[]) => (id: string) => Boolean(byId(cards, id));
const field = (player: Input["players"][number]) => Object.values(player.field).flat();
const enemy = (view: Input) => view.players[view.viewer === 0 ? 1 : 0];
const baseOpen = (side: Input["players"][number]) => side.baseCoveredCount + side.baseCards.length < 6;
const prunePayments = new Set(["genius-burden", "peerless-blade", "peerless-spear", "black-tongue",
  "amass-cosmos", "shaping-axe", "super-hunter", "psychokinesis-spike", "drain-cosmos", "red-eyes"]);
const handPayments = new Set(["guardian-of-earth", "exile-judgment", "elegant-choice",
  "einherjar-blessing", "banishing-bifrost", "annihilating-bifrost"]);

function best<T>(items: T[], score: (item: T) => number) {
  let value = -Infinity, result: T | undefined;
  for (const item of items) {
    const next = score(item);
    if (next > value) { value = next; result = item; }
  }
  return result;
}

// Read only the offered choices. In particular, a face-down opposing base card
// is just an opaque option. Never infer its identity from the choice token.
function targets(view: Input, d: TargetDecision, level: PracticeLevel, material: number): string[] {
  const advanced = level === "advanced";
  const own = view.players[view.viewer];
  const other = enemy(view);
  const cards = view.decisionCards;
  const options = d.choices;
  const resume = d.continuation;
  const effect = resume.kind === "RESUME_EFFECT_TARGETS" ? resume.effectId : resume.effect.effectId;
  const values = new Map(cards.map(c => [c.instanceId, strength(c)]));
  const value = (id: string) => values.get(id) ?? 0;
  const hand = contains(own.hand);
  const base = contains([...own.baseCovered, ...own.baseCards]);
  const basePayment = new Set([...own.baseCovered, ...own.baseCards].flatMap(card =>
    [card.instanceId, ...(view.attachments[card.instanceId] ?? [])]));
  const ally = contains(field(own));
  const opponent = contains([...field(other), ...other.baseCards]);
  const combat = view.combat;
  const fighting = (id: string) => combat?.attacker.cardId === id ||
    (combat?.target?.kind === "character" && combat.target.cardId === id);
  const priority = (id: string) => value(id) + (fighting(id) ? 12000 : 0);
  const ranked = (ids: string[], score: (id: string) => number) =>
    level === "easy" ? ids : [...ids].sort((a, b) => score(b) - score(a));
  const cost = (id: string) => -value(id);
  const zoneScore = (id: string) => id === "zone:base" ? -10000 : id === "zone:vanguard" ? 100 : 0;
  const modifier = material && advanced && (effect === "black-tongue" || effect === "psychokinesis-spike"
    || effect === "reversal-energy" || effect === "swarming-assault");
  const modifierGain = (card: VisibleCardV2) => {
    const source = resume.kind === "RESUME_EFFECT_TARGETS" ? resume.sourceCardId : resume.effect.sourceCardId;
    const reduction = effect === "black-tongue" && byId(own.field.vanguard, source) ? 3000
      : effect === "psychokinesis-spike" ? 500 : 1000;
    const enemySeat = view.viewer === 0 ? 1 : 0;
    const zone = lanes.find(zone => byId(other.field[zone], card.instanceId));
    if (!zone) return 0;
    if (card.effectivePower <= reduction) return 12000;
    const swing = (power: number) => {
      if (power > card.effectivePower || power < card.effectivePower - reduction) return 0;
      if (power === card.effectivePower) return 6000;
      if (power === card.effectivePower - reduction) return 4500;
      return 9000;
    };
    if (combat?.target?.kind === "character" && fighting(card.instanceId)) {
      return swing(combat.attacker.seat === view.viewer ? combat.attacker.power : combat.target.power);
    }
    let gain = 0;
    for (const lane of lanes) {
      const ally = own.field[lane][0];
      if (!ally || !ally.effectiveRange || (combat?.target && !fighting(ally.instanceId))) continue;
      if (battleDistanceV2(view.viewer, lane, enemySeat, zone) <= ally.effectiveRange) gain = Math.max(gain, swing(ally.effectivePower));
    }
    return gain;
  };

  // Score only public effects and the AI's own cards. Prefer paying with a
  // character that triggers on discard or prune, and finish a wounded enemy.
  const offeredScore = (id: string) => {
    const card = byId(cards, id);
    if (!card) return priority(id);
    if (handPayments.has(effect) && hand(id)) {
      const revive = card.effectIds.includes("reborn-from-hell") && (field(own).length < 4 || baseOpen(own));
      return cost(id) + (revive ? 9000 : 0);
    }
    if (prunePayments.has(effect) && byId(own.retreat, id)) {
      if (card.effectIds.includes("reversal-energy") && field(other).length) return 15000;
      if (card.effectIds.includes("to-the-rescue-draw")) return own.deckCount > 3 ? 9000 : -20000;
      return cost(id);
    }
    if (effect === "einherjar-blessing") return ally(id) ? priority(id) : -10000;
    if (modifier && opponent(id)) return value(id) + modifierGain(card) * material / 100;
    const damage = effect === "psychokinesis-spike" ? 500
      : ["annihilating-bifrost", "reversal-energy", "swarming-assault"].includes(effect) ? 1000 : 0;
    return priority(id) + (opponent(id) && card.effectivePower <= damage ? 10000 : 0);
  };

  if (d.choiceKind === "deck_reorder") {
    const ids = ranked(options.filter(id => !id.startsWith("split:")), value);
    return [...ids, "split:1"];
  }
  if (!d.max || (!advanced && d.min === 0)) return [];
  if (effect === "remote-specialization-attach") {
    const host = ranked(options.filter(id => ally(id) || base(id)), id =>
      priority(id) + (ally(id) ? 5000 : 0) - (view.attachments[id]?.length ? 2500 : 0))[0];
    const old = ranked((view.attachments[host] ?? []).filter(id => options.includes(id)), cost)[0];
    return old ? [host, old] : [host];
  }
  if (effect === "fire-support" || effect === "spider-ally-magik") {
    const first = ranked(options.filter(effect === "fire-support" ? hand : ally), cost)[0];
    return [first, ...ranked(options.filter(opponent), priority).slice(0, 1)];
  }
  if (effect === "widows-bite") {
    return [ranked(options.filter(ally), cost)[0], ranked(options.filter(id => basePayment.has(id)), cost)[0],
      ranked(options.filter(opponent), priority)[0]];
  }

  // These tuples come from the same validation predicates as the kernel.
  // Never enumerate the powerset of a hand, discard pile or deck.
  if (cards.some(card => card.requiredDiscards !== undefined)) {
    const payments = ranked(options.filter(hand), cost);
    const role = ranked(cards.filter(card => card.requiredDiscards !== undefined).map(c => c.instanceId), value)[0];
    const zone = ranked(options.filter(id => id.startsWith("zone:")), zoneScore)[0];
    return [...payments.slice(0, cards.find(c => c.instanceId === role)!.requiredDiscards), role, zone];
  }
  if (d.min === 1 && cards.some(card => card.costGroup !== undefined)) {
    const zone = ranked(options.filter(id => id.startsWith("zone:")), zoneScore)[0];
    const selected = new Map<number, string>();
    for (const id of ranked(cards.map(card => card.instanceId), value)) {
      const group = cards.find(c => c.instanceId === id)?.costGroup;
      if (group !== undefined && !selected.has(group)) selected.set(group, id);
    }
    return [zone, ...selected.values()];
  }
  const pairs: string[][] = [];
  const partnerZone = d.max === 3 && cards.some(card => card.partnerChoices)
    ? ranked(options.filter(id => id.startsWith("zone:")), zoneScore)[0] : undefined;
  const reinforcement = d.min === 1 && d.max === 3
    ? best(cards.filter(c => !c.destinationChoices && hand(c.instanceId)), strength)?.instanceId : undefined;
  for (const card of cards) {
    const id = card.instanceId;
    for (const tuple of card.placementOptions ?? []) pairs.push(tuple);
    for (const to of card.destinationChoices ?? []) {
      if (d.max === 2) pairs.push([id, to]);
      else if (advanced && reinforcement) pairs.push([id, reinforcement, to]);
    }
    if (card.selectableAlone) pairs.push([id]);
    for (const otherId of card.partnerChoices ?? []) {
      if (d.max === 2) pairs.push([id, otherId]);
      else if (partnerZone) pairs.push([id, otherId, partnerZone]);
    }
  }
  if (pairs.length) {
    const score = (id: string) => {
      if (id.startsWith("zone:")) return zoneScore(id);
      if (advanced && (handPayments.has(effect) || prunePayments.has(effect))) return offeredScore(id);
      if (opponent(id)) return priority(id);
      if (effect === "quantum-rewind" || effect === "rewind-witch-pair" ||
          effect === "suppression-device-hulk" || effect === "phoenix-host-return") return cost(id);
      if (id === reinforcement || (d.choiceKind === "mixed" && d.max === 2)) return value(id);
      return hand(id) || base(id) ? cost(id) : priority(id);
    };
    return level === "easy" ? pairs[0] : best(pairs, ids => ids.reduce((v, id) => v + score(id), 0))!;
  }
  // When placement is optional, a standalone answer can only be a
  // projected payment. A hand card or an empty slot cannot pay the cost.
  if (d.min === 1 && d.max === 3) {
    const payments = cards.filter(card => card.destinationChoices !== undefined);
    if (payments.length) return ranked(payments.map(card => card.instanceId), cost).slice(0, 1);
  }
  if (d.min > 2) {
    // Compound costs with a fixed number of cards from each zone.
    const take = (filter: (id: string) => boolean, n: number) => ranked(options.filter(filter), cost).slice(0, n);
    if (effect === "pym-arrow-hawkeye") return [...take(hand, 2), ranked(options.filter(opponent), priority)[0]];
    if (effect === "shadowing-panther") return [...take(id => basePayment.has(id), 2), take(ally, 1)[0]];
    if (effect === "spider-nemesis-vulture-move") return take(hand, 3);
    const zone = ranked(options.filter(id => id.startsWith("zone:")), zoneScore)[0];
    if (zone && cards.some(card => card.costGroup !== undefined)) {
      const groups = new Map<number, string>();
      for (const id of ranked(options.filter(id => !id.startsWith("zone:")), cost)) {
        const group = cards.find(card => card.instanceId === id)?.costGroup;
        if (group !== undefined && !groups.has(group)) groups.set(group, id);
        if (groups.size === d.min - 1) break;
      }
      return [...groups.values(), zone];
    }
    if (zone) return [...take(id => !id.startsWith("zone:"), d.min - 1), zone];
  }
  const discard = effect.endsWith("-discard") || effect === "full-call" || effect === "killing-intent-hulk";
  const score = (id: string) => {
    if (id.startsWith("zone:")) return zoneScore(id);
    if (discard) return cost(id);
    if (effect === "mischief-attach" && opponent(id)) return priority(id) + 30000;
    if (effect === "underground-voice") return value(id) - (byId(cards, id)?.effectiveRange ?? 0) * 10000;
    if (advanced && (handPayments.has(effect) || prunePayments.has(effect)
        || effect === "swarming-assault" || effect === "reversal-energy")) return offeredScore(id);
    return priority(id);
  };
  const choices = ranked(options, score);
  return choices.slice(0, d.min || 1);
}

const cheapOptional = new Set(["farewell-gift", "attachment-self-destruct", "equivalent-exchange-attach",
  "battlefield-recovery", "emergency-call", "quantum-siphon"]);

function worthwhileOptional(view: Input, effect: string, source: string) {
  const own = view.players[view.viewer], other = enemy(view);
  const foes = field(other);
  const front = own.field.vanguard.some(c => c.instanceId === source);
  switch (effect) {
    case "mystic-reversal-retreat": return foes.some(c => c.effectiveLevel === 3);
    // The public prompt hides the trigger payload. Avoid repeatedly
    // exchanging Silk with another copy in the void.
    case "multiverse-sense-void-return": return !own.void.some(c => c.definitionId.startsWith("SP01-070-"));
    case "banishing-judgment":
    case "giant-crash": return baseOpen(other) && foes.some(c => !c.moveRestriction && c.effectiveLevel <= 3);
    case "exile-judgment": return own.hand.length >= 2 && baseOpen(other)
      && [...other.field.flankLeft, ...other.field.flankRight].some(c => !c.moveRestriction);
    case "guardian-of-earth": {
      // The seat projection deliberately omits the triggering event. Risk
      // two discards only if every possible visible entrant has a match.
      const entrants = [...foes, ...other.baseCards];
      return own.hand.length >= 3 && field(own).length < 4 && entrants.length > 0
        && entrants.every(c => own.retreat.some(r => r.definitionId.startsWith("SD05-")
          && r.level === c.effectiveLevel && !r.keywords.includes("unique")));
    }
    case "astral-return": return (field(own).length < 4 || baseOpen(own))
      && own.retreat.some(c => c.effectIds.some(id =>
        ["elegant-choice", "sanctum-guardian", "mystic-reversal"].includes(id)));
    case "genius-burden": return foes.some(c => c.effectiveLevel <= 4);
    case "peerless-blade": return front && foes.some(c => c.effectiveLevel <= 5 && c.effectivePower < c.power);
    case "peerless-spear": return front && foes.some(c => c.effectiveRange === 0);
    case "shaping-axe": return foes.some(c => c.effectiveRange > 0);
    case "black-tongue":
    case "swarming-assault": return foes.length > 0;
    case "super-hunter": return other.retreat.length > 0;
    default: return true;
  }
}

function decide(view: Input, level: PracticeLevel, weights: PracticeWeights): GameCommandV2 | null {
  const d = view.pendingDecision;
  if (!d || d.actor !== view.viewer) return null;
  const own = view.players[view.viewer];
  const advanced = level === "advanced";
  if (d.kind === "MULLIGAN") {
    if (!view.availableActions.includes("SUBMIT_MULLIGAN")) return null;
    if (advanced && weights.openingCurve) {
      const offered = own.hand.filter(card => d.choices.includes(card.instanceId));
      return { type: "SUBMIT_MULLIGAN", cardIds: curveMulligan(view, offered, d.max, weights.openingCurve) };
    }
    const expensive = own.hand.filter(c => c.effectiveLevel >= 4 && d.choices.includes(c.instanceId));
    const keep = own.hand.length - expensive.length >= 2 ? best(expensive, strength) : undefined;
    const cardIds = advanced ? expensive.filter(c => c !== keep).slice(0, d.max).map(c => c.instanceId) : [];
    return { type: "SUBMIT_MULLIGAN", cardIds };
  }
  if (!view.availableActions.includes("ANSWER_DECISION")) return null;
  const answer = (cardIds: string[]): GameCommandV2 | null => cardIds.length >= d.min && cardIds.length <= d.max &&
    new Set(cardIds).size === cardIds.length && cardIds.every(id => (d.choices as string[]).includes(id))
    ? { type: "ANSWER_DECISION", decisionId: d.id, cardIds } : null;
  switch (d.kind) {
    case "SUMMON_PAYMENT": {
      const ids = payment(view, d.requiredLevel, d.choices, advanced ? weights.conserveSummonCost : 0,
        advanced ? weights.tacticalPayment : 0);
      return ids ? answer(ids) : null;
    }
    case "SUMMON_DESTINATION": {
      const source = byId(own.hand, d.continuation.cardId);
      const open = lanes.filter(zone => d.choices.includes(`zone:${zone}`));
      const combat = view.combat;
      const target = combat?.target;
      if (combat && advanced && weights.responseTactics && d.continuation.summonKind === "battle_response"
        && target?.kind === "breach" && target.seat === view.viewer && open.includes(target.zone)) {
        const attacker = byId(field(enemy(view)), combat.attacker.cardId);
        if (!attacker?.keywords.includes("airRaid")) return answer([`zone:${target.zone}`]);
      }
      const placement = advanced && weights.positionAwareness > 0 && source
        ? best(open, zone => positionValue(view, source, zone, weights.positionAwareness)) : undefined;
      return answer([placement ? `zone:${placement}` : d.choices.find(id => id !== "zone:base") ?? d.choices[0]]);
    }
    case "OPTIONAL_EFFECT": {
      const effect = d.continuation.effect.effectId;
      const enoughDeck = own.deckCount > (effect === "quantum-siphon" ? 4 : 2);
      const resolve = level !== "easy" && enoughDeck && (cheapOptional.has(effect) ||
        (advanced && worthwhileOptional(view, effect, d.continuation.effect.sourceCardId) && effect !== "full-call" &&
          (effect !== "fire-support" || field(enemy(view)).some(c => c.effectiveLevel <= 5))));
      return answer([resolve ? "resolve" : "skip"]);
    }
    case "ORDER_CONTINUOUS": return answer([...d.continuation.currentEffects]
      .sort((a, b) => a.value - b.value).map(item => item.id));
    case "ORDER_TRIGGERS": return answer([...d.choices]);
    case "DISCARD_TO_LIMIT": {
      const cards = new Map(view.decisionCards.map(c => [c.instanceId, c]));
      const choices = [...d.choices];
      if (level !== "easy") choices.sort((a, b) => strength(cards.get(a)) - strength(cards.get(b)));
      return answer(choices.slice(0, d.min));
    }
    case "EFFECT_TARGETS": return answer(targets(view, d, level, weights.materialTargets));
  }
}

// Limit proactive play to actions which consume a resource, change the source
// zone or are usage-gated. A new repeatable effect must not stall the room.
const tacticalEffects = new Set([
  "machine-load", "machine-detonation", "equivalent-exchange-detach", "rage-out-of-control",
  "red-room-attach", "pulse-specialization-attach", "conductive-surge-thor", "agent-foresight-reveal",
  "assemble-pulse-iron-man", "astral-visitor", "spider-nemesis-morbius-return", "phoenix-host-return",
]);
const combatEffects = new Set(["remote-specialization-attach", "melee-specialization-attach", "mischief-attach",
  "flash-arrow", "flash-arrow-hawkeye", "shadow-agent-widow-response", "central-control-hulkbuster"]);

// A legal activation may have only its cost left. Keep a card in reserve,
// don't spend a battle bonus on the opening turn and never trade away the
// source just because a cost-only resolution would be legal.
function starterAction(view: Input, source: VisibleCardV2 | undefined, effect: string) {
  if (!source || !["psychokinesis-spike", "elegant-choice", "einherjar-blessing",
    "annihilating-bifrost", "banishing-bifrost"].includes(effect)) return false;
  const own = view.players[view.viewer], other = enemy(view);
  const foes = field(other);
  if (effect === "psychokinesis-spike") {
    // The public projection has no trait list. Avoid a mandatory draw from
    // a nearly empty deck if the only eligible payment could be the Chariot.
    return foes.length > 0 && own.deckCount > 3 && own.retreat.length > 0
      && (view.turnNumber > 1 || foes.some(c => c.effectivePower <= 500));
  }
  if (own.hand.length < 2) return false;
  if (effect === "banishing-bifrost") return baseOpen(other)
    && foes.some(c => !c.moveRestriction && c.effectivePower <= source.effectivePower);
  if (view.turnNumber === 1) return false;
  if (effect === "elegant-choice") return source.effectiveRange > 0;
  if (effect === "einherjar-blessing") return foes.length > 0 || field(own).some(c => c.effectiveRange < 2);
  return foes.length > 0;
}

function activation(view: Input, response: boolean): GameCommandV2 | undefined {
  if (!view.availableActions.includes("ACTIVATE_EFFECT")) return undefined;
  const own = view.players[view.viewer];
  const combat = view.combat;
  let allies: VisibleCardV2[] | undefined;
  for (const action of view.legalActions) {
    if (action.type !== "ACTIVATE_EFFECT") continue;
    const { sourceCardId } = action;
    for (const effectId of action.effectIds) {
      if (response) {
        if (!combat?.target || !combatEffects.has(effectId)) continue;
        if (combat.target.kind === "breach" && combat.attacker.seat === view.viewer) continue;
        if (combat.target.kind === "character") {
          const margin = combat.attacker.power - combat.target.power;
          if ((combat.attacker.seat === view.viewer ? margin : -margin) > 0) continue;
        }
        if (effectId.endsWith("-specialization-attach") &&
            (sourceCardId === combat.attacker.cardId ||
              (combat.target.kind === "character" && sourceCardId === combat.target.cardId))) continue;
      } else {
        allies ??= field(own);
        const ownField = allies;
        const use = tacticalEffects.has(effectId)
          || starterAction(view, byId(ownField, sourceCardId), effectId)
          || ((effectId === "machine-tide" || effectId === "grappling-arrow") && own.deckCount > 7)
          || (effectId === "underground-voice" && ownField.some(c => c.effectiveRange < 2))
          || (effectId === "freedom-inspiration" && own.baseCoveredCount > 1)
          || (effectId === "hydra-commander-move" && own.baseCards.length > 0 && ownField.length < 4)
          || (effectId === "widows-bite" && ownField.length > 1 && field(enemy(view)).some(c =>
            c.effectiveLevel <= 5 && ownField.some(a => strength(c) > strength(a) + 2000)));
        if (!use || (effectId === "pulse-specialization-attach" && own.hand.length < 3)) continue;
      }
      return { type: action.type, sourceCardId, effectId };
    }
  }
}

function tacticalResponse(view: Input, weights: PracticeWeights): GameCommandV2 {
  const own = view.players[view.viewer], opposing = enemy(view);
  const combat = view.combat;
  const defending = !!combat && combat.attacker.seat !== view.viewer;
  const target = combat?.target;
  const attacker = combat ? byId(field(defending ? opposing : own), combat.attacker.cardId) : undefined;
  const attackerPower = combat?.attacker.power ?? 0;
  const defender = target?.kind === "character" && target.seat === view.viewer
    ? byId(field(own), target.cardId) : undefined;
  const rush = opposing.rushDeckCount;
  const breach = target?.kind === "breach" && defending ? target : undefined;
  const breachCost = rush <= 2 ? 13500 : 5200;
  const award = (defense: number | null) => battleNumbersV2(attackerPower, defense, attacker?.keywords ?? [], rush).rushCount;
  const pressing = breach ? award(null) === rush : false;
  if (defending && target) {
    const current = award(target.kind === "character" ? target.power : null);
    const quick = attacker?.keywords.includes("quickAttack");
    const trade = (card: VisibleCardV2 | undefined) => {
      if (!card) return 0;
      const power = card.effectivePower;
      return (power > attackerPower || (power === attackerPower && !quick) ? strength(attacker) * 0.75 : 0)
        - (power <= attackerPower ? strength(card) : 0);
    };
    const currentTrade = trade(defender);
    const options = view.legalActions.filter(action => action.type === "ACTIVATE_KEYWORD");
    const interceptValue = (action: typeof options[number]) => {
      const card = byId(field(own), action.sourceCardId);
      if (!card) return -Infinity;
      return (current - award(card.effectivePower)) * breachCost + trade(card) - currentTrade - 350;
    };
    const intercept = best(options, interceptValue);
    if (intercept && interceptValue(intercept) > 0) return intercept;
  }

  const summoned = view.legalActions.filter(action => action.type === "SUMMON_CHARACTER");
  const otherBreach = breach && combat && lanes.some(zone => zone !== breach.zone && !own.field[zone].length
    && battleDistanceV2(combat.attacker.seat, combat.attacker.zone, view.viewer, zone) <= combat.attacker.range);
  const entryValue = weights.enterEffectValue && summoned.some(action => action.requiresPayment) && !breach
    ? entryEffectScorer(view) : undefined;
  const take = (action: typeof summoned[number]) => {
    const card = byId(own.hand, action.cardId);
    if (!card) return undefined;
    const canBlock = breach && !attacker?.keywords.includes("airRaid") && action.destinations.includes(breach.zone);
    const block = canBlock && !otherBreach ? (award(null) - award(card.effectivePower)) * breachCost : 0;
    if (action.requiresPayment) {
      // A paid reaction opens its own fee and placement decisions.
      const entry = entryValue?.(card, undefined, true) ?? 0;
      if (block > 0 && pressing && own.baseCoveredCount >= card.effectiveLevel) {
        return { command: { type: action.type, cardId: action.cardId } as GameCommandV2, value: block - card.effectiveLevel * 700 };
      }
      if (!breach && entry >= 0.5 && own.baseCoveredCount >= card.effectiveLevel) {
        return { command: { type: action.type, cardId: action.cardId } as GameCommandV2, value: 2100 * entry };
      }
      return undefined;
    }
    const open = action.destinations.filter(zone => zone !== "base");
    const lane = canBlock ? breach.zone : best(open, zone => positionValue(view, card, zone, 70));
    if (!lane) return undefined;
    const lost = canBlock && card.effectivePower <= attackerPower ? strength(card) : 0;
    const body = card.effectiveRange > 0 ? strength(card) * 0.68 : strength(card) * 0.2;
    const reserve = view.flow.kind === "TURN_RESPONSE" ? 800 : defending ? 1800 : 2500;
    return { command: { type: action.type, cardId: action.cardId, destination: lane } as GameCommandV2, value: body + block - lost - reserve };
  };
  const options = summoned.flatMap(action => {
    const option = take(action);
    return option ? [option] : [];
  });
  const selected = best(options, option => option.value);
  if (selected && selected.value > 0) return selected.command;
  return activation(view, true) ?? { type: "PASS_PRIORITY" };
}

function turnEndReaction(view: Input, weight: number): GameCommandV2 | undefined {
  const own = view.players[view.viewer];
  const opposing = enemy(view);
  let selected: GameCommandV2 | undefined;
  let bestScore = 0;
  let position: ReturnType<typeof developmentPositionScorer> | undefined;
  for (const action of view.legalActions) {
    if (action.type !== "SUMMON_CHARACTER" || action.requiresPayment) continue;
    const card = byId(own.hand, action.cardId);
    if (!card) continue;
    for (const lane of action.destinations) {
      if (lane === "base") continue;
      position ??= developmentPositionScorer(view, 1);
      const reach = position(card, lane);
      const early = view.turnNumber <= 2 && !own.field.vanguard.length ? 450 : 0;
      const penalty = (card.effectiveRange > 0 ? 900 : 2300) + (own.handCount <= 2 ? 1000 : 0);
      const protect = opposing.rushDeckCount <= 2 && card.keywords.includes("intercept") ? 1800 : 0;
      const score = strength(card) * 0.4 + early + protect + reach * weight * 200 - penalty;
      if (score <= bestScore) continue;
      bestScore = score;
      selected = { type: action.type, cardId: action.cardId, destination: lane };
    }
  }
  return selected;
}

// Maximize how many roles have the range to reach the opposing vanguard.
// Place high-power roles first if they compete for the same rank.
function formation(view: Input): Record<FieldZoneV2, string | null> {
  const layout = { vanguard: null, flankLeft: null, flankRight: null, rear: null } as Record<FieldZoneV2, string | null>;
  const cards = field(view.players[view.viewer]);
  for (const zone of lanes) {
    const distance = zone === "vanguard" ? 1 : zone === "rear" ? 3 : 2;
    const choice = best(cards, c => c.effectiveRange < distance ? -100000 + strength(c)
      : strength(c) - 10000 * Math.min(c.effectiveRange, 3));
    if (!choice) break;
    layout[zone] = choice.instanceId;
    cards.splice(cards.indexOf(choice), 1);
  }
  return layout;
}

const zones = ["vanguard", "flankLeft", "flankRight", "rear"] as const;
const orders = zones.flatMap(a => zones.filter(b => b !== a).flatMap(b =>
  zones.filter(c => c !== a && c !== b).map(c => [a, b, c, zones.find(d => d !== a && d !== b && d !== c)!])));
const formationAssignments = [0, 1, 2, 3, 4].map(count => {
  const distinct = new Map<string, number[]>();
  for (const order of orders) {
    const lineup = [-1, -1, -1, -1];
    for (let i = 0; i < count; i++) lineup[laneIndex[order[i]]] = i;
    const key = lineup.join(",");
    if (!distinct.has(key)) distinct.set(key, lineup);
  }
  return [...distinct.values()];
});

function positionValue(view: Input, card: VisibleCardV2, lane: FieldZoneV2, awareness: number) {
  const actor = view.viewer;
  const foe = actor === 0 ? 1 : 0;
  const own = view.players[actor];
  const opposing = view.players[foe];
  const distances = publicDistances[lane];
  const ownAward = Math.min(own.rushDeckCount, card.keywords.includes("onslaught") ? 2 : 1);
  const airRaid = card.keywords.includes("airRaid");
  const assault = card.keywords.includes("assault");
  let attack = 0, danger = 0;
  for (let i = 0; i < lanes.length; i++) {
    const zone = lanes[i];
    const target = opposing.field[zone][0];
    if (card.effectiveRange >= distances[i]) {
      const wins = !!target && card.effectivePower > target.effectivePower;
      const breach = !target || airRaid || (wins && assault);
      attack = Math.max(attack, (breach ? ownAward * 2200 : 0) + (wins ? strength(target) * 0.25 : 0));
    }
    if (target && target.effectiveRange >= publicDistances[zone][laneIndex[lane]] && !target.keywords.includes("airRaid")) {
      const loses = target.effectivePower > card.effectivePower;
      const prevented = loses && target.keywords.includes("assault") ? 0
        : Math.min(opposing.rushDeckCount, target.keywords.includes("onslaught") ? 2 : 1) * 2600;
      danger = Math.max(danger, prevented - (loses ? strength(card) * 0.35 : 0));
    }
  }
  return attack + awareness * danger / 100 + (lane === "vanguard" ? 100 : 0);
}

// Estimate the opportunity cost using only visible owned cards. The core still
// supplies the exact eligible payments and destination choices after selection.
function developmentCosts(view: Input, investment: number) {
  const own = view.players[view.viewer];
  const costs = [0, ...Array<number>(12).fill(Infinity)];
  const add = (points: number, price: number) => {
    if (points < 1 || points >= costs.length) return;
    for (let total = costs.length - 1; total >= points; total--) {
      costs[total] = Math.min(costs[total], costs[total - points] + price);
    }
  };
  for (const card of own.baseCovered) add(1, 550 + strength(card) * 0.12);
  for (const card of own.baseCards) add(card.effectiveLevel, 300 + strength(card) * 0.4);
  for (const card of field(own)) add(card.effectiveLevel, strength(card) + (card.effectiveRange > 0 ? 2000 : 0));
  return (level: number) => (costs[level] ?? Infinity) * investment / 100;
}

function tempoDevelopment(view: Input, weights: PracticeWeights): GameCommandV2 | undefined {
  const own = view.players[view.viewer];
  const others = enemy(view);
  const moves = view.legalActions.filter(action => action.type === "MOVE_BATTLE_BASE").filter(action => action.from === "base");
  const paidCost = developmentCosts(view, weights.boardInvestment || 100);
  const candidates: { command: GameCommandV2; value: number }[] = [];
  const addCard = (card: VisibleCardV2 | undefined, action: typeof moves[number] | Extract<Input["legalActions"][number], { type: "SUMMON_CHARACTER" }>, cost: number) => {
    if (!card || !Number.isFinite(cost)) return;
    const open = action.destinations.filter(zone => zone !== "base");
    const lane = best(open, zone => positionValue(view, card, zone, weights.positionAwareness || 100));
    if (!lane) return;
    const reach = positionValue(view, card, lane, weights.positionAwareness || 100);
    const early = view.turnNumber <= 2 ? 450 : 0;
    const value = strength(card) * 0.62 + reach * weights.boardTempo / 100 + early - cost;
    const command: GameCommandV2 = action.type === "MOVE_BATTLE_BASE"
      ? { type: action.type, cardId: action.cardId, from: action.from, destination: lane }
      : action.requiresPayment ? { type: action.type, cardId: action.cardId }
        : { type: action.type, cardId: action.cardId, destination: lane };
    candidates.push({ command, value });
  };
  for (const move of moves) {
    addCard(byId(own.baseCards, move.cardId), move, 300);
  }
  for (const action of view.legalActions) {
    if (action.type !== "SUMMON_CHARACTER") continue;
    const card = byId(own.hand, action.cardId);
    if (card) addCard(card, action, action.requiresPayment ? paidCost(card.effectiveLevel) + 800 : 650);
  }
  if (own.deckCount > 1) {
    const deploys = view.legalActions.filter(action => action.type === "DEPLOY_BASE");
    const material = best(deploys, action => {
      const card = byId(own.hand, action.cardId);
      return card ? -strength(card) - (card.effectiveLevel <= 3 && card.effectiveRange ? weights.deployPlayablePenalty : 0) : -Infinity;
    });
    if (material) candidates.push({ command: material, value: 1800 + (own.baseCoveredCount < 2 ? 550 : 0) - (own.deckCount < 8 ? 2100 : 0) });
  }
  const choice = best(candidates, candidate => candidate.value);
  // When the opposing attack can end the game, keep developing any positive
  // defender even if a more valuable long-term play is currently unavailable.
  return choice && choice.value > (others.rushDeckCount <= 2 ? 0 : 250) ? choice.command : undefined;
}

// Compare the 24 arrangements on the public board. Reuse the core's field
// distances and combat arithmetic. Effects and responses still resolve normally.
function practiceFormation(view: Pick<BattleViewV2, "players" | "viewer">, trade: number) {
  const actor = view.viewer;
  const enemy = actor === 0 ? 1 : 0;
  const own = view.players[actor];
  const opposing = view.players[enemy];
  const rush = own.rushDeckCount;
  const ownCards = zones.flatMap(zone => own.field[zone]);
  const estimate = (card: VisibleCardV2, zone: FieldZoneV2) => {
    let breach = 0, net = 0;
    for (const targetZone of zones) {
      if (battleDistanceV2(actor, zone, enemy, targetZone) > card.effectiveRange) continue;
      const target = opposing.field[targetZone][0];
      if (!target || card.keywords.includes("airRaid")) breach = Math.min(rush, card.keywords.includes("onslaught") ? 2 : 1);
      if (!target) continue;
      const fight = battleNumbersV2(card.effectivePower, target.effectivePower, card.keywords, rush);
      breach = Math.max(breach, fight.rushCount);
      if (fight.won) net = Math.max(net, target.effectivePower + target.effectiveRange * 200);
      else if (fight.tied && fight.protectedByQuickAttack) net = Math.max(net, target.effectivePower);
    }
    const attacks = card.keywords.includes("combo") ? 2 : 1;
    return attacks * breach * (rush <= 2 ? 16000 : 8000) + net * trade / 100;
  };
  const values = ownCards.map(card => Object.fromEntries(zones.map(zone => [zone, estimate(card, zone)])));
  const layout: Record<FieldZoneV2, string | null> = { vanguard: null, flankLeft: null, flankRight: null, rear: null };
  let best = -Infinity;
  for (const order of orders) {
    let value = values.reduce((total, card, index) => total + card[order[index]], 0);
    const front = order.indexOf("vanguard");
    if (ownCards[front]) value += Math.min(ownCards[front].effectivePower, 8000) * 0.12 + 250;
    if (value <= best) continue;
    best = value;
    order.forEach((zone, index) => { layout[zone] = ownCards[index]?.instanceId ?? null; });
  }
  return layout;
}

function coveredFormation(view: Input, coverage: number) {
  const own = view.players[view.viewer], rival = enemy(view);
  const enemySeat = view.viewer === 0 ? 1 : 0;
  const allies = field(own);
  const foes = zones.map(zone => rival.field[zone][0]);
  const pressure = rival.rushDeckCount <= 3 ? 1.45 : 1;
  const targetDistances = zones.map(from => zones.map(to => battleDistanceV2(view.viewer, from, enemySeat, to)));
  // The printed ranks are reused in reverse to estimate the next attack.
  const attackReward = own.rushDeckCount <= 2 ? 8500 : 4300;
  const allowed = allies.map(card => {
    const raid = card.keywords.includes("airRaid");
    const assault = card.keywords.includes("assault");
    const hits = card.keywords.includes("onslaught") ? 2 : 1;
    const combo = card.keywords.includes("combo") ? 2 : 1;
    return targetDistances.map((distances, slot) => {
      let attack = 0;
      let blocked = 0;
      for (let j = 0; j < zones.length; j++) {
        const enemy = foes[j];
        if (distances[j] <= card.effectiveRange) {
          const gain = !enemy || raid ? attackReward * hits
            : card.effectivePower > enemy.effectivePower ? strength(enemy) * 0.52 + (assault ? attackReward * hits : 0) : 0;
          attack = Math.max(attack, gain);
        }
        if (!enemy || targetDistances[slot][j] > enemy.effectiveRange || enemy.keywords.includes("airRaid")) continue;
        const sturdy = card.effectivePower >= enemy.effectivePower;
        if (!sturdy && enemy.keywords.includes("assault")) continue;
        const threat = enemy.keywords.includes("onslaught") ? 2 : 1;
        blocked = Math.max(blocked, threat * (sturdy ? 3100 : 1500));
      }
      return attack * combo + blocked * coverage * pressure / 100
        + (slot === 0 ? Math.min(card.effectivePower, 7500) * 0.07 : 0);
    });
  });
  const indexes = { vanguard: 0, flankLeft: 1, flankRight: 2, rear: 3 } as const;
  let selected = orders[0], bestValue = -Infinity;
  for (const permutation of orders) {
    let value = 0;
    for (let i = 0; i < allies.length; i++) value += allowed[i][indexes[permutation[i]]];
    if (value > bestValue) { selected = permutation; bestValue = value; }
  }
  const layout: Record<FieldZoneV2, string | null> = { vanguard: null, flankLeft: null, flankRight: null, rear: null };
  allies.forEach((card, i) => { layout[selected[i]] = card.instanceId; });
  return layout;
}

// Estimate scoring attacks for a layout in sequence. A safe combat can
// remove a defender before another role can reach that same lane.
function chainFormation(view: Input, weight: number) {
  const own = view.players[view.viewer], rival = enemy(view);
  const allies = field(own);
  if (allies.length < 2) return formation(view);
  const foes = lanes.map(zone => rival.field[zone][0]);
  const scoreRush = own.rushDeckCount <= 2 ? 8500 : 4700;
  const danger = rival.rushDeckCount <= 2 ? 5200 : 1500;
  const board = allies.map(card => lanes.map(zone => {
    const distances = publicDistances[zone];
    const raid = card.keywords.includes("airRaid");
    const assault = card.keywords.includes("assault");
    const hits = card.keywords.includes("onslaught") ? 2 : 1;
    let reach = 0, canWin = 0, threats = 0;
    for (let i = 0; i < lanes.length; i++) {
      const defender = foes[i];
      if (distances[i] <= card.effectiveRange) {
        reach |= 1 << i;
        if (defender && card.effectivePower > defender.effectivePower) canWin |= 1 << i;
      }
      if (defender && publicDistances[lanes[i]][laneIndex[zone]] <= defender.effectiveRange
        && card.effectivePower >= defender.effectivePower && !defender.keywords.includes("airRaid")) threats |= 1 << i;
    }
    return { reach, canWin, threats, hits, raid, assault, combo: card.keywords.includes("combo") };
  }));
  const occupied = foes.reduce((mask, card, i) => card ? mask | (1 << i) : mask, 0);
  const power = foes.map(card => strength(card));
  let bestValue = -Infinity;
  const choices = formationAssignments[allies.length];
  let selected = choices[0];
  for (const lineup of choices) {
    let defending = 0, needed = own.rushDeckCount, present = occupied, value = 0;
    for (let zone = 0; zone < lanes.length; zone++) {
      const index = lineup[zone];
      if (index < 0) continue;
      const { reach, canWin, threats, hits, raid, assault, combo } = board[index][zone];
      defending |= threats;
      for (let shot = 0; shot < (combo ? 2 : 1); shot++) {
        if ((reach & ~present) || (raid && reach)) {
          value += Math.min(hits, needed) * scoreRush;
          needed = Math.max(0, needed - hits);
          continue;
        }
        const beatable = canWin & present;
        let target = -1;
        for (let i = 0; i < lanes.length; i++) {
          if ((beatable & (1 << i)) && (target < 0 || power[i] > power[target])) target = i;
        }
        if (target < 0) continue;
        present &= ~(1 << target);
        value += power[target] * 0.5;
        if (assault) {
          value += Math.min(hits, needed) * scoreRush;
          needed = Math.max(0, needed - hits);
        }
      }
    }
    for (let i = 0; i < lanes.length; i++) {
      if ((defending & present & (1 << i))) value += danger * weight / 100;
    }
    if (lineup[0] >= 0) value += Math.min(allies[lineup[0]].effectivePower, 8000) * 0.12;
    if (value > bestValue) { selected = lineup; bestValue = value; }
  }
  const layout: Record<FieldZoneV2, string | null> = { vanguard: null, flankLeft: null, flankRight: null, rear: null };
  lanes.forEach((zone, i) => { if (selected[i] >= 0) layout[zone] = allies[selected[i]].instanceId; });
  return layout;
}

function planAttack(view: Input, attack: Extract<Input["legalActions"][number], { type: "DECLARE_ATTACK" }>,
  followup: number, protection: number): GameCommandV2 | undefined {
  const { battle, combat, viewer } = view;
  if (!combat || !battle) return undefined;
  const own = view.players[viewer], rival = enemy(view);
  const enemySeat = viewer === 0 ? 1 : 0;
  const source = own.field[combat.attacker.zone][0];
  if (!source) return undefined;
  const optionToPass = view.flow.kind === "BATTLE_ATTACK" && view.availableActions.includes("PASS_ATTACK_OPPORTUNITY");
  const rush = own.rushDeckCount;
  const reward = rush <= 2 ? 9500 : 5200;
  const subsequent = battle.order.slice(battle.cursor + 1).filter(zone => own.field[zone][0]?.effectiveRange > 0);
  const opponents = lanes.map(zone => ({ zone, defender: rival.field[zone][0] }));
  const defenseValue = protection ? (card: VisibleCardV2, zone: FieldZoneV2) => {
    const counter = card.keywords.includes("assault");
    const airRaid = card.keywords.includes("airRaid");
    const values = publicDistances[zone];
    let threat = 0;
    for (let i = 0; i < lanes.length; i++) {
      if (values[i] > card.effectiveRange) continue;
      const ally = own.field[lanes[i]][0];
      if (!ally || airRaid) threat = Math.max(threat, 1);
      else if (card.effectivePower > ally.effectivePower) threat = Math.max(threat, counter ? 1 : 0.4);
    }
    return threat * (card.keywords.includes("onslaught") ? 2 : 1)
      * (card.keywords.includes("combo") ? 1.5 : 1) * protection * (rival.rushDeckCount <= 2 ? 65 : 35);
  } : undefined;
  const forecast = (zone: FieldZoneV2) => {
    const card = own.field[zone][0];
    const breach = Math.min(rush, card.keywords.includes("onslaught") ? 2 : 1) * reward;
    const airRaid = card.keywords.includes("airRaid");
    const assault = card.keywords.includes("assault");
    let bestKnown = 0;
    const blocked = new Set<string>();
    for (const { zone: opposingZone, defender } of opponents) {
      if (battleDistanceV2(viewer, zone, enemySeat, opposingZone) > card.effectiveRange) continue;
      if (!defender || airRaid) return { breach, bestKnown: breach, blocked };
      blocked.add(defender.instanceId);
      if (card.effectivePower > defender.effectivePower) {
        bestKnown = Math.max(bestKnown, strength(defender) * 0.52 + (assault ? reward : 0));
      }
    }
    return { breach, bestKnown, blocked };
  };
  const later = subsequent.map(forecast);
  const repeat = source.keywords.includes("combo") && !battle.attackedCardIds.includes(source.instanceId) ? forecast(combat.attacker.zone) : undefined;
  const opportunity = (removed: string | undefined, lost: boolean) => {
    const unlocked = (attack: ReturnType<typeof forecast>) => removed && attack.blocked.has(removed)
      ? Math.max(0, attack.breach - attack.bestKnown) : 0;
    return later.reduce((value, attack) => value + unlocked(attack), 0) + (repeat ? lost ? -repeat.bestKnown : unlocked(repeat) : 0);
  };
  const intercept = best(opponents.filter(({ zone, defender }) => defender?.keywords.includes("intercept")
    && battleDistanceV2(viewer, combat.attacker.zone, enemySeat, zone) <= combat.attacker.range), slot => strength(slot.defender))?.defender;
  let value = optionToPass ? 0 : -Infinity;
  let chosen: GameCommandV2 | undefined = optionToPass ? { type: "PASS_ATTACK_OPPORTUNITY", attackerId: attack.attackerId } : undefined;
  for (const target of attack.targets) {
    const slot = target.kind === "character" ? opponents.find(slot => slot.defender?.instanceId === target.cardId) : undefined;
    const hit = slot?.defender;
    const opponent = hit ?? intercept;
    const fight = battleNumbersV2(combat.attacker.power, opponent?.effectivePower ?? null, source.keywords, rush);
    const removed = opponent && (fight.won || fight.tied) ? opponent : undefined;
    const lost = !!opponent && !fight.won && !fight.protectedByQuickAttack;
    const denial = removed && slot && defenseValue ? defenseValue(removed, slot.zone) : 0;
    const gain = removed ? strength(removed) * (removed.effectiveRange > 0 ? 0.85 : 0.45) + denial : 0;
    const lead = rival.rushDeckCount <= 2 ? 1.2 : 1;
    const loss = lost ? strength(source) * lead : 0;
    const finish = fight.rushCount > 0 && fight.rushCount === rush;
    const score = finish ? 100000 : fight.rushCount * reward + gain - loss
      + followup * opportunity(removed?.instanceId, lost) / 100;
    if (score <= value) continue;
    value = score;
    chosen = { type: "DECLARE_ATTACK", attackerId: attack.attackerId, target };
  }
  return chosen;
}

export function choosePracticeCommand(view: Input, level: PracticeLevel, weights = advancedPracticeWeights): GameCommandV2 | null {
  const { availableActions: commands, legalActions, flow, viewer } = view;
  const standard = level !== "easy";
  const advanced = level === "advanced";
  if (!commands.length) return null;
  if (commands.includes("CHOOSE_ORDER")) return { type: "CHOOSE_ORDER", order: "first" };
  if (view.pendingDecision) return decide(view, level, weights);
  const own = view.players[viewer];
  if (commands.includes("PASS_PRIORITY")) {
    if (advanced && weights.turnReaction && flow.kind === "TURN_RESPONSE") {
      return turnEndReaction(view, weights.turnReaction) ?? { type: "PASS_PRIORITY" };
    }
    if (advanced && weights.responseTactics) return tacticalResponse(view, weights);
    if (standard && view.combat?.target?.kind === "breach") {
      const intercepts = legalActions.filter(a => a.type === "ACTIVATE_KEYWORD");
      const intercept = advanced ? best(intercepts, a => strength(byId(field(own), a.sourceCardId))) : intercepts[0];
      if (intercept) return intercept;
    }
    if (standard) {
      const combat = view.combat;
      const preserveHand = advanced && weights.counterDiscipline > 0 && combat?.target?.kind === "character"
        && (combat.attacker.seat === viewer || combat.target.power > combat.attacker.power);
      const breachZone = advanced && weights.counterDiscipline > 0 && combat?.target?.kind === "breach" && combat.attacker.seat !== viewer
        ? combat.target.zone : undefined;
      const counters = preserveHand ? [] : legalActions.filter(a => a.type === "SUMMON_CHARACTER")
        .filter(a => !a.requiresPayment && (breachZone ? a.destinations.includes(breachZone) : a.destinations.some(zone => zone !== "base")));
      const counter = advanced ? best(counters, a => strength(byId(own.hand, a.cardId))) : counters[0];
      if (counter) {
        const target = view.combat?.target;
        const card = byId(own.hand, counter.cardId);
        const destination = advanced && target?.kind === "breach" && counter.destinations.includes(target.zone)
          ? target.zone : advanced && weights.positionAwareness > 0 && card
            ? best(counter.destinations.filter(zone => zone !== "base"), lane => positionValue(view, card, lane, weights.positionAwareness))
            : counter.destinations.find(zone => zone !== "base");
        return { type: counter.type, cardId: counter.cardId, destination };
      }
      if (advanced) return activation(view, true) ?? { type: "PASS_PRIORITY" };
    }
    return { type: "PASS_PRIORITY" };
  }
  if (commands.includes("END_ACTION_PHASE")) {
    if (advanced && weights.boardTempo > 0) {
      return tempoDevelopment(view, weights) ?? activation(view, false) ?? { type: "END_ACTION_PHASE" };
    }
    const summons = legalActions.filter(a => a.type === "SUMMON_CHARACTER").filter(a => a.destinations.some(zone => zone !== "base"));
    const reserve = own.baseCoveredCount + own.baseCards.reduce((n, c) => n + c.effectiveLevel, 0);
    const hand = new Map(own.hand.map(c => [c.instanceId, c]));
    const value = (id: string) => strength(hand.get(id));
    const deploys = legalActions.filter(a => a.type === "DEPLOY_BASE");
    const destinationFor = (destinations: readonly (FieldZoneV2 | "base")[], card?: VisibleCardV2) => {
      const open = destinations.filter(zone => zone !== "base");
      return advanced && weights.positionAwareness > 0 && card
        ? best(open, lane => positionValue(view, card, lane, weights.positionAwareness)) ?? destinations[0]
        : open[0] ?? destinations[0];
    };
    if (advanced && weights.freeSummonBeforeDeployPower > 0 && !own.field.vanguard.length) {
      const free = best(summons.filter(a => !a.requiresPayment && a.destinations.includes("vanguard")), a => value(a.cardId));
      if (free && value(free.cardId) >= weights.freeSummonBeforeDeployPower) {
        return { type: free.type, cardId: free.cardId, destination: "vanguard" };
      }
    }
    if (deploys.length && (!standard || own.deckCount > 1)) {
      if (!standard) return deploys[0];
      const playable = new Set(summons.filter(a => !a.requiresPayment).map(a => a.cardId));
      return best(deploys, a => -value(a.cardId) - (advanced && playable.has(a.cardId) ? weights.deployPlayablePenalty : 0))!;
    }
    const paymentCost = advanced && weights.boardInvestment > 0 ? developmentCosts(view, weights.boardInvestment) : null;
    const score = (a: typeof summons[number]) => {
      const c = hand.get(a.cardId);
      if (!c || !a.requiresPayment) return value(a.cardId);
      if (!advanced) return value(a.cardId) - 2000;
      if (paymentCost) return value(a.cardId) + 350 * c.effectiveRange - paymentCost(c.effectiveLevel);
      // Reserve levels are an estimate. Only the decision exposes exact legal payments.
      return strength(c) - weights.paidSummonLevelCost * c.effectiveLevel
        - weights.reserveShortfallCost * Math.max(0, c.effectiveLevel - reserve);
    };
    const call = standard ? best(summons, score) : summons[0];
    if (call && (!advanced || !call.requiresPayment || score(call) > 0)) {
      const destination = destinationFor(call.destinations, hand.get(call.cardId));
      return call.requiresPayment ? { type: call.type, cardId: call.cardId } : { type: call.type, cardId: call.cardId, destination };
    }
    if (advanced) {
      const use = activation(view, false);
      if (use) return use;
      const moves = legalActions.filter(a => a.type === "MOVE_BATTLE_BASE").filter(a => a.from === "base" && a.destinations.length);
      const move = best(moves, a => strength(byId(own.baseCards, a.cardId)));
      if (move) return { type: move.type, from: move.from, cardId: move.cardId,
        destination: destinationFor(move.destinations, byId(own.baseCards, move.cardId)) };
    }
    return { type: "END_ACTION_PHASE" };
  }
  if (commands.includes("SUBMIT_BATTLE_LAYOUT")) {
    if (advanced) {
      const layout = weights.formationChains > 0 ? chainFormation(view, weights.formationChains)
        : weights.formationCoverage > 0 ? coveredFormation(view, weights.formationCoverage)
        : weights.formationTradeValue > 0 ? practiceFormation(view, weights.formationTradeValue) : formation(view);
      return { type: "SUBMIT_BATTLE_LAYOUT", layout };
    }
    const layout = { vanguard: null, flankLeft: null, flankRight: null, rear: null } as Record<FieldZoneV2, string | null>;
    for (const zone of lanes) layout[zone] = own.field[zone][0]?.instanceId ?? null;
    return { type: "SUBMIT_BATTLE_LAYOUT", layout };
  }
  if (flow.kind === "BATTLE_FLANK_CHOICE" && commands.includes("CHOOSE_FLANK_ATTACKER")) {
    const zone = advanced ? best(flow.choices, z => strength(own.field[z][0])) : flow.choices[0];
    return zone ? { type: "CHOOSE_FLANK_ATTACKER", zone } : null;
  }
  const attack = legalActions.find(a => a.type === "DECLARE_ATTACK");
  if (attack?.targets.length) {
    if (advanced && (weights.followupAttack || weights.attackProtection)) {
      const planned = planAttack(view, attack, weights.followupAttack, weights.attackProtection);
      if (planned) return planned;
    }
    const opponents = Object.values(view.players[viewer === 0 ? 1 : 0].field).flat();
    const power = view.combat?.attacker.power ?? 0;
    const winning = opponents.filter(c => c.effectivePower < power)
      .sort((a, b) => strength(b) - strength(a))
      .find(c => attack.targets.some(t => t.kind === "character" && t.cardId === c.instanceId));
    if (advanced && weights.combatTradeValue > 0 && view.combat) {
      const attacker = byId(field(own), attack.attackerId);
      const keywords = attacker?.keywords ?? [];
      const rush = own.rushDeckCount;
      const attackValue = (target: typeof attack.targets[number]) => {
        const defender = target.kind === "character" ? byId(opponents, target.cardId) : undefined;
        if (target.kind === "character" && !defender) return -Infinity;
        const battle = battleNumbersV2(power, defender?.effectivePower ?? null, keywords, rush);
        if (battle.rushCount > 0 && battle.rushCount === rush) return 1_000_000;
        const gain = defender && (battle.won || battle.tied) ? strength(defender) : 0;
        const loss = defender && !battle.won && !battle.protectedByQuickAttack ? strength(attacker) : 0;
        return battle.rushCount * weights.removalPowerThreshold + (gain - loss) * weights.combatTradeValue / 100;
      };
      const preferred = best(attack.targets, attackValue);
      if (preferred && attackValue(preferred) > 0) return { type: attack.type, attackerId: attack.attackerId, target: preferred };
      if (flow.kind === "BATTLE_ATTACK" && commands.includes("PASS_ATTACK_OPPORTUNITY")) {
        return { type: "PASS_ATTACK_OPPORTUNITY", attackerId: flow.attackerId };
      }
    }
    const pressure = advanced && own.rushDeckCount > 2 && winning && strength(winning) >= weights.removalPowerThreshold
      ? attack.targets.find(t => t.kind === "character" && t.cardId === winning.instanceId) : undefined;
    const target = standard ? pressure ?? attack.targets.find(t => t.kind === "breach")
      ?? attack.targets.find(t => t.kind === "character" && t.cardId === winning?.instanceId) : null;
    if (standard && !target && power > 0 && flow.kind === "BATTLE_ATTACK"
      && commands.includes("PASS_ATTACK_OPPORTUNITY") && attack.targets.every(t =>
        t.kind === "character" && opponents.some(c => c.instanceId === t.cardId && c.effectivePower > power))) {
      return { type: "PASS_ATTACK_OPPORTUNITY", attackerId: flow.attackerId };
    }
    return { type: attack.type, attackerId: attack.attackerId, target: target ?? attack.targets[0] };
  }
  if (flow.kind === "BATTLE_ATTACK" && commands.includes("PASS_ATTACK_OPPORTUNITY")) {
    return { type: "PASS_ATTACK_OPPORTUNITY", attackerId: flow.attackerId };
  }
  return null;
}
