import type { BattleViewV2, FieldZoneV2, GameCommandV2, VisibleCardV2 } from "@hero-rush/game-core";

import type { PracticeLevelV2 as PracticeLevel } from "@hero-rush/protocol";

export type { PracticeLevel };
const lanes: FieldZoneV2[] = ["vanguard", "flankLeft", "flankRight", "rear"];
const strength = (card?: VisibleCardV2) => card ? card.effectivePower + 150 * card.effectiveRange : 0;

// Only a seat projection is accepted. Never simulate against the private room state.
type Input = Pick<BattleViewV2, "viewer" | "players" | "flow" | "availableActions" | "legalActions" | "pendingDecision" | "decisionCards" | "combat" | "attachments">;

function payment(view: Input, required: number, choices: string[]): string[] | undefined {
  // Minimize lost board power for each reachable total. Each candidate is used at most once.
  const own = view.players[view.viewer];
  const reserve = new Set([...own.baseCards, ...own.baseCovered].map(c => c.instanceId));
  const plans = new Map([[0, { cost: 0, ids: [] as string[] }]]);
  for (const card of view.decisionCards) {
    if (!card.paymentValue || !choices.includes(card.instanceId)) continue;
    const loss = reserve.has(card.instanceId) ? 1 : Math.max(10, strength(card));
    for (const [level, plan] of [...plans]) {
      const total = level + card.paymentValue;
      const cost = plan.cost + loss;
      if (cost < (plans.get(total)?.cost ?? Infinity)) {
        plans.set(total, { cost, ids: [...plan.ids, card.instanceId] });
      }
    }
  }
  return plans.get(required)?.ids;
}


type TargetDecision = Extract<NonNullable<Input["pendingDecision"]>, { kind: "EFFECT_TARGETS" }>;
const byId = (cards: VisibleCardV2[], id: string) => cards.find(c => c.instanceId === id);
const contains = (cards: VisibleCardV2[]) => (id: string) => Boolean(byId(cards, id));
const field = (player: Input["players"][number]) => Object.values(player.field).flat();
const enemy = (view: Input) => view.players[view.viewer === 0 ? 1 : 0];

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
function targets(view: Input, d: TargetDecision, level: PracticeLevel): string[] {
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
    return [ranked(options.filter(ally), cost)[0], ranked(options.filter(base), cost)[0],
      ranked(options.filter(opponent), priority)[0]];
  }

  // These tuples come from the same validation predicates as the kernel.
  // Never enumerate the powerset of a hand, discard pile or deck.
  const pairs: string[][] = [];
  const reinforcement = d.min === 1 && d.max === 3
    ? best(cards.filter(c => !c.destinationChoices && hand(c.instanceId)), strength)?.instanceId : undefined;
  for (const card of cards) {
    const id = card.instanceId;
    for (const tuple of card.placementOptions ?? []) pairs.push(tuple);
    for (const to of card.destinationChoices ?? []) {
      if (d.max === 2) pairs.push([id, to]);
      else if (advanced && reinforcement) pairs.push([id, reinforcement, to]);
    }
    for (const otherId of card.partnerChoices ?? []) pairs.push([id, otherId]);
  }
  if (pairs.length) {
    const score = (id: string) => {
      if (id.startsWith("zone:")) return zoneScore(id);
      if (opponent(id)) return priority(id);
      if (effect === "quantum-rewind" || effect === "rewind-witch-pair" ||
          effect === "suppression-device-hulk" || effect === "phoenix-host-return") return cost(id);
      if (id === reinforcement || (d.choiceKind === "mixed" && d.max === 2)) return value(id);
      return hand(id) || base(id) ? cost(id) : priority(id);
    };
    return level === "easy" ? pairs[0] : best(pairs, ids => ids.reduce((v, id) => v + score(id), 0))!;
  }
  if (d.min > 2) {
    // Compound costs with a fixed number of cards from each zone.
    const take = (filter: (id: string) => boolean, n: number) => ranked(options.filter(filter), cost).slice(0, n);
    if (effect === "pym-arrow-hawkeye") return [...take(hand, 2), ranked(options.filter(opponent), priority)[0]];
    if (effect === "shadowing-panther") return [...take(base, 2), take(ally, 1)[0]];
    if (effect === "spider-nemesis-vulture-move") return [...take(hand, 3), take(contains(own.retreat), 1)[0]];
    const zone = ranked(options.filter(id => id.startsWith("zone:")), zoneScore)[0];
    if (zone) return [...take(id => !id.startsWith("zone:"), d.min - 1), zone];
  }
  const discard = effect.endsWith("-discard") || effect === "full-call" || effect === "killing-intent-hulk";
  const score = (id: string) => {
    if (id.startsWith("zone:")) return zoneScore(id);
    if (discard) return cost(id);
    if (effect === "mischief-attach" && opponent(id)) return priority(id) + 30000;
    if (effect === "underground-voice") return value(id) - (byId(cards, id)?.effectiveRange ?? 0) * 10000;
    return priority(id);
  };
  const choices = ranked(options, score);
  return choices.slice(0, d.min || 1);
}

