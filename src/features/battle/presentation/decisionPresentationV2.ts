import { effectExcerpt } from "./effectExcerpt";
import type { BattleBaseLocationV2, BattleViewV2, Card, VisibleCardV2 } from "@hero-rush/game-core";
import type { GameCommandV2Message } from "@hero-rush/protocol";
import { battleLabel } from "../../../i18n/battle";
import type { useCardText } from "../../../i18n/cardText";
import type { Translate } from "../../../i18n/locale";

import { decisionAnswer } from "./decisionBindingV2";

export function moveTrigger(order: string[], index: number, delta: -1 | 1): string[] {
  const destination = index + delta;
  if (index < 0 || index >= order.length || destination < 0 || destination >= order.length) return order;
  const next = [...order];
  [next[index], next[destination]] = [next[destination], next[index]];
  return next;
}

// All inputs are recipient projections. Decision-only choices are never added to the match log.
export function visibleCards(view: BattleViewV2): VisibleCardV2[] {
  return view.players.flatMap((player) => [
    ...player.hand,
    ...player.baseCards,
    ...player.baseCovered,
    ...Object.values(player.field).flat(),
    ...player.timeline,
    ...player.retreat,
    ...player.void,
    ...player.attached,
  ]);
}

export interface ZoneEffectAction {
  cardId: string;
  effectIds: readonly string[];
  effectLabel?: string;
  onActivateEffect: (effectId: string) => void;
}

// Piles are public, but only the viewer's legal actions can enable their buttons.
export function zoneEffectActions(view: BattleViewV2, submitting: boolean, submit: (command: GameCommandV2Message) => void) {
  const actions = new Map<string, ZoneEffectAction>();
  const { flow, viewer } = view;
  const response = flow.kind === "BATTLE_RESPONSE" || flow.kind === "TURN_RESPONSE";
  const canAct = response ? flow.priority === viewer : flow.kind === "ACTION" && flow.actor === viewer;
  if (!canAct || submitting || view.pendingDecision || view.status !== "playing" || !view.legalActions.length) return actions;
  const { retreat, void: voidCards } = view.players[viewer];
  if (!retreat.length && !voidCards.length) return actions;
  const sources = new Set([...retreat, ...voidCards].map(card => card.instanceId));
  for (const action of view.legalActions) {
    if (action.type !== "ACTIVATE_EFFECT" || !action.effectIds.length || !sources.has(action.sourceCardId)) continue;
    const { sourceCardId, effectIds } = action;
    actions.set(sourceCardId, {
      cardId: sourceCardId,
      effectIds,
      effectLabel: response ? "应对·起动" : "起动效果",
      onActivateEffect: effectId => {
        if (effectIds.includes(effectId)) submit({ type: "ACTIVATE_EFFECT", sourceCardId, effectId });
      },
    });
  }
  return actions;
}

export type EffectChoiceZoneV2 = "手牌" | "基地区" | "战区" | "时间线" | "撤退区" | "虚空区" | "结附区" | "卡组顶";

interface EffectChoiceCardV2 {
  card: VisibleCardV2;
  zone: EffectChoiceZoneV2;
  covered: boolean;
}

export function locateEffectChoiceCards(view: BattleViewV2, choices: readonly string[]): EffectChoiceCardV2[] {
  const wanted = new Set(choices);
  const located = new Map<string, EffectChoiceCardV2>();
  const add = (cards: readonly VisibleCardV2[], zone: EffectChoiceZoneV2, covered = false) => {
    for (const card of cards) if (wanted.has(card.instanceId) && !located.has(card.instanceId)) located.set(card.instanceId, { card, zone, covered });
  };
  for (const player of view.players) {
    add(player.hand, "手牌");
    add(player.baseCards, "基地区");
    add(player.baseCovered, "基地区", true);
    add(Object.values(player.field).flat(), "战区");
    add(player.timeline, "时间线");
    add(player.retreat, "撤退区");
    add(player.void, "虚空区");
    add(player.attached, "结附区");
  }
  add(view.decisionCards, "卡组顶");
  return choices.flatMap((id) => located.get(id) ?? []);
}

