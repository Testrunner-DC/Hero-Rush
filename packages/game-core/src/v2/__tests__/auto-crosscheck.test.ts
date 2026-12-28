import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { CardDatabase } from "../../types/card";
import { createGameV2, effectiveKeywordsV2, effectiveValueV2, projectBattleViewV2 } from "../index";
import { legalAttackTargetsV2 } from "../battleTargetRules";

const { cards } = JSON.parse(readFileSync(new URL("../../../../../public/cards.json", import.meta.url), "utf8")) as CardDatabase;
const deck = { name: "probe", mainDeck: [...new Map(cards.filter(c => c.card_type === 1).map(c => [c.name, c.id])).values()].slice(0, 50),
  rushDeck: Array(9).fill(cards.find(c => c.card_type === 2)!.id) };
function fixture() {
  const state = createGameV2({ matchId: "auto", seed: "cross", players: [deck, deck], cardDefinitions: cards });
  const actor = state.activePlayer;
  const own = state.players[actor];
  const foe = state.players[actor === 0 ? 1 : 0];
  state.status = "playing";
  state.decision = null;
  state.flow = { kind: "ACTION", actor };
  for (const seat of state.players) seat.deck.push(...seat.hand.splice(0));
  function put(zone: string[], cardNo = "neutral", owner = own) {
    const id = owner.deck.pop()!;
    zone.push(id);
    Object.assign(state.cards[id], { cardNo, name: cardNo, printedKeywords: [], range: 3, level: 4,
      power: 5000, features: ["人类", "机械", "蛛网"], attribute: 1 });
    return id;
  }
  return { state, actor, own, foe, put, stat: (id: string, type: "power" | "level" | "range") => effectiveValueV2(state, id, type) };
}

