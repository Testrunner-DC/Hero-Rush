import { describe, expect, it } from "vitest";
import { applyAtomicOperationsV2, effectiveValueV2 as value, projectBattleViewV2,
  validateStateInvariantsV2, type GameStateV2 } from "../index";
import { cardControllerV2 } from "../control";
import { effectiveKeywordsV2 } from "../effects/keywords";
import { fixture, play, answer, trigger, accept } from "./expansionFixture";

const activate = (s: GameStateV2, sourceCardId: string, effectId: string) =>
  play(s, { type: "ACTIVATE_EFFECT", sourceCardId, effectId });
const restore = (s: GameStateV2): GameStateV2 => JSON.parse(JSON.stringify(s));

describe("Doom and Buster name fragments", () => {
  it("032 gets Lv+2 only in base, accepts the pair in either order and draws once", () => {
    const { state, actor, own, put, putPrinted, stat } = fixture();
    const source = putPrinted(own.baseCards, "BP02-032");
    const bot = putPrinted(own.hand, "BP02-091");
    state.cards[put(own.hand)].name = "反浩克装甲";
    state.cards[put(own.hand)].name = "「毁灭者」德拉克斯";
    expect(stat(source, "level")).toBe(5);
    const choice = activate(state, source, "sovereign-attach");
    expect(choice.decision?.choices).toEqual([bot, source]);
    for (const pair of [[source, bot], [bot, source]]) {
      const result = answer(choice, ...pair);
      expect(result.attachments[source]).toEqual([bot]);
      expect(result.players[actor].hand).toEqual([...own.hand.slice(1), own.deck[0]]);
      expect(() => activate(result, source, "sovereign-attach")).toThrow();
      const moved = play(result, { type: "MOVE_BATTLE_BASE", cardId: source, from: "base", destination: "vanguard" });
      expect(value(moved, source, "level")).toBe(3);
    }
  });

  it.each([[4, 4, 3], [2, 4, 2], [4, 1, 1], [0, 3, 0], [3, 0, 0]])(
    "091 with %i candidates and %i vacancies must set exactly %i if accepted", (available, free, count) => {
      const { state, own, actor, foe, put, putPrinted } = fixture();
      const cardId = putPrinted(own.field.vanguard, "BP02-091");
      const targets = Array.from({ length: available }, (_, i) =>
        putPrinted(own.retreat, i % 2 ? "BP01-023" : "BP02-036"));
      putPrinted(own.retreat, "BP02-032");
      putPrinted(foe.retreat, "BP02-036", foe);
      for (let i = free; i < 6; i++) put(own.baseCovered);
      const pending = trigger(state, { type: "CHARACTER_PLACED", actor, cardId, destination: "vanguard", placementKind: "effect" });
      if (!count) return expect(pending.decision).toBeNull();
      const choice = accept(pending);
      expect(choice.decision).toMatchObject({ choices: targets, min: count, max: count });
      const selected = targets.slice(0, count);
      expect(() => answer(choice, ...selected.slice(1))).toThrow();
      const done = answer(choice, ...selected);
      expect(done.players[actor].baseCovered).toEqual([...own.baseCovered, ...selected]);
      expect(projectBattleViewV2(done, actor ? 0 : 1, "test").players[actor].baseCovered).toEqual([]);
      expect(validateStateInvariantsV2(done)).toEqual([]);
    });

  it("092 pays even with no recovery, then excludes itself, same-name reprints, Drax and Buster", () => {
    const { state, own, actor, put, putPrinted } = fixture();
    const source = putPrinted(own.hand, "BP02-092");
    for (const name of [state.cards[source].name, "「毁灭者」德拉克斯", "反浩克装甲"]) state.cards[put(own.retreat)].name = name;
    const run = () => activate(state, source, "clone-transfer");
    expect(run().decision).toBeNull();
    expect(run().players[actor].retreat).toContain(source);
    const bot = putPrinted(own.retreat, "BP02-091");
    const doctor = putPrinted(own.retreat, "BP02-032");
    const paid = run();
    expect(paid.players[actor].hand).toHaveLength(0);
    const pending = accept(restore(paid));
    expect(pending.decision?.choices).toEqual([bot, doctor]);
    expect(answer(pending, bot).players[actor].hand).toEqual([bot]);
    const external = applyAtomicOperationsV2(state, [{ kind: "DISCARD", cardIds: [source], sourceCardId: bot }]);
    expect(trigger(external.state, external.events.find(e => e.type === "CARDS_DISCARDED")!).decision).toBeNull();
  });
});