const cheapOptional = new Set(["farewell-gift", "attachment-self-destruct", "equivalent-exchange-attach",
  "battlefield-recovery", "emergency-call", "quantum-siphon"]);

function decide(view: Input, level: PracticeLevel): GameCommandV2 | null {
  const d = view.pendingDecision;
  if (!d || d.actor !== view.viewer) return null;
  const own = view.players[view.viewer];
  const advanced = level === "advanced";
  if (d.kind === "MULLIGAN") {
    if (!view.availableActions.includes("SUBMIT_MULLIGAN")) return null;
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
      const ids = payment(view, d.requiredLevel, d.choices);
      return ids ? answer(ids) : null;
    }
    case "SUMMON_DESTINATION":
      return answer([d.choices.find(id => id !== "zone:base") ?? d.choices[0]]);
    case "OPTIONAL_EFFECT": {
      const effect = d.continuation.effect.effectId;
      const enoughDeck = own.deckCount > (effect === "quantum-siphon" ? 4 : 2);
      const resolve = level !== "easy" && enoughDeck && (cheapOptional.has(effect) ||
        (advanced && effect !== "full-call" &&
          (effect !== "fire-support" || field(enemy(view)).some(c => c.effectiveLevel <= 5))));
      return answer([resolve ? "resolve" : "skip"]);
    }
    case "ORDER_TRIGGERS": return answer([...d.choices]);
    case "DISCARD_TO_LIMIT": {
      const cards = new Map(view.decisionCards.map(c => [c.instanceId, c]));
      const choices = [...d.choices];
      if (level !== "easy") choices.sort((a, b) => strength(cards.get(a)) - strength(cards.get(b)));
      return answer(choices.slice(0, d.min));
    }
    case "EFFECT_TARGETS": return answer(targets(view, d, level));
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

function activation(view: Input, response: boolean): GameCommandV2 | undefined {
  const own = view.players[view.viewer];
  const combat = view.combat;
  const allies = field(own);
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
        const use = tacticalEffects.has(effectId)
          || ((effectId === "machine-tide" || effectId === "grappling-arrow") && own.deckCount > 7)
          || (effectId === "underground-voice" && allies.some(c => c.effectiveRange < 2))
          || (effectId === "freedom-inspiration" && own.baseCoveredCount > 1)
          || (effectId === "hydra-commander-move" && own.baseCards.length > 0 && allies.length < 4)
          || (effectId === "widows-bite" && allies.length > 1 && field(enemy(view)).some(c =>
            c.effectiveLevel <= 5 && allies.some(a => strength(c) > strength(a) + 2000)));
        if (!use || (effectId === "pulse-specialization-attach" && own.hand.length < 3)) continue;
      }
      return { type: action.type, sourceCardId, effectId };
    }
  }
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

