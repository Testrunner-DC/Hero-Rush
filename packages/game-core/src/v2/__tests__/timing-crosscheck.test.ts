import { createScenarioRoster } from "./scenarioRoster";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { CardDatabase } from "../../types/card";
import {
  applyAtomicOperationsV2, collectTriggeredEffectsV2, getEffectV2, prepareEffectResolutionV2,
  type GameEventV2, type PlayerIndex,
} from "../index";

const { cards } = JSON.parse(readFileSync(new URL("../../../../../public/cards.json", import.meta.url), "utf8")) as CardDatabase;
const prints = ["SD03-018", "BP01-085", "BP01-003", "BP01-094", "SD03-016", "BP01-081", "SD01-003",
  "SD01-007", "SD03-006", "BP01-101", "BP01-047", "BP01-052", "BP01-010", "BP01-074", "BP01-033", "BP01-093",
  "SD02-011", "BP01-113", "BP01-116", "PB01-003", "EB01-006", "SD03-010"];
const roster = [...prints, "BP01-047", "SD03-006", "SD03-006"].map(no => cards.find(c => c.card_no === no)!);
const deck = {
  mainDeck: [...roster.map(c => c.id), ...[...new Map(cards.filter(c => c.card_type === 1 &&
    !roster.some(entry => entry.name === c.name)).map(c => [c.name, c.id])).values()].slice(0, 50 - roster.length)],
  rushDeck: Array(9).fill("SD03-019-U"),
};
const initial = createScenarioRoster({ matchId: "timing", seed: "timing", cardDefinitions: cards,
  players: [{ name: "A", ...deck }, { name: "B", ...deck }] });

function board() {
  const s = structuredClone(initial);
  const a = s.activePlayer;
  const b: PlayerIndex = a === 1 ? 0 : 1;
  s.status = "playing";
  s.flow = { kind: "ACTION", actor: a };
  s.decision = null;
  for (const player of s.players) player.deck.push(...player.hand.splice(0));
  const put = (no: string, area: string[], owner: PlayerIndex = a) => {
    const pile = s.players[owner].deck;
    const i = pile.findIndex(id => s.cards[id].cardNo === no);
    if (i < 0) throw new Error(no);
    const [id] = pile.splice(i, 1);
    area.push(id);
    return id;
  };
  const triggers = (id: string, event: GameEventV2) =>
    collectTriggeredEffectsV2(s, [event]).filter(item => item.sourceCardId === id);
  return { s, a, b, own: s.players[a], foe: s.players[b], put, triggers };
}

const zones = ["vanguard", "flankLeft", "flankRight", "rear"] as const;

