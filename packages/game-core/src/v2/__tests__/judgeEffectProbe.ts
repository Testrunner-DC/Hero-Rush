import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { CardDatabase } from "../../types/card";
import { createGameV2, effectiveValueV2, executeAuthoritativeCommandV2, validateStateInvariantsV2, type GameCommandV2 } from "../index";
import { fixture, play } from "./expansionFixture";

const { cards } = JSON.parse(readFileSync(new URL("../../../../../public/cards.json", import.meta.url), "utf8")) as CardDatabase;
const character = (no: string) => cards.find(c => c.card_no === no && c.card_type === 1)!;
function deck(numbers: string[]) {
  const chosen = numbers.map(character);
  const colors = new Set(chosen.map(c => c.attribute));
  const names = new Set(chosen.map(c => c.name));
  for (const c of cards) {
    if (c.card_type !== 1 || !colors.has(c.attribute) || names.has(c.name)) continue;
    names.add(c.name);
    chosen.push(c, c, c);
    if (chosen.length >= 50) break;
  }
  return { name: "probe", mainDeck: chosen.slice(0, 50).map(c => c.id),
    rushDeck: Array(9).fill(cards.find(c => c.card_type === 2)!.id) };
}

// 101.1: validate both decks and use only instances actually in them.
// Start at a staged midgame: all hosts in base arrived on an earlier turn.
// This tests the full command chain from that point, not a replay from turn 1.
function midgame(numbers: string[]) {
  const state = createGameV2({ matchId: "judge", seed: "auto", openingOrder: "first",
    players: [deck(numbers), deck(["SD02-018"])], cardDefinitions: cards });
  const [own, foe] = state.players;
  state.status = "playing";
  state.turnNumber = 9;
  state.decision = null;
  state.flow = { kind: "ACTION", actor: state.activePlayer };
  for (const seat of state.players) seat.deck.push(...seat.hand.splice(0));
  function putPrinted(zone: string[], no: string, owner = own) {
    const index = owner.deck.findIndex(id => state.cards[id].cardNo === no);
    expect(index, no).toBeGreaterThanOrEqual(0);
    const [id] = owner.deck.splice(index, 1);
    zone.push(id);
    return id;
  }
  return { state, actor: state.activePlayer, own, foe, putPrinted };
}

const cases = [
  ["BP02-013", "SP01-055", 4000, 0], // one Machine card (itself) at FRONT
  ["BP02-046", "BP02-047", 4500, 2], // Professor X (3500); Scarlet Witch in retreat
  ["BP02-052", "BP02-045", 1500, 2], // one base character (Red Guardian)
  ["BP01-076", "BP02-045", 1500, 1], // one Loki in retreat
  ["BP01-056", "BP02-045", 5500, 1], // enemy R1 FRONT
  ["SD02-018", "BP02-045", 5500, 1], // identical Thor text, same command sequence
  ["BP02-067", "BP02-047", 5500, 2], // enemy has an open position
  ["BP02-078", "BP02-047", 8000, 7], // seven open positions; attachment occupies none
  ["BP02-095", "BP02-047", 2000, 1], // one card in hand
  ["BP02-098", "BP02-047", 1000, 2], // BACK penalty
] as const;