describe("AUTO printed zone, controller and affected card cross-check", () => {
  it("BP01-089 counts Lv6 characters, ignoring lower levels and the base", () => {
    const { state, own, foe, put, stat } = fixture();
    const ant = put(own.field.rear, "BP01-089");
    const six = put(foe.field.rear, "neutral", foe);
    const lower = put(foe.field.flankLeft, "neutral", foe);
    state.cards[put(foe.baseCards, "neutral", foe)].level = 6;
    expect(stat(ant, "range")).toBe(3);
    state.cards[six].level = 6;
    expect([ant, six, lower].map(id => stat(id, "range"))).toEqual([4, 2, 3]);
    state.cards[lower].level = 6;
    expect([ant, six, lower].map(id => stat(id, "range"))).toEqual([3, 3, 3]);
  });

  it("SP01-013 mitigates independent losses without cancelling positive bonuses", () => {
    const { state, own, foe, put, stat } = fixture();
    const tony = put(own.field.rear, "SP01-013");
    const id = put(own.field.vanguard);
    state.cards[put(own.baseCards)].level = 6;
    const enemy = put(foe.field.rear, "SD02-003", foe);
    for (const value of [1000, -1000, -300]) {
      state.modifiers.push({ id: String(value), sourceCardId: value > 0 ? tony : enemy, targetCardId: id, type: "power", value, duration: "turn" });
    }
    // +1000 bonus, -500 after mitigation, -300 and continuous -500 both cancelled.
    expect(stat(id, "power")).toBe(5500);
    state.cards[id].cardNo = "SP01-052";
    // Each penalty is doubled, then reduced by 500: 1500, 100, 500.
    expect(stat(id, "power")).toBe(3900);
    state.modifiers.reverse();
    expect(stat(id, "power")).toBe(3900);
  });

  it.each([
    ["BP01-004", 1000, 0], ["BP01-006", 5500, 0], ["BP01-058", 3500, 0], ["BP01-076", 1000, 0], ["SP01-047", 1000, 1],
    ["BP01-036", 0, 0], ["PB01-006", 0, 0], ["SP01-027", 0, 0],
  ] as const)("%s in face-up base uses FIELD abilities only", (no, power, range) => {
    const { own, foe, state, put, stat } = fixture();
    const id = put(own.baseCards, no, foe);
    put(foe.field.vanguard, "enemy", foe);
    put(own.retreat, "洛基");
    put(own.void);
    put(own.hand);
    put(own.hand);
    put(state.attachments[id] = []);
    expect(stat(id, "power")).toBe(5000 + power);
    expect(stat(id, "range")).toBe(3 + range);
    expect(stat(id, "level")).toBe(no === "BP01-004" ? 5 : 4);
  });

  it.each([
    ["BP01-081", 1, 0], ["SP01-007", 4, 0], ["SP01-024", 3, -1000],
    ["SP01-028", 2, 0], ["SP01-029", 3, 3000], ["SP01-037", 3, 0],
  ] as const)("%s follows the host's zone and controller", (no, range, power) => {
    const { own, foe, state, put, stat } = fixture();
    const id = put(own.baseCards, "host", foe);
    put(state.attachments[id] = [], no);
    expect(stat(id, "range")).toBe(range);
    expect(stat(id, "power")).toBe(5000 + power);
    own.field.vanguard.push(own.baseCards.pop()!);
    expect(stat(id, "range")).toBe(no === "SP01-037" ? 5 : range);
    expect(stat(id, "power")).toBe(5000 + power);
  });

  it("SD01-008 excludes high-level attachments from the character threshold", () => {
    const { own, foe, state, put, stat } = fixture();
    const source = put(own.hand, "SD01-008");
    const host = put(foe.baseCards, "host", foe);
    state.cards[host].level = 3;
    put(state.attachments[host] = []);
    expect(stat(source, "level")).toBe(2);
    state.cards[host].level = 4;
    expect(stat(source, "level")).toBe(4);
  });

  it("SD03-004 and SD01-017 use controller despite original ownership", () => {
    const { own, foe, state, put, stat } = fixture();
    const rear = put(own.field.rear, "SD03-004", foe);
    expect(stat(rear, "range")).toBe(5);
    own.baseCards.push(own.field.rear.pop()!);
    expect(stat(rear, "level")).toBe(5);
    const solo = put(own.field.vanguard, "SD01-017", foe);
    expect(effectiveKeywordsV2(state, solo)).toContain("combo");
    put(own.field.flankLeft);
    expect(effectiveKeywordsV2(state, solo)).not.toContain("combo");
  });

  it("SP01-051 checks effective Lv1 on FIELD and Lv6 in BATTLE", () => {
    const { own, foe, state, put } = fixture();
    const id = put(own.field.rear, "SP01-051", foe);
    const base = put(foe.baseCards, "base", foe);
    const front = put(foe.field.vanguard, "front", foe);
    put(state.attachments[front] = [], "BP01-030", foe);
    state.modifiers.push({ id: "lv", type: "level", sourceCardId: base, targetCardId: base, value: -3, duration: "turn" });
    expect(effectiveKeywordsV2(state, id)).toEqual(["combo", "assault"]);
    state.modifiers = [];
    foe.baseCards.push(foe.field.vanguard.pop()!);
    expect(effectiveKeywordsV2(state, id)).toEqual([]);
  });

  it("SP01-013 counts effective Lv6 on the controller's FIELD and caps mitigation", () => {
    const { own, foe, state, put, stat } = fixture();
    const rear = put(own.field.rear, "SP01-013", foe);
    const target = put(own.field.vanguard, "controlled", foe);
    const six = put(own.baseCards);
    put(state.attachments[six] = [], "BP01-030");
    state.modifiers.push({ id: "down", sourceCardId: rear, targetCardId: target, type: "power", value: -1000, duration: "turn" });
    expect(stat(target, "power")).toBe(4500);
    state.modifiers[0].value = -200;
    expect(stat(target, "power")).toBe(5000);
    own.retreat.push(state.attachments[six].pop()!);
    expect(stat(target, "power")).toBe(4800);
  });

  it("BP01-049 changes character distance only, across targeting and combat view", () => {
    const { own, foe, actor, state, put, stat } = fixture();
    const id = put(own.field.rear, "BP01-049");
    state.cards[id].range = 1;
    const target = { kind: "character" as const, cardId: put(foe.field.rear, "rear", foe) };
    const options = () => legalAttackTargetsV2(state, actor, id, card => stat(card, "range"), () => true);
    expect(options()).toEqual([target]);
    state.battle = { attackerId: id, target, priorityPlayer: actor, order: ["rear"], cursor: 0,
      attackedCardIds: [id], consecutivePasses: 0, responseSummoned: [false, false] };
    state.flow = { kind: "BATTLE_RESPONSE", actor, priority: actor };
    expect(projectBattleViewV2(state, actor, "test").combat?.distance).toBe(1);
    put(state.attachments[id] = [], "SP01-067");
    expect(options()).toEqual([]);
    expect(projectBattleViewV2(state, actor, "test").combat?.distance).toBe(5);
  });
});