export function effectPresentation(view: BattleViewV2, cardByDefinitionId: ReadonlyMap<string, Card>, sourceCardId: string, cardText: ReturnType<typeof useCardText>, t: Translate, effectId?: string) {
  const source = visibleCards(view).find((card) => card.instanceId === sourceCardId);
  const definition = source ? cardByDefinitionId.get(source.definitionId) : undefined;
  const copy = definition && cardText(definition);
  return {
    name: copy?.name ?? t("Unknown card", "未知来源卡牌", "ไม่ทราบการ์ด"),
    text: (effectId ? effectExcerpt(copy?.effect ?? "", effectId, t) : copy?.effect) || t("Effect text unavailable", "该卡效果文本尚未收录", "ยังไม่มีข้อความเอฟเฟกต์"),
  };
}

type EffectSelectionView = Pick<BattleViewV2, "pendingDecision" | "decisionCards">;

// The ordinal is for display only. Keep the opaque choice from this decision
// for selection and submission, even when only a subset of the Base is offered.
export function hiddenBaseChoices(choices: Iterable<string>) {
  const result: { id: string; position: number }[] = [];
  for (const id of choices) {
    const match = /^hidden:base:([1-6])$/.exec(id);
    if (match) result.push({ id, position: Number(match[1]) });
  }
  return result.sort((a, b) => a.position - b.position);
}

/** Translate only the choices offered by the server. The original IDs stay in the answer. */
export function effectOptionLabels(
  decision: Extract<NonNullable<BattleViewV2["pendingDecision"]>, { kind: "EFFECT_TARGETS" }>,
  cards: readonly EffectChoiceCardV2[],
  t: Translate,
) {
  if (decision.choiceKind !== "mixed") return [];
  const cardIds = new Set(cards.map(({ card }) => card.instanceId));
  return decision.choices.filter(id => !cardIds.has(id) && !id.startsWith("zone:") && !id.startsWith("hidden:")).map((id, index) => {
    let label: string;
    if (id === "mode:banish-retreat") {
      label = t("PRUNE all Web characters in Retreat", "裁剪撤退区全部蛛网角色", "PRUNE ตัวละครใยแมงมุมทั้งหมดในกองถอยทัพ");
    } else if (/^mode:random-base:[1-4]$/.test(id)) {
      const n = id.slice(-1);
      label = t(`Retreat ${n} random set ${n === "1" ? "card" : "cards"}`, `随机撤退 ${n} 张盖卡`, `สุ่มให้การ์ดคว่ำ ${n} ใบถอยทัพ`);
    } else if (id === "mode:return-void") {
      label = t("Return all Web characters from Void to Retreat", "虚空区全部蛛网角色移回撤退区", "ย้ายตัวละครใยแมงมุมทั้งหมดจากวอยด์เข้ากองถอยทัพ");
    } else if (/^breach:(vanguard|flankLeft|flankRight|rear)$/.test(id)) {
      label = `${t("Breach", "破绽", "ช่องว่าง")} · ${battleLabel(id.slice(7), t)}`;
    } else {
      label = `${t("Option", "选项", "ตัวเลือก")} ${index + 1}`;
    }
    return { id, label };
  });
}

// Only a projected destination list (including an empty one) identifies a
// standalone payment. Other variable mixed decisions can start with a zone.
function hasOptionalPlacement(view: EffectSelectionView): boolean {
  const decision = view.pendingDecision;
  return decision?.kind === "EFFECT_TARGETS" && decision.choiceKind === "mixed"
    && decision.min === 1 && decision.max === 3 && view.decisionCards.some(card => card.destinationChoices !== undefined);
}

function requiresPairedDestination(view: EffectSelectionView): boolean {
  const decision = view.pendingDecision;
  return decision?.kind === "EFFECT_TARGETS" && decision.choiceKind === "mixed"
    && decision.min === 2 && decision.max === 2 && view.decisionCards.some(card => card.destinationChoices !== undefined);
}