// Independent rule oracle, not a snapshot of current behavior. 201.10.e and
// 301.25.k/o: attached cards remain in their host's zone. "This card" is not
// a character requirement. 301.41: read active continuous values before pruning.
describe.each([false, true])("attached self-AUTO (synthetic third color: %s)", synthetic => {
  // The BRANCH adding Red Guardian to an existing two-color team is only a
  // sandbox stress test. The standard branch always goes through deck validation.
  const hasRed = (no: string) => no === "BP02-052" || no === "BP02-067";
  const selected = cases.filter(([no]) => !synthetic || (!hasRed(no) && no !== "BP02-095" && no !== "BP02-098" && no !== "BP02-078"));
  it.each(selected)("%s attached to %s", (no, hostNo, expected, range) => {
    const useGuard = synthetic || hasRed(no);
    const required: string[] = [no, hostNo];
    if (useGuard) required.push("BP02-005");
    const extra: string[] = hostNo === "SP01-055" ? Array(3).fill("SD03-014")
      : hostNo === "BP02-045" ? ["BP02-045"] : no === "BP02-046" ? ["SD03-018"] : ["BP02-047"];
    if (no === "BP01-076") extra.push("BP01-063");
    const { state, actor, own, foe, putPrinted } = synthetic ? fixture() : midgame([...required, ...extra]);
    let s = state;
    const guard = useGuard ? putPrinted(own.baseCards, "BP02-005") : undefined;
    const part = putPrinted(own.retreat, no);
    const go = (cmd: GameCommandV2) => {
      s = play(s, cmd);
      expect(validateStateInvariantsV2(s)).toEqual([]);
    };
    const answer = (...cardIds: string[]) =>
      go({ type: "ANSWER_DECISION", decisionId: s.decision!.id, cardIds });
    if (no === "BP02-013") {
      const cardId = putPrinted(own.baseCards, "SP01-055");
      const cost = Array.from({ length: 3 }, () => putPrinted(own.hand, "SD03-014"));
      go({ type: "MOVE_BATTLE_BASE", cardId, from: "base", destination: "vanguard" });
      answer("resolve");
      answer(...cost);
      answer(part);
    } else if (hostNo === "BP02-047") {
      const cardId = putPrinted(own.baseCards, "BP02-047");
      if (no === "BP02-046") putPrinted(own.retreat, "SD03-018");
      else putPrinted(own.hand, "BP02-047");
      go({ type: "ACTIVATE_EFFECT", sourceCardId: cardId, effectId: "mutant-link" });
      answer(part);
      go({ type: "MOVE_BATTLE_BASE", cardId, from: "base", destination: no === "BP02-046" ? "vanguard" : "rear" });
    } else {
      const cardId = putPrinted(own.hand, "BP02-045");
      const cost = putPrinted(own.hand, "BP02-045");
      if (no === "BP01-076") putPrinted(own.retreat, "BP01-063");
      putPrinted(foe.field.vanguard, "SD02-018", foe);
      go({ type: "SUMMON_CHARACTER", cardId, destination: "vanguard" });
      answer("resolve");
      answer(cost, part);
    }

    const host = s.players[actor].field.vanguard[0] ?? s.players[actor].field.rear[0];
    expect(s.attachments[host]).toEqual([part]);
    const before = effectiveValueV2(s, part, "power");
    expect(effectiveValueV2(s, part, "range")).toBe(range);
    if (!guard) {
      expect(before).toBe(expected);
      return;
    }
    go({ type: "ACTIVATE_EFFECT", sourceCardId: guard, effectId: "convert-armor" });
    answer(part, guard);
    expect(s.players[actor].void).toContain(part);
    expect([before, effectiveValueV2(s, guard, "power")]).toEqual([expected, 2500 + expected]);
  });
});

it("101.1, 301.19, 301.21, 301.25.k: full match from mulligan to covered payment → attach → convert", () => {
  const team = deck(["BP02-045", "BP02-052", "BP02-005", "SD01-013"].flatMap(no => [no, no, no]));
  let s = createGameV2({ matchId: "judge", seed: "231", openingOrder: "first",
    players: [team, team], cardDefinitions: cards });
  const hand = (no: string) => {
    const id = s.players[0].hand.find(c => s.cards[c].cardNo === no);
    expect(id, no).toBeDefined();
    return id!;
  };
  const valkyrie = hand("BP02-052"), hulk = hand("SD01-013");
  const guard = hand("BP02-005"), angela = hand("BP02-045");
  const go = (command: GameCommandV2, actor = s.activePlayer) => {
    const result = executeAuthoritativeCommandV2(s, {
      actor, command, commandId: "full-" + s.revision, expectedRevision: s.revision,
    });
    if (!result.ok) throw Error(result.message);
    s = result.state;
    expect(validateStateInvariantsV2(s)).toEqual([]);
  };
  const answer = (...cardIds: string[]) =>
    go({ type: "ANSWER_DECISION", decisionId: s.decision!.id, cardIds });
  go({ type: "SUBMIT_MULLIGAN", cardIds: [] }, 0);
  go({ type: "SUBMIT_MULLIGAN", cardIds: [] }, 1);
  go({ type: "DEPLOY_BASE", cardId: valkyrie });
  go({ type: "SUMMON_CHARACTER", cardId: hulk, destination: "base" });
  go({ type: "END_ACTION_PHASE" });
  go({ type: "PASS_PRIORITY" }, 1);
  go({ type: "PASS_PRIORITY" }, 0);
  go({ type: "END_ACTION_PHASE" });
  go({ type: "SUBMIT_BATTLE_LAYOUT", layout: { vanguard: null, flankLeft: null, flankRight: null, rear: null } });
  go({ type: "PASS_PRIORITY" }, 0);
  go({ type: "PASS_PRIORITY" }, 1);
  go({ type: "SUMMON_CHARACTER", cardId: guard });
  answer(hulk, valkyrie); // Lv3 + covered Lv1 pays exactly Lv4
  answer("zone:base");
  expect(s.players[0].retreat).toContain(valkyrie);
  go({ type: "SUMMON_CHARACTER", cardId: angela, destination: "vanguard" });
  answer("resolve");
  answer(s.players[0].hand[0], valkyrie);
  expect(s.attachments[angela]).toEqual([valkyrie]);
  const before = effectiveValueV2(s, valkyrie, "power");
  go({ type: "ACTIVATE_EFFECT", sourceCardId: guard, effectId: "convert-armor" });
  answer(valkyrie, guard);
  expect(s.players[0].void).toContain(valkyrie);
  expect([before, effectiveValueV2(s, guard, "power")]).toEqual([1500, 4000]);
});
