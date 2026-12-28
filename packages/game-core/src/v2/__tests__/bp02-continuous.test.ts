import { describe, expect, it } from "vitest";
import {
  applyAtomicOperationsV2, effectiveKeywordsV2, executeAuthoritativeCommandV2, effectiveValueV2, type GameStateV2,
} from "../index";
import { effectiveBattleDistanceV2, attackBlockedV2 } from "../battleTargetRules";
import { fixture, play } from "./expansionFixture";

function beginBattle(s: GameStateV2) {
  const field = s.players[s.activePlayer].field;
  const adjust = play({ ...s, turnNumber: 2 }, { type: "END_ACTION_PHASE" });
  return play(adjust, { type: "SUBMIT_BATTLE_LAYOUT", layout: {
    vanguard: field.vanguard[0] ?? null, rear: field.rear[0] ?? null,
    flankLeft: field.flankLeft[0] ?? null, flankRight: field.flankRight[0] ?? null,
  } });
}

describe("BP02 continuous effects and command boundaries", () => {
  it.each(["active", "muted", "defending"])("048 skips only its own fight response (%s)", mode => {
    const { state, actor, own, foe, put, putPrinted } = fixture();
    const attackerId = mode === "defending" ? put(own.field.vanguard) : putPrinted(own.field.vanguard, "BP02-048");
    const cardId = mode === "defending" ? putPrinted(foe.field.vanguard, "BP02-048", foe) : put(foe.field.vanguard, "neutral", foe);
    if (mode === "muted") state.usage.suppressedCardIds = [attackerId];
    const result = play(beginBattle(state), { type: "DECLARE_ATTACK", attackerId, target: { kind: "character", cardId } });
    expect(result.flow).toMatchObject({ kind: mode === "active" ? "TURN_RESPONSE" : "BATTLE_RESPONSE", priority: 1 - actor });
    expect(result.players[1 - actor].retreat).toEqual(mode === "active" ? [cardId] : []);
  });

  it("048 resolves the enemy attack trigger before skipping the response", () => {
    const { state, actor, own, foe, put, putPrinted } = fixture();
    const attackerId = putPrinted(own.field.vanguard, "BP02-048");
    const cardId = putPrinted(foe.field.vanguard, "BP02-059", foe);
    for (let i = 0; i < 3; i++) put(foe.retreat, "neutral", foe);
    const result = play(beginBattle(state), { type: "DECLARE_ATTACK", attackerId, target: { kind: "character", cardId } });
    expect(result.decision).toMatchObject({ kind: "EFFECT_TARGETS", actor: 1 - actor, choices: foe.retreat });
    const reply = executeAuthoritativeCommandV2(result, {
      actor: actor === 0 ? 1 : 0, commandId: "resolve-mirror", expectedRevision: result.revision,
      command: { type: "ANSWER_DECISION", decisionId: result.decision!.id, cardIds: foe.retreat },
    });
    if (!reply.ok) throw Error(reply.message);
    expect(reply.state.players[1 - actor].void).toEqual(foe.retreat);
    expect(reply.state.flow.kind).toBe("TURN_RESPONSE");
  });

  it("058 changes only the opposing vanguard pair to distance three during battle", () => {
    const { state, own, foe, put, putPrinted } = fixture();
    const attackerId = put(own.field.vanguard);
    state.cards[attackerId].range = 2;
    const flank = put(own.field.flankLeft);
    const cardId = putPrinted(foe.field.vanguard, "BP02-058", foe);
    expect(effectiveBattleDistanceV2(state, attackerId, cardId)).toBe(1);
    const battle = beginBattle(state);
    expect(effectiveBattleDistanceV2(battle, attackerId, cardId)).toBe(3);
    expect(effectiveBattleDistanceV2(battle, cardId, flank)).toBe(2);
    const attack = { type: "DECLARE_ATTACK", attackerId, target: { kind: "character", cardId } } as const;
    expect(executeAuthoritativeCommandV2(battle, {
      actor: battle.activePlayer, commandId: "out-of-range", expectedRevision: battle.revision, command: attack,
    })).toMatchObject({ ok: false, code: "ATTACK_OUT_OF_RANGE" });
    battle.usage.suppressedCardIds = [cardId];
    expect(play(battle, attack).flow.kind).toBe("BATTLE_RESPONSE");
  });

  it("020 checks duplicate names in the same battle zone, excluding the base and the other player", () => {
    const { state, own, foe, putPrinted } = fixture();
    const id = putPrinted(own.field.vanguard, "BP02-020");
    putPrinted(own.baseCards, "BP02-020");
    putPrinted(foe.field.rear, "BP02-020", foe);
    expect(attackBlockedV2(state, id)).toBe(false);
    const other = putPrinted(own.field.rear, "BP02-020");
    expect(attackBlockedV2(state, id)).toBe(true);
    state.usage.suppressedCardIds = [id];
    expect(attackBlockedV2(state, id)).toBe(false);
    expect(attackBlockedV2(state, other)).toBe(true);
  });

  it("086 bars exactly effective Lv6 payments on the opposing side, not covers or Lv7", () => {
    const { state, own, foe, put, putPrinted } = fixture();
    const blocker = putPrinted(foe.baseCards, "BP02-086", foe);
    const cardId = putPrinted(own.hand, "BP02-048");
    const six = putPrinted(own.baseCards, "BP02-058");
    const covered = putPrinted(own.baseCovered, "BP02-058");
    const five = put(own.field.rear);
    const seven = put(own.field.flankRight);
    state.cards[five].level = 5;
    state.cards[seven].level = 7;
    const payment = () => play(state, { type: "SUMMON_CHARACTER", cardId }).decision!;
    expect(payment().kind).toBe("SUMMON_PAYMENT");
    expect(payment().choices).not.toContain(six);
    expect(payment().choices).toEqual(expect.arrayContaining([five, covered, seven]));
    putPrinted(state.attachments[five] = [], "BP02-053");
    expect(effectiveValueV2(state, five, "level")).toBe(6);
    expect(executeAuthoritativeCommandV2(state, {
      actor: state.activePlayer, commandId: "no-payment", expectedRevision: state.revision,
      command: { type: "SUMMON_CHARACTER", cardId },
    })).toMatchObject({ ok: false, code: "COST_MISMATCH" });
    state.usage.suppressedCardIds = [blocker];
    expect(payment().choices).toEqual(expect.arrayContaining([six, five]));
  });

  it("083 guards the host and both attachments only from enemy effects of matching effective Lv", () => {
    const { state, own, foe, put, putPrinted } = fixture();
    const host = put(own.field.rear);
    const attachments = state.attachments[host] = [] as string[];
    const guard = putPrinted(attachments, "BP02-083");
    const sibling = put(attachments);
    const enemy = put(foe.field.vanguard, "neutral", foe);
    const ally = put(own.baseCards);
    state.cards[enemy].level = state.cards[ally].level = 2;
    const retreat = (target: string, source = enemy) => applyAtomicOperationsV2(state, [
      { kind: "RETREAT", cardIds: [target] },
    ], source).trace[0].succeeded;
    for (const target of [host, guard, sibling]) {
      expect(retreat(target), target).toBe(false);
      expect(retreat(target, ally), target).toBe(true);
    }
    state.cards[enemy].level = 3;
    expect(retreat(host)).toBe(true);
    put(attachments);
    expect(retreat(host)).toBe(false);
    state.usage.suppressedCardIds = [guard];
    expect(retreat(host)).toBe(true);
  });

  it.each(["BP02-011", "BP02-044"])("%s suppresses attached effects but counts each card", no => {
    const { state, own, putPrinted, stat } = fixture();
    const host = putPrinted(own.field.rear, no);
    const attachments = state.attachments[host] = [] as string[];
    putPrinted(attachments, "BP02-082");
    putPrinted(attachments, "BP02-030");
    putPrinted(attachments, "BP02-083");
    expect(stat(host, "power")).toBe(state.cards[host].power + 3000);
    expect(stat(host, "level")).toBe(state.cards[host].level);
    state.usage.suppressedCardIds = [host];
    expect(stat(host, "level")).toBe(state.cards[host].level + 4);
    expect(stat(host, "power")).toBe(state.cards[host].power + 2000);
  });

  it("007, 022, 030, 053, 082 buff only their host and 022 expires outside battle", () => {
    const { state, own, put, putPrinted, stat } = fixture();
    const host = put(own.field.vanguard);
    const attachments = state.attachments[host] = [] as string[];
    for (const no of ["007", "022", "030", "053", "082"]) putPrinted(attachments, "BP02-" + no);
    expect(stat(host, "power")).toBe(8000);
    const ultron = put(own.field.rear);
    state.cards[ultron].name = "奥创";
    expect(stat(host, "power")).toBe(9000);
    expect(stat(host, "level")).toBe(9);
    expect(stat(host, "range")).toBe(4);
    const battle = beginBattle(state);
    expect(effectiveValueV2(battle, host, "power")).toBe(11000);
    expect(effectiveValueV2(battle, host, "range")).toBe(5);
    expect(effectiveValueV2(battle, ultron, "power")).toBe(5000);
  });

  it("010 and 054 check the target's precise position, feature and the source controller's gaps", () => {
    const { state, own, foe, put, putPrinted, stat } = fixture();
    const rear = put(own.field.rear);
    const front = put(own.field.vanguard);
    putPrinted(foe.field.rear, "BP02-010", foe);
    putPrinted(foe.field.flankLeft, "BP02-054", foe);
    expect(stat(rear, "level")).toBe(1);
    expect(stat(rear, "power")).toBe(7500);
    expect(stat(front, "power")).toBe(5000);
    expect(stat(front, "range")).toBe(1);
    expect(stat(rear, "range")).toBe(3);
    state.cards[rear].features = ["变种人"];
    put(foe.field.vanguard, "neutral", foe);
    expect(stat(front, "range")).toBe(2);
    expect(stat(rear, "level")).toBe(4);
    expect(stat(rear, "power")).toBe(5000);
  });

  it("013 counts all Machine cards, 052 counts only base characters and 090 counts all named cards", () => {
    const { state, own, putPrinted, stat } = fixture();
    const machine = putPrinted(own.field.vanguard, "BP02-013");
    const valkyrie = putPrinted(own.field.rear, "BP02-052");
    const bot = putPrinted(own.baseCards, "BP02-090");
    putPrinted(own.baseCovered, "BP02-076");
    putPrinted(state.attachments[machine] = [], "BP02-077");
    expect(stat(machine, "power")).toBe(6000);
    expect(stat(valkyrie, "power")).toBe(1500);
    expect(stat(bot, "range")).toBe(2);
    expect(stat(bot, "power")).toBe(3000);
    own.field.flankLeft.push(own.field.vanguard.pop()!);
    expect(stat(machine, "power")).toBe(3000);
  });

  it("018 needs a strictly smaller hand and only buffs Hulk characters in battle", () => {
    const { state, own, foe, put, putPrinted, stat } = fixture();
    putPrinted(own.baseCards, "BP02-018");
    const target = put(own.field.vanguard);
    const excluded = put(own.baseCards);
    state.cards[target].name = state.cards[excluded].name = "浩克";
    expect(stat(target, "range")).toBe(3);
    put(foe.hand, "neutral", foe);
    expect(stat(target, "range")).toBe(4);
    expect(stat(target, "power")).toBe(6000);
    expect(stat(excluded, "power")).toBe(5000);
    put(own.hand);
    expect(stat(target, "power")).toBe(5000);
  });

  it("046 checks Scarlet Witch and Vision independently and sums only other Mutant characters", () => {
    const { state, own, putPrinted, stat } = fixture();
    const source = putPrinted(own.field.vanguard, "BP02-046");
    putPrinted(own.baseCards, "BP02-072");
    putPrinted(own.field.rear, "BP02-048");
    putPrinted(own.baseCovered, "BP02-056");
    putPrinted(state.attachments[source] = [], "BP02-085");
    expect(stat(source, "power")).toBe(1000);
    putPrinted(own.retreat, "BP02-025");
    expect(stat(source, "power")).toBe(10000);
    expect(effectiveKeywordsV2(state, source)).not.toContain("airRaid");
    putPrinted(own.retreat, "BP02-017");
    expect(effectiveKeywordsV2(state, source)).toContain("airRaid");
    state.usage.suppressedCardIds = [source];
    expect(stat(source, "power")).toBe(1000);
    expect(effectiveKeywordsV2(state, source)).not.toContain("airRaid");
  });

  it("056 changes to Lv0 on field; 072 gains only in base; 071 counts attachments for both stats", () => {
    const { own, state, put, putPrinted, stat } = fixture();
    const zero = putPrinted(own.hand, "BP02-056");
    const base = putPrinted(own.baseCards, "BP02-072");
    const doom = putPrinted(own.field.vanguard, "BP02-071");
    const attached = state.attachments[doom] = [] as string[];
    put(attached);
    put(attached);
    expect(stat(doom, "level")).toBe(5);
    expect(stat(doom, "range")).toBe(2);
    expect(stat(zero, "level")).toBe(6);
    expect(stat(base, "level")).toBe(4);
    own.field.rear.push(own.baseCards.pop()!);
    own.baseCards.push(own.hand.pop()!);
    expect(stat(zero, "level")).toBe(0);
    expect(stat(base, "level")).toBe(2);
  });

  it("078 scales with both players' unoccupied battle slots, never with empty base slots", () => {
    const { own, foe, put, putPrinted, stat } = fixture();
    const source = putPrinted(own.baseCards, "BP02-078");
    expect(stat(source, "range")).toBe(8);
    expect(stat(source, "power")).toBe(9000);
    put(foe.field.rear, "neutral", foe);
    put(own.field.flankLeft);
    put(own.baseCovered);
    expect(stat(source, "range")).toBe(6);
    expect(stat(source, "power")).toBe(7000);
  });

  it("083 prevents the matching enemy 010 aura on a Human rear even when its effective Lv changes", () => {
    const { state, own, foe, put, putPrinted, stat } = fixture();
    const rear = put(own.field.rear);
    const attachments = state.attachments[rear] = [] as string[];
    putPrinted(attachments, "BP02-083");
    put(attachments);
    put(attachments);
    const source = putPrinted(foe.field.vanguard, "BP02-010", foe);
    expect(stat(rear, "power")).toBe(5000);
    expect(stat(rear, "level")).toBe(4);
    putPrinted(state.attachments[source] = [], "BP02-053", foe);
    expect(stat(source, "level")).toBe(4);
    expect(stat(rear, "level")).toBe(1);
    expect(stat(rear, "power")).toBe(7500);
    put(attachments);
    expect(stat(rear, "power")).toBe(5000);
  });
});
