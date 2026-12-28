import { describe, expect, it } from "vitest";
import {
  collectTriggeredEffectsV2, createSandboxGameV2, executeAuthoritativeCommandV2, hashStateV2,
  prepareTriggerResolutionV2, projectBattleViewV2, type GameEventV2, type GameStateV2,
} from "@hero-rush/game-core";
import { loadCardCatalog } from "../src/catalog.js";
import { choosePracticeCommand } from "../src/game/practiceOpponentV2.js";

const { cards } = await loadCardCatalog();

function fixture(series: "SD05" | "SD06", number: number) {
  const roles = new Map(cards.filter(c => c.package_short === series && c.card_type === 1).map(c => [c.card_no, c.id]));
  const deck = {
    name: series, mainDeck: [...roles.values(), ...roles.values(), ...roles.values()].slice(0, 50),
    rushDeck: Array(9).fill(cards.find(c => c.card_no === series + "-019")!.id),
  };
  const state = createSandboxGameV2({ matchId: "practice", seed: "starter", cardDefinitions: cards, players: [deck, deck] });
  const actor = state.activePlayer;
  const foe = actor === 0 ? 1 : 0;
  state.status = "playing";
  state.decision = null;
  state.turnNumber = 3;
  state.flow = { kind: "ACTION", actor };
  state.usage.baseDeployedThisTurn = true;
  state.usage.summonsThisTurn[actor] = 3;
  const own = state.players[actor], other = state.players[foe];
  for (const p of state.players) p.deck.push(...p.hand.splice(0));
  function put(zone: string[], n: number, seat = actor) {
    const pile = state.players[seat].deck;
    const pos = pile.findIndex(id => state.cards[id].cardNo === series + "-" + String(n).padStart(3, "0"));
    if (pos < 0) throw Error("Missing fixture card");
    const [id] = pile.splice(pos, 1);
    zone.push(id);
    return id;
  }
  const source = put(own.field.vanguard, number);
  const view = (game = state) => projectBattleViewV2(game, actor, hashStateV2(game));
  const choose = (game = state) => choosePracticeCommand(view(game), "advanced");
  function play(game = state) {
    const command = choose(game);
    if (!command) throw Error("Practice opponent paused");
    const result = executeAuthoritativeCommandV2(game, {
      actor, command, commandId: "play-" + game.revision, expectedRevision: game.revision,
    });
    if (!result.ok) throw Error(result.message);
    return result.state;
  }
  function optional(event: GameEventV2) {
    const queue = collectTriggeredEffectsV2(state, [event]).filter(e => e.sourceCardId === source);
    expect(queue).toHaveLength(1);
    const pending = prepareTriggerResolutionV2(state, queue).state;
    expect(pending.decision?.kind).toBe("OPTIONAL_EFFECT");
    return choose(pending);
  }
  return { actor, foe, own, other, source, state, put, view, choose, play, optional };
}

