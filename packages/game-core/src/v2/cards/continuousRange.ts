import { baseCardCount } from "../effects/baseCards";
import { hasDoom } from "./bp02/names";
import type { ContinuousSink } from "../effects/continuousValues";
import { cardControllerV2, controlledFaceUpCardsV2 } from "../control";
import { fieldZoneOf, zoneCardsV2, battleFieldZonesV2 as fieldZones } from "../fieldSelectors";
import type { GameStateV2 } from "../model";
import { isCardEffectSuppressedV2, isCardProtectedFromCharacterEffectV2 } from "../effects/suppression";
import { cardHasEffectIdentityV2 } from "../effects/copying";

type Resolve = (id: string, type: "power" | "level") => number;

export function continuousRangeV2(
  state: GameStateV2, id: string, resolve: Resolve, { add, replace }: ContinuousSink,
) {
  const target = state.cards[id];
  const actor = cardControllerV2(state, id) ?? target.owner;
  const own = state.players[actor];
  const opponent = state.players[actor === 0 ? 1 : 0];
  const zone = fieldZoneOf(state, actor, id);
  const attached = state.attachments[id] ?? [];
  const active = (source: string, no: string) => cardHasEffectIdentityV2(state, source, no)
    && !isCardEffectSuppressedV2(state, source) && !isCardProtectedFromCharacterEffectV2(state, id, source, c => resolve(c, "level"));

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
  if (active(id, "SD03-004") && zoneCardsV2(state, own.field.rear).includes(id)) add(id, "SD03-004", 2);
  if (!zone && !own.baseCards.includes(id)) return;

  const web = target.features.some(feature => feature.includes("蛛网"));
  const attachment = (no: string, value: number) => {
    for (const source of attached) if (active(source, no)) add(source, no + "/attachment", value);
  };
  attachment("SP01-033", 1);
  if (zone) attachment("SP01-037", 2);
  if (web) attachment("SP01-007", 1);
  attachment("SP01-028", -1);
  if (active(id, "SP01-047")) add(id, "SP01-047", attached.length);
  if (own.hand.length % 2 && active(id, "BP01-006")) add(id, "BP01-006", 2);
  if (!zone) return;

  const roles = fieldZones.flatMap(z => own.field[z]);
  const enemies = fieldZones.flatMap(z => opponent.field[z]);
  const battleSources = zoneCardsV2(state, roles);
  const enemySources = zoneCardsV2(state, enemies);
  const sources = (no: string) => battleSources.filter(card => active(card, no));
  const allies = (no: string) => controlledFaceUpCardsV2(state, actor).filter(card => active(card, no));
  const flank = zone === "flankLeft" || zone === "flankRight";
  const front = opponent.field.vanguard[0];
  if (target.features.some(f => f.includes("机械")) && battleSources.some(card => active(card, "BP02-019")) && resolve(id, "level") >= 4) {
    for (const card of battleSources) if (active(card, "BP02-019")) add(card, "BP02-019", roles.length);
  }
  if (roles.length < enemies.length && active(id, "BP02-057")) add(id, "BP02-057", 1);
  if (hasDoom(target.name)) {
    for (const card of battleSources) if (active(card, "BP02-093")) {
      replace(card, "BP02-093", roles.filter(role => state.cards[role].range === 0).length);
    }
  }
  if (actor === state.activePlayer && own.hand.length <= 5 && active(id, "BP02-095")) add(id, "BP02-095", own.hand.length);
  if (active(id, "PB02-014")) {
    const count = baseCardCount(state, actor);
    if (count <= 2) add(id, "PB02-014", count);
  }
  if (zone === "vanguard") {
    for (const id of zoneCardsV2(state, own.baseCards)) if (active(id, "SD06-013")) add(id, "SD06-013", 1);
    for (const ice of zoneCardsV2(state, opponent.field.rear)) {
      if (active(ice, "BP02-098")) replace(ice, "BP02-098", 0);
    }
    for (const card of sources("BP01-097")) replace(card, "BP01-097", 3);
    for (const card of enemySources) {
      if (active(card, "SP01-041")) add(card, "SP01-041", -(state.attachments[card]?.length ?? 0));
    }
    if (front) for (const card of sources("BP01-117")) {
      if (state.cards[front].attribute !== state.cards[card].attribute) add(card, "BP01-117", 1);
    }
    if (enemies.length === roles.length) for (const card of sources("BP01-084")) add(card, "BP01-084", 1);
  }
  if (flank) {
    const [left] = own.field.flankLeft;
    const [right] = own.field.flankRight;
    if (left && right && state.cards[left]?.level === state.cards[right]?.level) {
      for (const support of allies("BP01-029")) replace(support, "BP01-029", 2);
    }
    if (target.name.includes("奥创") && target.features.some(feature => feature.includes("机械"))) {
      for (const curse of sources("BP01-031")) add(curse, "BP01-031", 1);
    }
    if (active(id, "BP01-071")) add(id, "BP01-071", 2);
  }
  if (zone === "rear") {
    const support = allies("BP01-079");
    if (support.length && [...enemies, ...opponent.baseCards].some(card => resolve(card, "power") >= 5000)) {
      for (const card of support) add(card, "BP01-079", 1);
    }
  }
  for (const swarm of sources("SP01-045")) replace(swarm, "SP01-045", roles.filter(card => state.cards[card]?.power === 500).length);
  if (target.name.includes("钢铁侠")) {
    for (const armor of sources("BP01-024")) replace(armor, "BP01-024", 2);
  }
  if (web && state.activePlayer === actor && roles.length === enemies.length) {
    for (const mentor of sources("SP01-033")) add(mentor, "SP01-033/battle", 1);
  }
  if (active(id, "PB01-004")) {
    const count = roles.filter(card => card !== id && state.cards[card]?.features.some(f => f.includes("银河护卫队"))).length;
    add(id, "PB01-004", count);
  }
  if (front && active(id, "BP01-055")) add(id, "BP01-055", Math.floor(resolve(front, "power") / 3000));
  if (active(id, "BP01-088") && enemies.some(card => resolve(card, "power") >= 5000)) add(id, "BP01-088", 3);
  if (active(id, "BP01-089") && enemies.filter(card => resolve(card, "level") === 6).length === 1) add(id, "BP01-089/own", 1);
  for (const card of enemySources) {
    if (active(card, "BP01-089") && resolve(id, "level") === 6 && roles.filter(role => resolve(role, "level") === 6).length === 1) {
      add(card, "BP01-089/enemy", -1);
    }
  }
  return;
}