export function effectDestinations(view: EffectSelectionView, selection: ReadonlySet<string>): BattleBaseLocationV2[] {
  const decision = view.pendingDecision;
  if (decision?.kind !== "EFFECT_TARGETS") return [];
  const zones = decision.choices.filter(choice => choice.startsWith("zone:"));
  if (!zones.length) return [];
  if (decision.choiceKind !== "field_location") {
    // Each mixed placement has one destination. Let the user finish selecting
    // the required cards before the destination becomes a click target.
    const cards = [...selection].filter(choice => !choice.startsWith("zone:"));
    if (cards.length + 1 < decision.min || cards.length >= decision.max) return [];
    if (cards.some(id => !decision.choices.includes(id))) return [];
    const partners = view.decisionCards.find(card => card.instanceId === cards[0])?.partnerChoices;
    if (decision.max === 3 && view.decisionCards.some(card => card.partnerChoices) && cards.length !== 2) return [];
    if (partners && !partners.includes(cards[1])) return [];
    if (view.decisionCards.some(card => card.requiredDiscards !== undefined)) {
      const roles = view.decisionCards.filter(card => selection.has(card.instanceId) && card.requiredDiscards !== undefined);
      if (roles.length !== 1 || roles[0].requiredDiscards !== cards.length - 1) return [];
    }
    if (view.decisionCards.some(card => card.costGroup !== undefined)) {
      const groups = new Set(view.decisionCards.filter(card => selection.has(card.instanceId)).map(card => card.costGroup));
      if (groups.has(undefined) || groups.size !== cards.length) return [];
    }
    if (view.decisionCards.some(card => card.placementOptions)) {
      const offered = new Set(view.decisionCards.flatMap(card => card.placementOptions ?? [])
        .filter(option => option[option.length - 1]?.startsWith("zone:") && option.length === cards.length + 1 && cards.every(id => option.includes(id)))
        .map(option => option[option.length - 1]));
      return zones.filter(zone => offered.has(zone)).map(zone => zone.slice(5) as BattleBaseLocationV2);
    }
    let pairedChoices = view.decisionCards.find(card => card.instanceId === cards[0])?.destinationChoices;
    if (hasOptionalPlacement(view)) {
      if (cards.length !== 2) return [];
      const otherChoices = view.decisionCards.find(card => card.instanceId === cards[1])?.destinationChoices;
      if (Boolean(pairedChoices) === Boolean(otherChoices)) return [];
      pairedChoices ??= otherChoices;
    }
    if (pairedChoices) return zones.filter(zone => pairedChoices.includes(zone)).map(zone => zone.slice(5) as BattleBaseLocationV2);
  }
  return zones.map(zone => zone.slice(5) as BattleBaseLocationV2);
}

// Board and panel consume the same projected destinations. Only a standalone
// location answers immediately. Mixed choices stay editable until confirmation.
export function decisionDestinations(view: EffectSelectionView, selection: ReadonlySet<string>): BattleBaseLocationV2[] {
  const d = view.pendingDecision;
  if (d?.kind === "EFFECT_TARGETS" && requiresPairedDestination(view) && selection.has("zone:base")
    && baseDestination(view, selection.values().next().value ?? "")) return [];
  return d?.kind === "SUMMON_DESTINATION"
    ? d.choices.filter(id => id.startsWith("zone:")).map(id => id.slice(5) as BattleBaseLocationV2)
    : effectDestinations(view, selection);
}

export function destinationIntent(view: EffectSelectionView, selection: ReadonlySet<string>, destination: BattleBaseLocationV2) {
  const d = view.pendingDecision;
  if (!d || !decisionDestinations(view, selection).includes(destination)) return null;
  const choice = `zone:${destination}`;
  if (d.kind === "SUMMON_DESTINATION" || (d.kind === "EFFECT_TARGETS" && d.choiceKind === "field_location")) {
    return decisionAnswer(d, [choice]);
  }
  return { type: "TOGGLE_CHOICE" as const, choice };
}