describe("controller and owner after crossing the board", () => {
  it.each([false, true])("034 follows its host, including an enemy host (%s)", enemy => {
    const { state, actor, own, foe, put, putPrinted } = fixture();
    const source = putPrinted(own.hand, "BP02-034");
    const ours = put(own.field.vanguard);
    const theirs = put(foe.field.vanguard, "neutral", foe);
    const host = enemy ? theirs : ours;
    const high = put(foe.baseCards, "neutral", foe);
    state.cards[high].level = 5;
    const choice = activate(state, source, "ghost-attach");
    expect(choice.decision?.choices).toEqual([ours, theirs]);
    expect(() => answer(choice, high)).toThrow();
    const next = answer(choice, host);
    expect(cardControllerV2(next, source)).toBe(enemy ? 1 - actor : actor);
    expect(value(next, host, "power")).toBe(5000);
    expect(value(next, enemy ? ours : theirs, "power")).toBe(7000);
    const done = applyAtomicOperationsV2(next, [{ kind: "RETREAT", cardIds: [host] }]).state;
    expect(done.players[actor].retreat).toContain(source);
    expect(value(done, enemy ? ours : theirs, "power")).toBe(5000);
    expect(validateStateInvariantsV2(done)).toEqual([]);
  });

  it("041 uses the receiving side's level total but its opponent chooses among tied maxima", () => {
    const { state, actor, own, foe, put, putPrinted } = fixture();
    const source = putPrinted(own.hand, "BP02-041");
    const left = put(foe.field.flankLeft, "neutral", foe);
    const right = put(foe.baseCards, "neutral", foe);
    const ours = put(own.field.rear);
    const attached = put(state.attachments[ours] = []);
    state.cards[attached].level = 6;
    const infiltrated = activate(state, source, "void-infiltration");
    expect(infiltrated.players[1 - actor].baseCards).toContain(source);
    expect(cardControllerV2(infiltrated, source)).toBe(1 - actor);
    expect(trigger(infiltrated, { type: "TURN_STARTED", actor: actor ? 0 : 1 }).decision).toBeNull();
    const pending = trigger(infiltrated, { type: "TURN_STARTED", actor });
    expect(pending.decision).toMatchObject({ actor, choices: [left, right] });
    expect(projectBattleViewV2(pending, actor ? 0 : 1, "test").pendingDecision).toBeNull();
    expect(() => answer(pending, source)).toThrow();
    const result = answer(restore(pending), right);
    expect(result.players[1 - actor].void).toEqual([right]);
    state.cards[ours].level = 9;
    expect(trigger(activate(state, source, "void-infiltration"), { type: "TURN_STARTED", actor }).decision).toBeNull();
  });

  it.each(["cover", "capacity", "unique"])("041 checks enemy base before activation (%s)", block => {
    const { state, own, foe, put, putPrinted } = fixture();
    const source = putPrinted(own.hand, "BP02-041");
    if (block === "cover") put(foe.baseCovered, "neutral", foe);
    if (block === "capacity") for (let i = 0; i < 6; i++) put(foe.baseCards, "neutral", foe);
    if (block === "unique") putPrinted(foe.field.rear, "BP02-041", foe);
    expect(() => activate(state, source, "void-infiltration")).toThrow();
  });

  it("094 recruits only Lv3 on a call, fills the sixth slot and covers itself before the new entry trigger", () => {
    const { state, actor, own, foe, put, putPrinted } = fixture();
    const cardId = putPrinted(own.hand, "BP02-094");
    for (let i = 0; i < 4; i++) put(own.baseCovered);
    const guest = putPrinted(foe.retreat, "SD03-002", foe);
    const invalid = put(foe.retreat, "neutral", foe);
    const target = put(foe.field.flankLeft, "neutral", foe);
    const pending = play(state, { type: "SUMMON_CHARACTER", cardId, destination: "base" });
    expect(pending.decision?.choices).toEqual([guest]);
    expect(() => answer(pending, invalid)).toThrow();
    const placed = answer(restore(pending), guest);
    expect(placed.players[actor].baseCards).toEqual([guest]);
    expect(placed.players[actor].baseCovered).toContain(cardId);
    expect(placed.players[1 - actor].retreat).toEqual([invalid]);
    expect(placed.usage.enteredThisTurn).toContain(guest);
    expect(placed.decision).toMatchObject({ actor, choices: [target] });
    const next = answer(placed, target);
    expect(next.players[1 - actor].baseCards).toEqual([target]);
    for (const kind of ["RETURN_TO_HAND", "RETREAT", "BANISH"] as const) {
      const done = applyAtomicOperationsV2(next, [{ kind, cardIds: [guest] }]).state;
      const zone = kind === "RETURN_TO_HAND" ? "hand" : kind === "RETREAT" ? "retreat" : "void";
      expect(done.players[1 - actor][zone]).toContain(guest);
      expect(done.players[actor][zone]).not.toContain(guest);
      expect(validateStateInvariantsV2(done)).toEqual([]);
    }
  });

  it.each(["full", "unique", "effect"])("094 stays face up if recruitment cannot happen (%s)", mode => {
    const { state, actor, own, foe, put, putPrinted } = fixture();
    const cardId = putPrinted(own.hand, "BP02-094");
    const id = putPrinted(foe.retreat, "BP02-032", foe);
    if (mode === "full") for (let n = 0; n < 5; n++) put(own.baseCovered);
    if (mode === "unique") putPrinted(own.field.rear, "BP02-032");
    const next = mode === "effect"
      ? trigger(applyAtomicOperationsV2(state, [{ kind: "MOVE_TO_BASE", cardId, face: "up" }]).state,
        { type: "CHARACTER_PLACED", actor, cardId, destination: "base", placementKind: "effect" })
      : play(state, { type: "SUMMON_CHARACTER", cardId, destination: "base" });
    expect(next.decision).toBeNull();
    expect(next.players[actor].baseCards).toContain(cardId);
    expect(next.players[1 - actor].retreat).toContain(id);
  });
});

it("075 allows field placement with five in Void but grants the second attack only at seven", () => {
  const { state, own, actor, put, putPrinted } = fixture();
  const source = putPrinted(own.hand, "BP02-075");
  const run = () => activate(state, source, "conqueror-arrival");
  for (let i = 0; i < 4; i++) put(own.void);
  expect(() => run()).toThrow();
  for (let n = 5; n <= 7; n++) {
    put(own.void);
    const pending = run();
    expect(pending.decision?.choices).toContain("zone:base");
    const placed = answer(pending, "zone:rear");
    expect(placed.players[actor].field.rear).toContain(source);
    expect(effectiveKeywordsV2(placed, source).includes("combo")).toBe(n === 7);
  }
  putPrinted(own.baseCards, "BP02-075");
  expect(() => run()).toThrow();
});