describe("advanced practice starter actions", () => {
  it.each([[7, "elegant-choice"], [13, "einherjar-blessing"], [14, "banishing-bifrost"], [15, "annihilating-bifrost"]] as const)(
    "uses SD05-%i once, retaining the stronger card and obeying payment groups", (n, effectId) => {
      const { actor, foe, own, other, source, put, view, choose, play } = fixture("SD05", n);
      const expensive = put(own.hand, 2);
      const cheap = put(own.hand, 9);
      const enemy = put(other.field.rear, 9, foe);
      put(other.hand, 2, foe);
      put(other.baseCovered, 1, foe);
      const before = view();
      expect(before.players[foe].hand).toEqual([]);
      expect(before.players[foe].baseCovered).toEqual([]);
      const unchanged = structuredClone(before);
      expect(choosePracticeCommand(before, "advanced")).toEqual({ type: "ACTIVATE_EFFECT", sourceCardId: source, effectId });
      expect(choosePracticeCommand(before, "standard")?.type).toBe("END_ACTION_PHASE");
      expect(before).toEqual(unchanged);
      const pending = play();
      const ids = [cheap, ...(n === 7 ? [] : [n === 13 ? source : enemy])];
      expect(choose(pending)).toMatchObject({ type: "ANSWER_DECISION", cardIds: expect.arrayContaining(ids) });
      const done = play(pending);
      expect(done.players[actor].hand).toEqual([expensive]);
      expect(done.players[actor].retreat).toContain(cheap);
      expect(choose(done)?.type).toBe("END_ACTION_PHASE");
    });

  it("avoids a discard-only Bifrost even when the rules allow paying the first step", () => {
    const { actor, foe, own, other, put, view, choose, state } = fixture("SD05", 14);
    put(own.hand, 6);
    put(own.hand, 9);
    expect(view().legalActions.some(a => a.type === "ACTIVATE_EFFECT" && a.effectIds.includes("banishing-bifrost"))).toBe(true);
    expect(choose()?.type).toBe("END_ACTION_PHASE");
    const enemy = put(other.field.rear, 2, foe);
    expect(choose()?.type).toBe("END_ACTION_PHASE");
    state.cards[enemy].power = 3000;
    for (const n of [1, 2, 3, 4, 5, 6]) put(other.baseCovered, n, foe);
    expect(view().players[actor].hand).toHaveLength(2);
    expect(choose()?.type).toBe("END_ACTION_PHASE");
  });

  it("saves the last hand card and does not buy an attack on the opening turn", () => {
    const { own, put, choose, state } = fixture("SD05", 7);
    put(own.hand, 9);
    expect(choose()?.type).toBe("END_ACTION_PHASE");
    put(own.hand, 2);
    state.turnNumber = 1;
    expect(choose()?.type).toBe("END_ACTION_PHASE");
  });

  it("prefers a useful prune trigger and lethal damage, never paying for an empty opposing field", () => {
    const { own, other, state, foe, actor, source, put, choose, play, view } = fixture("SD06", 8);
    put(own.retreat, 12);
    const pay = put(own.retreat, 15);
    expect(choose()?.type).toBe("END_ACTION_PHASE");
    put(other.field.vanguard, 1, foe);
    const target = put(other.field.flankRight, 13, foe);
    state.cards[target].power = 500;
    expect(choose()).toEqual({ type: "ACTIVATE_EFFECT", sourceCardId: source, effectId: "psychokinesis-spike" });
    const pending = play();
    expect(choose(pending)).toMatchObject({ type: "ANSWER_DECISION", cardIds: expect.arrayContaining([pay, target]) });
    const done = play(pending);
    expect(done.players[foe].retreat).toContain(target);
    expect(done.players[actor].retreat).not.toContain(pay);
    expect(view(done).legalActions.flatMap(a => a.type === "ACTIVATE_EFFECT" ? a.effectIds : []))
      .not.toContain("psychokinesis-spike");
  });

  it("keeps Wong on the field unless an opposing Lv3 is present", () => {
    const { foe, other, optional, put } = fixture("SD05", 9);
    const end = { type: "END_TRIGGERS_PROCESSED", actor: foe } as const;
    put(other.field.vanguard, 2, foe);
    expect(optional(end)).toMatchObject({ cardIds: ["skip"] });
    put(other.field.rear, 8, foe);
    expect(optional(end)).toMatchObject({ cardIds: ["resolve"] });
  });

  it("declines Sif's discard if no Flank can move into the opposing base", () => {
    const { actor, foe, own, other, source, optional, put } = fixture("SD05", 11);
    const entry = { type: "CHARACTER_PLACED", actor, cardId: source, destination: "vanguard", placementKind: "summon" } as const;
    put(own.hand, 1);
    put(own.hand, 9);
    expect(optional(entry)).toMatchObject({ cardIds: ["skip"] });
    put(other.field.flankLeft, 12, foe);
    expect(optional(entry)).toMatchObject({ cardIds: ["resolve"] });
    for (const n of [1, 2, 3, 4, 5, 6]) put(other.baseCovered, n, foe);
    expect(optional(entry)).toMatchObject({ cardIds: ["skip"] });
  });

  it("protects two hand cards when no visible level match or free battle zone exists", () => {
    const { foe, own, other, optional, put } = fixture("SD05", 3);
    const cardId = put(other.field.vanguard, 7, foe);
    const entry = { type: "CHARACTER_PLACED", actor: foe, cardId, destination: "vanguard", placementKind: "effect" } as const;
    for (const n of [1, 2, 9]) put(own.hand, n);
    expect(optional(entry)).toMatchObject({ cardIds: ["skip"] });
    put(own.retreat, 8);
    expect(optional(entry)).toMatchObject({ cardIds: ["resolve"] });
    put(own.field.flankLeft, 8);
    put(own.field.flankRight, 9);
    put(own.field.rear, 10);
    expect(optional(entry)).toMatchObject({ cardIds: ["skip"] });
  });
});