export function effectSelectionReady(view: EffectSelectionView, selection: ReadonlySet<string>): boolean {
  const decision = view.pendingDecision;
  if (decision?.kind !== "EFFECT_TARGETS" || selection.size < decision.min || selection.size > decision.max
    || [...selection].some(id => !decision.choices.includes(id))) return false;
  const [first, second] = selection;
  if (selection.size === 1 && view.decisionCards.some(card =>
    card.placementOptions?.some(option => option.length === 1 && option[0] === first))) return true;
  if (view.decisionCards.some(card => card.placementOptions || card.costGroup !== undefined || card.requiredDiscards !== undefined)) {
    return effectDestinations(view, selection).some(zone => selection.has(`zone:${zone}`));
  }
  const primary = view.decisionCards.find(card => card.instanceId === first);
  if (decision.max === 3 && view.decisionCards.some(card => card.partnerChoices) && !primary) return false;
  if (primary?.selectionGroup) {
    const chosen = view.decisionCards.filter(card => selection.has(card.instanceId));
    return chosen.length === selection.size && chosen.every(({selectionGroup: group}) =>
      group && chosen.filter(other => other.selectionGroup?.id === group.id).length === group.required);
  }
  if (primary?.partnerChoices) {
    if (selection.size === 1) return primary.selectableAlone === true;
    if (decision.max === 3) return selection.size === 3 &&
      effectDestinations(view, selection).some(zone => selection.has(`zone:${zone}`));
    return primary.partnerChoices.includes(second);
  }
  if (decision.choiceKind === "mixed" && decision.min === decision.max && decision.min >= 3 &&
      decision.choices.some(choice => choice.startsWith("zone:"))) {
    return effectDestinations(view, selection).some(zone => selection.has(`zone:${zone}`));
  }
  if (requiresPairedDestination(view)) {
    const [card, zone] = [...selection];
    return Boolean(view.decisionCards.find(option => option.instanceId === card)?.destinationChoices?.includes(zone));
  }
  if (!hasOptionalPlacement(view)) return true;
  if (selection.size === 1) return view.decisionCards.some(card => selection.has(card.instanceId) && card.destinationChoices !== undefined);
  return selection.size === 3 && effectDestinations(view, selection).some(zone => selection.has(`zone:${zone}`));
}

export function effectSelectionAnswer(view: EffectSelectionView, selection: ReadonlySet<string>) {
  if (view.pendingDecision?.kind !== "EFFECT_TARGETS" || !effectSelectionReady(view, selection)) return null;
  return decisionAnswer(view.pendingDecision, selection);
}

function baseDestination(view: EffectSelectionView, cardId: string): boolean {
  const choices = view.decisionCards.find(card => card.instanceId === cardId)?.destinationChoices;
  const decision = view.pendingDecision;
  return decision?.kind === "EFFECT_TARGETS" && choices?.length === 1 && choices[0] === "zone:base" && decision.choices.includes("zone:base");
}

export function toggleEffectSelection(view: EffectSelectionView, current: ReadonlySet<string>, choice: string): Set<string> {
  const next = new Set(current);
  const decision = view.pendingDecision;
  if (decision?.kind !== "EFFECT_TARGETS" || !decision.choices.includes(choice)) return next;
  const isLocation = choice.startsWith("zone:");
  const removing = next.delete(choice);
  if (!removing && !isLocation) {
    const selected = view.decisionCards.find(card => card.instanceId === choice);
    if (selected?.requiredDiscards !== undefined) {
      for (const card of view.decisionCards) if (card.requiredDiscards !== undefined) next.delete(card.instanceId);
      const payments = [...next].filter(id => !id.startsWith("zone:")).slice(0, selected.requiredDiscards);
      return new Set([...payments, choice]);
    }
    const group = selected?.costGroup;
    if (group !== undefined) {
      // Choosing a different printing replaces the previous cost of that name.
      for (const card of view.decisionCards) if (card.costGroup === group) next.delete(card.instanceId);
      if ([...next].filter(id => !id.startsWith("zone:")).length < decision.max - 1) next.add(choice);
      return next;
    }
  }
  if (!removing && !isLocation && view.decisionCards.some(card => card.placementOptions)) {
    const options = view.decisionCards.flatMap(card => card.placementOptions ?? []);
    const partner = [...next].find(id => !id.startsWith("zone:") && options.some(o => o.includes(id) && o.includes(choice)));
    return partner ? new Set([partner, choice]) : new Set([choice]);
  }
  if (!removing && next.size === 1) {
    const partners = view.decisionCards.find(card => next.has(card.instanceId))?.partnerChoices;
    if (partners && !partners.includes(choice)) return new Set([choice]);
  }
  if (!isLocation && !removing && requiresPairedDestination(view)) {
    // Switching the card also clears its old destination, even when both cards can use it.
    return new Set(baseDestination(view, choice) ? [choice, "zone:base"] : [choice]);
  }
  if (isLocation && !removing && !effectDestinations(view, current).some(zone => choice === `zone:${zone}`)) return next;
  if (!removing && decision.max === 1) return new Set([choice]);
  // Changing the destination preserves every card and its selection order.
  // Deselecting a card invalidates the previous destination pairing.
  if (isLocation || removing) {
    for (const id of next) if (id.startsWith("zone:")) next.delete(id);
  }
  if (!removing && next.size < decision.max) next.add(choice);
  return next;
}