export function choosePracticeCommand(view: Input, level: PracticeLevel): GameCommandV2 | null {
  const { availableActions: commands, legalActions, flow, viewer } = view;
  const standard = level !== "easy";
  const advanced = level === "advanced";
  if (!commands.length) return null;
  if (view.pendingDecision) return decide(view, level);
  const own = view.players[viewer];
  if (commands.includes("PASS_PRIORITY")) {
    if (standard && view.combat?.target?.kind === "breach") {
      const intercepts = legalActions.filter(a => a.type === "ACTIVATE_KEYWORD");
      const intercept = advanced ? best(intercepts, a => strength(byId(field(own), a.sourceCardId))) : intercepts[0];
      if (intercept) return intercept;
    }
    if (standard) {
      const counters = legalActions.filter(a => a.type === "SUMMON_CHARACTER")
        .filter(a => !a.requiresPayment && a.destinations.some(zone => zone !== "base"));
      const counter = advanced ? best(counters, a => strength(byId(own.hand, a.cardId))) : counters[0];
      if (counter) {
        const target = view.combat?.target;
        const destination = advanced && target?.kind === "breach" && counter.destinations.includes(target.zone)
          ? target.zone : counter.destinations.find(zone => zone !== "base");
        return { type: counter.type, cardId: counter.cardId, destination };
      }
      if (advanced) return activation(view, true) ?? { type: "PASS_PRIORITY" };
    }
    return { type: "PASS_PRIORITY" };
  }
  if (commands.includes("END_ACTION_PHASE")) {
    const summons = legalActions.filter(a => a.type === "SUMMON_CHARACTER").filter(a => a.destinations.some(zone => zone !== "base"));
    const reserve = own.baseCoveredCount + own.baseCards.reduce((n, c) => n + c.effectiveLevel, 0);
    const hand = new Map(own.hand.map(c => [c.instanceId, c]));
    const value = (id: string) => strength(hand.get(id));
    const deploys = legalActions.filter(a => a.type === "DEPLOY_BASE");
    if (deploys.length && (!standard || own.deckCount > 1)) {
      if (!standard) return deploys[0];
      const playable = new Set(summons.filter(a => !a.requiresPayment).map(a => a.cardId));
      return best(deploys, a => -value(a.cardId) - (advanced && playable.has(a.cardId) ? 3500 : 0))!;
    }
    const score = (a: typeof summons[number]) => {
      const c = hand.get(a.cardId);
      if (!c || !a.requiresPayment) return value(a.cardId);
      if (!advanced) return value(a.cardId) - 2000;
      // Reserve levels are an estimate. Only the decision exposes exact legal payments.
      return strength(c) - 200 * c.effectiveLevel - 1200 * Math.max(0, c.effectiveLevel - reserve);
    };
    const call = standard ? best(summons, score) : summons[0];
    if (call && (!advanced || !call.requiresPayment || score(call) > 0)) {
      const destination = call.destinations.find(zone => zone !== "base");
      return call.requiresPayment ? { type: call.type, cardId: call.cardId } : { type: call.type, cardId: call.cardId, destination };
    }
    if (advanced) {
      const use = activation(view, false);
      if (use) return use;
      const moves = legalActions.filter(a => a.type === "MOVE_BATTLE_BASE").filter(a => a.from === "base" && a.destinations.length);
      const move = best(moves, a => strength(byId(own.baseCards, a.cardId)));
      if (move) return { type: move.type, from: move.from, cardId: move.cardId, destination: move.destinations[0] };
    }
    return { type: "END_ACTION_PHASE" };
  }
  if (commands.includes("SUBMIT_BATTLE_LAYOUT")) {
    if (advanced) return { type: "SUBMIT_BATTLE_LAYOUT", layout: formation(view) };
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
    const opponents = Object.values(view.players[viewer === 0 ? 1 : 0].field).flat();
    const power = view.combat?.attacker.power ?? 0;
    const winning = opponents.filter(c => c.effectivePower < power)
      .sort((a, b) => strength(b) - strength(a))
      .find(c => attack.targets.some(t => t.kind === "character" && t.cardId === c.instanceId));
    const pressure = advanced && own.rushDeckCount > 2 && winning && strength(winning) >= 4000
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