describe("English timing and controller cross-check", () => {
  it.each(["SD03-018", "BP01-085"])("%s triggers at either turn end and the controller chooses", no => {
    const { s, a, b, own, put, triggers } = board();
    const source = put(no, own.baseCards);
    const cost = put("SD03-006", own.retreat);
    for (const actor of [a, b]) {
      s.activePlayer = actor;
      const queued = triggers(source, { type: "END_TRIGGERS_PROCESSED", actor });
      expect(queued).toHaveLength(1);
      expect(queued[0]).toMatchObject({ controller: a, targeting: { choices: [cost] } });
      expect(prepareEffectResolutionV2(s, queued).state.decision).toMatchObject({ kind: "OPTIONAL_EFFECT", actor: a });
      expect(triggers(source, { type: "TURN_STARTED", actor })).toEqual([]);
    }
  });

  it.each(zones)("BP01-003 tests WING, prior attack and own turn independently at %s", zone => {
    const { s, a, b, own, foe, put, triggers } = board();
    const source = put("BP01-003", own.field[zone]);
    put("SD03-006", foe.field.rear, b);
    const end = (actor: PlayerIndex) => triggers(source, { type: "END_TRIGGERS_PROCESSED", actor });
    expect(end(b)).toHaveLength(0);
    expect(end(a)).toHaveLength(zone.startsWith("flank") ? 1 : 0);
    s.usage.attackedCardIdsByPlayer[a].push(source);
    expect(end(a)).toHaveLength(0);
  });

  it.each(zones)("BP01-113 and 116 distinguish BACK and WING of the attacking opponent at %s", zone => {
    const { a, b, own, foe, put, triggers } = board();
    const rear = put("BP01-113", own.baseCards);
    const flank = put("BP01-116", own.field.rear);
    const attackerId = put("SD03-006", foe.field[zone], b);
    const attack = (actor: PlayerIndex): GameEventV2 => ({ type: "ATTACK_DECLARED", actor, attackerId, target: { kind: "character", cardId: flank } });
    expect(triggers(rear, attack(b))).toHaveLength(zone === "rear" ? 1 : 0);
    expect(triggers(flank, attack(b))).toHaveLength(zone.startsWith("flank") ? 1 : 0);
    for (const source of [rear, flank]) expect(triggers(source, attack(a))).toHaveLength(0);
  });

  it.each(zones)("BACK abilities check the actual slot for ACTI, COUNTER and TRIG at %s", zone => {
    for (const [no, effect] of [["BP01-010", "evolution-load-rear-recover"], ["BP01-074", "wisdom-curse-mister-fantastic"]]) {
      const { s, own, put, a } = board();
      const source = put(no, own.field[zone]);
      put("SD03-006", own.baseCovered);
      put("SD03-006", own.retreat);
      const ability = getEffectV2(no, effect)!;
      expect(ability.canActivate!(s, a, source)).toBe(zone === "rear");
      s.usage.effectUseKeysThisTurn.push(source + ":" + effect);
      expect(ability.canActivate!(s, a, source)).toBe(false);
    }
    const { s, own, foe, a, b, put, triggers } = board();
    const source = put("BP01-033", own.field[zone]);
    const attackerId = put("SD03-006", own.field[zone === "vanguard" ? "rear" : "vanguard"]);
    s.cards[attackerId].features = ["复仇者联盟"];
    const cardId = put("SD03-006", foe.field.rear, b);
    const attack = (actor: PlayerIndex): GameEventV2 => ({ type: "ATTACK_DECLARED", actor, attackerId, target: { kind: "character", cardId } });
    expect(triggers(source, attack(a))).toHaveLength(zone === "rear" ? 1 : 0);
    expect(triggers(source, attack(b))).toHaveLength(0);
  });

  it.each(["base", "vanguard"] as const)("PB01-003 distinguishes entry by effect, EB01-006 and SD03-010 see both at %s", destination => {
    const { s, own, foe, a, b, put, triggers } = board();
    const dancer = put("PB01-003", own.baseCards);
    const strike = put("EB01-006", own.field.rear);
    const ally = put("SD03-010", own.hand);
    const cardId = put("SD03-006", destination === "base" ? foe.baseCards : foe.field.vanguard, b);
    s.cards[cardId].level = 6;
    for (const placementKind of ["effect", "summon"] as const) {
      const event: GameEventV2 = { type: "CHARACTER_PLACED", actor: b, cardId, destination, placementKind };
      expect(triggers(dancer, event)).toHaveLength(placementKind === "effect" ? 1 : 0);
      expect(triggers(strike, event)).toHaveLength(1);
      expect(triggers(ally, event)).toHaveLength(1);
      for (const source of [dancer, strike, ally]) expect(triggers(source, { ...event, actor: a })).toHaveLength(0);
    }
  });

  it.each(["SD03-016", "BP01-081"])("%s protects a controlled blue character owned by the opponent", no => {
    const { a, b, own, foe, put, triggers } = board();
    const source = put(no, own.hand);
    const ally = put("SD03-006", own.field.rear, b);
    const attackerId = put("SD03-006", foe.field.rear, b);
    const attack = (actor: PlayerIndex): GameEventV2 => ({ type: "ATTACK_DECLARED", actor, attackerId, target: { kind: "character", cardId: ally } });
    expect(triggers(source, attack(b))[0]?.operations).toContainEqual(expect.objectContaining({ kind: "ATTACH", hostCardId: attackerId }));
    expect(triggers(source, attack(a))).toHaveLength(0);
  });

  it("SD01-003 follows controller, sign, and one use per turn for either stat", () => {
    const { s, own, foe, b, put, triggers } = board();
    const source = put("SD01-003", own.field.rear);
    const ally = put("SD03-006", own.baseCards, b);
    const enemy = put("SD03-006", foe.field.rear);
    const changed = (targetCardId: string, valueType: "power" | "range", delta: number): GameEventV2 =>
      ({ type: "CARD_VALUE_CHANGED", targetCardId, valueType, delta, sourceCardId: source });
    for (const stat of ["power", "range"] as const) {
      expect(triggers(source, changed(ally, stat, 1))).toHaveLength(1);
      expect(triggers(source, changed(enemy, stat, 1))).toHaveLength(0);
      expect(triggers(source, changed(ally, stat, -1))).toHaveLength(0);
    }
    s.usage.effectUseKeysThisTurn.push(source + ":coordinated-fire");
    expect(triggers(source, changed(ally, "range", 1))).toHaveLength(0);
  });

  it("SD01-007 resolves against an opposing character owned by the player", () => {
    const { s, own, foe, a, put } = board();
    const source = put("SD01-007", own.field.rear);
    const cost = put("SD03-006", own.hand);
    const enemy = put("SD03-006", foe.field.rear);
    const def = getEffectV2("SD01-007", "fire-support")!;
    for (const ids of [[cost, enemy], [enemy, cost]]) {
      expect(def.validateTargets!(s, a, source, ids)).toBeNull();
      const result = applyAtomicOperationsV2(s, def.buildOperations(s, a, source, ids), source);
      expect(result.state.players[a].retreat).toContain(cost);
      expect(result.state.modifiers).toContainEqual(expect.objectContaining({ targetCardId: enemy, value: -2000 }));
    }
  });

  it("BP01-047 excludes immobilized armor on activation, selection and recheck", () => {
    const { s, own, a, put } = board();
    const source = put("BP01-047", own.baseCards);
    const host = put("SD03-006", own.field.rear);
    const armor = put("BP01-052", s.attachments[host] = []);
    const def = getEffectV2("BP01-047", "central-control-hulkbuster")!;
    expect(def.canActivate!(s, a, source)).toBe(true);
    expect(def.validateTargets!(s, a, source, [armor, "zone:vanguard"])).toBeNull();
    s.usage.movementBlockedCardIds.push(armor);
    expect(def.canActivate!(s, a, source)).toBe(false);
    expect(def.targeting!(s, a, source).choices).not.toContain(armor);
    expect(def.validateTargets!(s, a, source, [armor, "zone:vanguard"])).not.toBeNull();
  });

  it.each([1, 2, 3])("BP01-101 counts %i paid cards even when two attachments follow", x => {
    const { s, own, a, put } = board();
    const source = put("BP01-101", own.field.rear);
    const host = put("SD03-006", own.baseCards);
    s.attachments[host] = [];
    for (const no of ["BP01-052", "SD03-016"]) put(no, s.attachments[host]);
    const payment = [host];
    while (payment.length < x) payment.push(put("BP01-047", own.baseCovered));
    const hand = [1, 2, 3].map(level => {
      const id = put(["BP01-010", "BP01-074", "BP01-033"][level - 1], own.hand);
      s.cards[id].level = level;
      return id;
    });
    const def = getEffectV2("BP01-101", "split-arrow-retreat-base")!;
    const outcome = applyAtomicOperationsV2(s, def.buildOperations(s, a, source, payment), source);
    const queued = collectTriggeredEffectsV2(outcome.state, outcome.events).find(item => item.effectId === "split-arrow-place");
    expect(queued?.targeting?.choices.filter(id => hand.includes(id))).toEqual([hand[x - 1]]);
  });
});
