import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, test } from "vitest";
import type { CardDatabase } from "../../types/card";
import {
  createGameV2, effectiveValueV2, executeAuthoritativeCommandV2, validateStateInvariantsV2,
  type GameCommandV2, type GameStateV2,
} from "../index";

const { cards } = JSON.parse(readFileSync(new URL("../../../../../public/cards.json", import.meta.url), "utf8")) as CardDatabase;

// Build two legal decks with actual print IDs. Set up only the initial board;
// never substitute card numbers, mutate printed stats or inject trigger events.
function board(...numbers: string[]) {
  const required = numbers.map(no => cards.find(c => c.card_no === no && c.card_type === 1)!);
  const colors = new Set(required.map(c => c.attribute));
  const chosen = new Map(required.map(c => [c.name, c.id]));
  for (const c of cards) {
    if (chosen.size === 50) break;
    if (c.card_type === 1 && colors.has(c.attribute) && !chosen.has(c.name)) chosen.set(c.name, c.id);
  }
  if (colors.size > 2 || chosen.size !== 50) throw Error("Invalid fixture deck");
  const deck = { name: "flow-judge", mainDeck: [...chosen.values()], rushDeck: Array(9).fill(cards.find(c => c.card_type === 2)!.id) };
  let s = createGameV2({ matchId: "judge", seed: "cross", players: [deck, deck], cardDefinitions: cards });
  const actor = s.activePlayer;
  const own = s.players[actor];
  const foe = s.players[actor === 0 ? 1 : 0];
  s.status = "playing";
  s.turnNumber = 3;
  s.decision = null;
  s.flow = { kind: "ACTION", actor };
  for (const seat of s.players) seat.deck.push(...seat.hand.splice(0));
  function put(zone: string[], no: string, seat = own) {
    const index = seat.deck.findIndex(id => s.cards[id].cardNo === no);
    if (index < 0) throw Error("Missing print " + no);
    const [id] = seat.deck.splice(index, 1);
    zone.push(id);
    return id;
  }
  function step(command: GameCommandV2) {
    const player = s.decision?.actor ?? ("priority" in s.flow ? s.flow.priority : s.activePlayer);
    const r = executeAuthoritativeCommandV2(s, {
      actor: player, command, expectedRevision: s.revision, commandId: "probe-" + s.revision,
    });
    if (!r.ok) throw Error(command.type + ": " + r.message);
    s = r.state;
    expect(validateStateInvariantsV2(s)).toEqual([]);
    return s;
  }
  function start() {
    step({ type: "END_ACTION_PHASE" });
    const { vanguard, flankLeft, flankRight, rear } = own.field;
    return step({ type: "SUBMIT_BATTLE_LAYOUT", layout: {
      vanguard: vanguard[0] ?? null, flankLeft: flankLeft[0] ?? null,
      flankRight: flankRight[0] ?? null, rear: rear[0] ?? null,
    } });
  }
  const answer = (...cardIds: string[]) => step({ type: "ANSWER_DECISION", decisionId: s.decision!.id, cardIds });
  const attack = (attackerId: string) => step({ type: "DECLARE_ATTACK", attackerId, target: { kind: "breach", zone: "vanguard" } });
  const pass = () => step({ type: "PASS_PRIORITY" });
  return { own, foe, actor, put, start, step, pass, attack, answer };
}

// Validate the setup independently of the final attack opportunity.
for (const method of ["summon", "move", "enter"] as const) {
  for (const wing of ["flankLeft", "flankRight"] as const) {
    const other = wing === "flankLeft" ? "flankRight" : "flankLeft";
    describe("303.2.a.4.9 " + method + " from " + wing, () => {
      let next: GameStateV2["flow"];
      let newcomer: string;
      beforeAll(() => {
        const b = method === "enter" ? board("SD03-014", "BP02-004", "SD03-018") : board("SD03-014", "SD04-010", "BP02-035");
        const { own, put } = b;
        const attacker = put(own.field[wing], "SD03-014");
        newcomer = method === "enter" ? put(own.hand, "BP02-004")
          : put(method === "move" ? own.baseCards : own.hand, "SD04-010");
        const source = method === "move" ? put(own.baseCards, "BP02-035") : newcomer;
        const payment = method === "enter" ? put(own.hand, "SD03-018") : newcomer;
        b.start();
        b.attack(attacker);
        b.pass();
        if (method === "summon") b.step({ type: "SUMMON_CHARACTER", cardId: newcomer, destination: other });
        else {
          b.step({ type: "ACTIVATE_EFFECT", sourceCardId: source, effectId: method === "move" ? "grapple-arrow" : "mutant-rescue" });
          b.answer(payment, "zone:" + other);
        }
        b.pass();
        const s = b.pass();
        expect(s.players[b.actor].field[other]).toEqual([newcomer]);
        expect(s.players[b.actor].timeline).toHaveLength(1);
        expect(effectiveValueV2(s, newcomer, "range")).toBe(3);
        expect(s.usage.attackedCardIdsByPlayer[b.actor]).toEqual([attacker]);
        next = s.flow;
      });
      test("the other wing still gets its first attack", () => {
        expect(next).toMatchObject({ kind: "BATTLE_ATTACK", zone: other, attackerId: newcomer });
      });
    });
  }
}

