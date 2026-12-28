import { cardControllerV2, controlledFaceUpCardsV2 } from "../control";
import { fieldZoneOf, fieldZones } from "../effects/selectors";
import type { GameStateV2 } from "../model";
import { isCardEffectSuppressedV2, isCardProtectedFromLevelOneEffectV2 } from "../effects/suppression";
import { cardHasEffectIdentityV2 } from "../effects/copying";

type Resolve = (id: string, type: "power" | "level") => number;

// Keep the identity of each active effect, never its computed amount. For
// example, a varying number of covered cards is still the same SD02-002 AUTO.
export interface RangeTraceV2 {
  replacements: { sourceCardId: string; key: string; value: number }[];
  additions: string[];
}

export function continuousRangeV2(
  state: GameStateV2, id: string, resolve: Resolve,
  paused?: readonly string[], collect?: Set<string>, trace?: RangeTraceV2,
) {
  const target = state.cards[id];
  const actor = cardControllerV2(state, id) ?? target.owner;
  const own = state.players[actor];
  const opponent = state.players[actor === 0 ? 1 : 0];
  const zone = fieldZoneOf(state, actor, id);
  const attached = state.attachments[id] ?? [];
  const result = { replacement: null as number | null, delta: 0 };
  const active = (source: string, no: string) => cardHasEffectIdentityV2(state, source, no)
    && !isCardEffectSuppressedV2(state, source) && !isCardProtectedFromLevelOneEffectV2(state, id, source);
  const ordered = state.rangeOrders?.[id];
  let priority = -1;
  let heldDelta = 0;
  const allowed = (source: string, effect: string) => {
    if (!collect && !paused?.length) return true;
    const key = source + "/" + effect;
    collect?.add(key);
    return !paused?.includes(key);
  };
  const add = (source: string, effect: string, value: number) => {
    if (!value || !allowed(source, effect)) return;
    if (ordered || trace) {
      const key = source + "/" + effect;
      trace?.additions.push(key);
      if (ordered?.paused.includes(key)) {
        heldDelta += value;
        return;
      }
    }
    result.delta += value;
  };
  const replace = (source: string, effect: string, value: number) => {
    if (!allowed(source, effect)) return;
    if (!ordered && !trace) {
      result.replacement ??= value;
      return;
    }
    const key = source + "/" + effect;
    trace?.replacements.push({ sourceCardId: source, key, value });
    const rank = ordered?.order.indexOf(key) ?? -1;
    const current = rank < 0 ? (ordered?.order.length ?? 0) : rank;
    if (current > priority) {
      result.replacement = value;
      priority = current;
    }
  };

  function finish() {
    if (result.replacement === null) result.delta += heldDelta;
    return result;
  }

  // 301.25.m/301.41.d: latest attachment first. Record older sources too so
  // removing the top effect does not expose an even earlier R through a later set.
  for (let i = attached.length - 1; i >= 0; i--) {
    const source = attached[i];
    if (active(source, "SD04-001")) replace(source, "SD04-001", 0);
    if (active(source, "SD03-016")) replace(source, "SD03-016", 1);
    if (active(source, "BP01-081")) replace(source, "BP01-081", 1);
    if (active(source, "SD01-002")) add(source, "SD01-002", 2);
    if (active(source, "SD01-010")) add(source, "SD01-010", 1);
  }
  if (active(id, "SD02-002") && (zone || Object.values(own.field).flat().some(host => state.attachments[host]?.includes(id)))) {
    add(id, "SD02-002", own.baseCovered.length);
  }
  if (zone === "rear" && active(id, "SD03-004")) add(id, "SD03-004", 2);
  if (!zone && !own.baseCards.includes(id)) return finish();

  const web = target.features.some(feature => feature.includes("蛛网"));
  const attachment = (no: string, value: number) => {
    const source = attached.find(card => active(card, no));
    if (source) add(source, no + "/attachment", value);
  };
  attachment("SP01-033", 1);
  if (zone) attachment("SP01-037", 2);
  if (web) attachment("SP01-007", 1);
  attachment("SP01-028", -1);
  if (active(id, "SP01-047")) add(id, "SP01-047", attached.length);
  if (own.hand.length % 2 && active(id, "BP01-006")) add(id, "BP01-006", 2);
  if (!zone) return finish();

  const roles = fieldZones.flatMap(z => own.field[z]);
  const enemies = fieldZones.flatMap(z => opponent.field[z]);
  const source = (no: string) => roles.find(card => active(card, no));
  const ally = (no: string) => controlledFaceUpCardsV2(state, actor).find(card => active(card, no));
  const flank = zone === "flankLeft" || zone === "flankRight";
  const front = opponent.field.vanguard[0];
  if (zone === "vanguard") {
    for (const id of own.baseCards) if (active(id, "SD06-013")) add(id, "SD06-013", 1);
    const namor = source("BP01-097");
    if (namor) replace(namor, "BP01-097", 3);
    const suppressor = enemies.find(card => active(card, "SP01-041"));
    if (suppressor) add(suppressor, "SP01-041", -(state.attachments[suppressor]?.length ?? 0));
    const support = source("BP01-117");
    if (support && front && state.cards[front]?.attribute !== state.cards[support]?.attribute) add(support, "BP01-117", 1);
    const escort = source("BP01-084");
    if (escort && enemies.length === roles.length) add(escort, "BP01-084", 1);
  }
  if (flank) {
    const [left] = own.field.flankLeft;
    const [right] = own.field.flankRight;
    if (left && right && state.cards[left]?.level === state.cards[right]?.level) {
      const support = ally("BP01-029");
      if (support) replace(support, "BP01-029", 2);
    }
    if (target.name.includes("奥创") && target.features.some(feature => feature.includes("机械"))) {
      const curse = source("BP01-031");
      if (curse) add(curse, "BP01-031", 1);
    }
    if (active(id, "BP01-071")) add(id, "BP01-071", 2);
  }
  if (zone === "rear") {
    const support = ally("BP01-079");
    if (support && [...enemies, ...opponent.baseCards].some(card => resolve(card, "power") >= 5000)) add(support, "BP01-079", 1);
  }
  const swarm = source("SP01-045");
  if (swarm) replace(swarm, "SP01-045", roles.filter(card => state.cards[card]?.power === 500).length);
  if (target.name.includes("钢铁侠")) {
    const armor = source("BP01-024");
    if (armor) replace(armor, "BP01-024", 2);
  }
  if (web && state.activePlayer === actor && roles.length === enemies.length) {
    const mentor = source("SP01-033");
    if (mentor) add(mentor, "SP01-033/battle", 1);
  }
  if (active(id, "PB01-004")) {
    const count = roles.filter(card => card !== id && state.cards[card]?.features.some(f => f.includes("银河护卫队"))).length;
    add(id, "PB01-004", count);
  }
  if (front && active(id, "BP01-055")) add(id, "BP01-055", Math.floor(resolve(front, "power") / 3000));
  if (active(id, "BP01-088") && enemies.some(card => resolve(card, "power") >= 5000)) add(id, "BP01-088", 3);
  if (active(id, "BP01-089") && enemies.filter(card => resolve(card, "level") === 6).length === 1) add(id, "BP01-089/own", 1);
  for (const card of enemies) {
    if (active(card, "BP01-089") && resolve(id, "level") === 6 && roles.filter(role => resolve(role, "level") === 6).length === 1) {
      add(card, "BP01-089/enemy", -1);
    }
  }
  return finish();
}
