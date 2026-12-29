import type { BattleViewV2 } from "@hero-rush/game-core";

export function paymentMatches(view: BattleViewV2, selected: ReadonlySet<string>) {
  const d = view.pendingDecision;
  const result = new Set<string>();
  if (d?.kind !== "SUMMON_PAYMENT") return result;
  const offered = view.decisionCards.filter(c => d.choices.includes(c.instanceId) && c.paymentValue !== undefined);
  const remaining = d.requiredLevel - offered.reduce((sum,c) => sum + (selected.has(c.instanceId) ? c.paymentValue! : 0),0);
  if (remaining <= 0 || selected.size >= d.max) return result;
  for (const c of offered) {
    if (!selected.has(c.instanceId) && c.paymentValue === remaining && selected.size + 1 >= d.min) result.add(c.instanceId);
  }
  return result;
}

export function counterGroups(view: BattleViewV2) {
  const p = view.players[view.viewer];
  const sources = new Set(view.legalActions.flatMap(a => "sourceCardId" in a ? [a.sourceCardId] : "cardId" in a ? [a.cardId] : []));
  const count = (cards: typeof p.hand) => cards.filter(c => sources.has(c.instanceId)).length;
  return {
    hand: count(p.hand), field: count([...p.baseCards,...Object.values(p.field).flat(),...p.attached]),
    retreat: count(p.retreat), void: count(p.void), timeline: count(p.timeline),
  };
}

// Only preselect a compulsory, unambiguous, visible card. Never submit it.
export function onlyTarget(view: BattleViewV2) {
  const d = view.pendingDecision;
  if (d?.kind !== "EFFECT_TARGETS" || d.actor !== view.viewer || d.min !== 1 || d.max !== 1 ||
      d.choices.length !== 1 || d.choiceKind !== "card" || !view.availableActions.includes("ANSWER_DECISION")) return;
  return view.decisionCards.find(c => c.instanceId === d.choices[0])?.instanceId;
}
