import type { BattleViewV2, FieldZoneV2, GameCommandV2, VisibleCardV2 } from "@hero-rush/game-core";

export type PracticeLevel = "easy" | "standard";
const lanes: FieldZoneV2[] = ["vanguard", "flankLeft", "flankRight", "rear"];
const strength = (card?: VisibleCardV2) => card ? card.effectivePower + 150 * card.effectiveRange : 0;

// Only a seat projection is accepted. Never simulate against the private room state.
type Input = Pick<BattleViewV2, "viewer" | "players" | "flow" | "availableActions" | "legalActions" | "pendingDecision" | "decisionCards" | "combat">;

function payment(view: Input, required: number): string[] | undefined {
  // Minimize lost board power for each reachable total. Each candidate is used at most once.
  const own = view.players[view.viewer];
  const reserve = new Set([...own.baseCards, ...own.baseCovered].map(c => c.instanceId));
  const plans = new Map([[0, { cost: 0, ids: [] as string[] }]]);
  for (const card of view.decisionCards) {
    if (!card.paymentValue) continue;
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

function decide(view: Input, standard: boolean): GameCommandV2 | null {
  const d = view.pendingDecision;
  if (!d || d.actor !== view.viewer) return null;
  if (d.kind === "MULLIGAN") return { type: "SUBMIT_MULLIGAN", cardIds: [] };
  const answer = (cardIds: string[]): GameCommandV2 => ({ type: "ANSWER_DECISION", decisionId: d.id, cardIds });
  switch (d.kind) {
    case "SUMMON_PAYMENT": {
      const ids = payment(view, d.requiredLevel);
      return ids ? answer(ids) : null;
    }
    case "SUMMON_DESTINATION":
      return answer([d.choices.find(id => id !== "zone:base") ?? d.choices[0]]);
    case "OPTIONAL_EFFECT": return answer(["skip"]);
    case "ORDER_TRIGGERS": return answer([...d.choices]);
    case "DISCARD_TO_LIMIT": {
      const cards = new Map(view.decisionCards.map(c => [c.instanceId, c]));
      const choices = [...d.choices];
      if (standard) choices.sort((a, b) => strength(cards.get(a)) - strength(cards.get(b)));
      return answer(choices.slice(0, d.min));
    }
    case "EFFECT_TARGETS": {
      if (d.min === 0) return answer([]);
      const first = view.decisionCards.find(c => c.partnerChoices?.length);
      if (first) return answer([first.instanceId, first.partnerChoices![0]]);
      if (d.min === 2 && d.choiceKind === "mixed") {
        const pair = view.decisionCards.find(c => c.destinationChoices?.length);
        if (pair) return answer([pair.instanceId, pair.destinationChoices![0]]);
      }
      return answer(d.choices.slice(0, d.min));
    }
  }
}

export function choosePracticeCommand(view: Input, level: PracticeLevel): GameCommandV2 | null {
  const { availableActions: commands, legalActions, flow, viewer } = view;
  const standard = level === "standard";
  if (!commands.length) return null;
  if (view.pendingDecision) return decide(view, standard);
  const own = view.players[viewer];
  if (commands.includes("PASS_PRIORITY")) {
    if (standard && view.combat?.target?.kind === "breach") {
      const intercept = legalActions.find(a => a.type === "ACTIVATE_KEYWORD");
      if (intercept) return intercept;
    }
    // Counter calls are offered only by the authoritative response window.
    // Avoid spending board cards defensively without an estimate of their value.
    if (standard) {
      const counter = legalActions.filter(a => a.type === "SUMMON_CHARACTER")
        .find(a => !a.requiresPayment && a.destinations.some(zone => zone !== "base"));
      if (counter) return { type: counter.type, cardId: counter.cardId,
        destination: counter.destinations.find(zone => zone !== "base") };
    }
    return { type: "PASS_PRIORITY" };
  }
  if (commands.includes("END_ACTION_PHASE")) {
    const hand = new Map(own.hand.map(c => [c.instanceId, strength(c)]));
    const value = (id: string) => hand.get(id) ?? 0;
    const deploys = legalActions.filter(a => a.type === "DEPLOY_BASE");
    if (deploys.length && (!standard || own.deckCount > 1)) {
      if (standard) deploys.sort((a, b) => value(a.cardId) - value(b.cardId));
      return deploys[0];
    }
    const summons = legalActions.filter(a => a.type === "SUMMON_CHARACTER").filter(a => a.destinations.some(zone => zone !== "base"));
    if (standard) summons.sort((a, b) =>
      (value(b.cardId) - (b.requiresPayment ? 2000 : 0)) - (value(a.cardId) - (a.requiresPayment ? 2000 : 0)));
    const call = summons[0];
    if (call) {
      const destination = call.destinations.find(zone => zone !== "base");
      return call.requiresPayment ? { type: call.type, cardId: call.cardId } : { type: call.type, cardId: call.cardId, destination };
    }
    return { type: "END_ACTION_PHASE" };
  }
  if (commands.includes("SUBMIT_BATTLE_LAYOUT")) {
    const layout = { vanguard: null, flankLeft: null, flankRight: null, rear: null } as Record<FieldZoneV2, string | null>;
    for (const zone of lanes) layout[zone] = own.field[zone][0]?.instanceId ?? null;
    return { type: "SUBMIT_BATTLE_LAYOUT", layout };
  }
  if (flow.kind === "BATTLE_FLANK_CHOICE") return { type: "CHOOSE_FLANK_ATTACKER", zone: flow.choices[0] };
  const attack = legalActions.find(a => a.type === "DECLARE_ATTACK");
  if (attack?.targets.length) {
    const opponents = Object.values(view.players[viewer === 0 ? 1 : 0].field).flat();
    const power = view.combat?.attacker.power ?? 0;
    const winning = opponents.filter(c => c.effectivePower < power)
      .sort((a, b) => strength(b) - strength(a))
      .find(c => attack.targets.some(t => t.kind === "character" && t.cardId === c.instanceId));
    const target = standard ? attack.targets.find(t => t.kind === "breach")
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