// docs/rules/rushdee-review.md R-032: reselecting within one attack can give
// the new defender a target event but should not repeat "when this attacks".
for (const no of ["BP02-068", "BP01-093"]) {
  describe("303.2.a.4.3.2.2 / R-032 " + no, () => {
    let after: GameStateV2;
    let attackerId: string;
    const mimic = no === "BP02-068";
    const expected = mimic ? 2500 : 5000;
    beforeAll(() => {
      const b = board(no, "SD03-014", ...(mimic ? ["BP01-067"] : []));
      attackerId = b.put(mimic ? b.own.field.vanguard : b.own.field.flankLeft, no);
      const helper = b.put(mimic ? b.own.hand : b.own.field.flankRight, "SD03-014");
      const extra = mimic ? b.put(b.own.hand, "BP01-067") : helper;
      const cardId = b.put(b.foe.hand, "SD03-014", b.foe);
      b.start();
      if (!mimic) b.step({ type: "CHOOSE_FLANK_ATTACKER", zone: "flankLeft" });
      b.attack(attackerId);
      if (mimic) b.answer("resolve");
      expect(effectiveValueV2(b.answer(helper), attackerId, "power")).toBe(expected);
      const blocked = b.step({ type: "SUMMON_CHARACTER", cardId, destination: "vanguard" });
      expect(blocked.flow.kind).toBe("BATTLE_TARGET");
      after = b.step({ type: "DECLARE_ATTACK", attackerId, target: { kind: "character", cardId } });
      expect(after.battle?.attackedCardIds).toEqual([attackerId]);
      expect(after.usage.attackedTargetCardIdsThisTurn).toEqual([cardId]);
      if (mimic && after.decision?.kind === "OPTIONAL_EFFECT") {
        b.answer("resolve");
        after = b.answer(extra);
      }
    });
    test("the same attack must not grant another activation", () => {
      expect({ power: effectiveValueV2(after, attackerId, "power"), decision: after.decision?.kind ?? null })
        .toEqual({ power: expected, decision: null });
    });
  });
}

test("R-032: a newly targeted blue defender still permits Ant-Man to respond", () => {
  const b = board("SD03-014", "SD03-016");
  const attackerId = b.put(b.own.field.vanguard, "SD03-014");
  const cardId = b.put(b.foe.hand, "SD03-014", b.foe);
  const ant = b.put(b.foe.hand, "SD03-016", b.foe);
  b.start();
  expect(b.attack(attackerId).decision).toBeNull();
  const blocked = b.step({ type: "SUMMON_CHARACTER", cardId, destination: "vanguard" });
  expect(blocked.flow.kind).toBe("BATTLE_TARGET");
  const next = b.step({ type: "DECLARE_ATTACK", attackerId, target: { kind: "character", cardId } });
  expect(next.decision).toMatchObject({ kind: "OPTIONAL_EFFECT", actor: 1 - b.actor });
  const attached = b.answer("resolve");
  expect(attached.attachments[attackerId]).toEqual([ant]);
  expect(effectiveValueV2(attached, attackerId, "range")).toBe(1);
});

test("103: the ninth point ends the game before a second wing can attack", () => {
  const b = board("SD03-014", "SD04-010");
  const attackerId = b.put(b.own.field.vanguard, "SD03-014");
  b.put(b.own.field.flankRight, "SD04-010");
  b.own.timeline.push(...b.own.rushDeck.splice(0, 8));
  b.start();
  b.attack(attackerId);
  b.pass();
  const s = b.pass();
  expect(s.players[b.actor].timeline).toHaveLength(9);
  expect(s.players[1 - b.actor].timeline).toHaveLength(0);
  expect(s).toMatchObject({ status: "finished", winner: b.actor, decision: null });
});
