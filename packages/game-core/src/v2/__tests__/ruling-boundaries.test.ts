import { expect, it } from "vitest";
import { effectiveValueV2, executeAuthoritativeCommandV2, validateStateInvariantsV2, type GameCommandV2 } from "../index";
import { inspectActivationV2 } from "../effects/activation";
import { accept, answer, fixture, play, trigger } from "./expansionFixture";

const boost = "ultimate-mode-response-boost";
it.each(["field", "base", "attachment", "covered"] as const)("304.2.c Spider Suit in %s", zone => {
  const { state, actor, own, put, putPrinted } = fixture();
  const host = put(own.field.vanguard);
  const slots = { field: own.field.rear, base: own.baseCards, covered: own.baseCovered, attachment: state.attachments[host] = [] };
  const sourceCardId = putPrinted(slots[zone], "SP01-034");
  expect(inspectActivationV2(state, actor, sourceCardId, boost).ok).toBe(false);
  const web = putPrinted(own.retreat, "SP01-015");
  const other = putPrinted(own.retreat, "SP01-007");
  const command = { type: "ACTIVATE_EFFECT", sourceCardId, effectId: boost } as const;
  if (zone === "covered") {
    expect(executeAuthoritativeCommandV2(state, { actor, commandId: "covered", expectedRevision: state.revision, command }).ok).toBe(false);
    return;
  }
  const pending = play(state, command);
  expect(pending.decision?.choices).toEqual([web, other]);
  const done = answer(pending, web);
  expect(done.players[actor].void).toEqual([web]);
  expect(done.players[actor].retreat).toEqual([other]);
  expect(effectiveValueV2(done, sourceCardId, "power")).toBe(500);
  expect(effectiveValueV2(done, host, "power")).toBe(zone === "attachment" ? 6000 : 5000);
  expect(inspectActivationV2(done, actor, sourceCardId, boost).ok).toBe(false);
  expect(validateStateInvariantsV2(done)).toEqual([]);
});

it.each(["field", "base", "attachment"] as const)("304.2.c Spider-Boy prunes himself even without a return target in %s", zone => {
  const { state, actor, own, put, putPrinted } = fixture();
  const host = put(own.field.vanguard);
  const slots = { field: own.field.rear, base: own.baseCards, attachment: state.attachments[host] = [] };
  const sourceCardId = putPrinted(slots[zone], "SP01-036");
  const command = { type: "ACTIVATE_EFFECT", sourceCardId, effectId: "spider-sense-return-yellow" } as const;
  const alone = play(state, command);
  expect(alone.players[actor].void).toEqual([sourceCardId]);
  expect(alone.players[actor].hand).toEqual([]);
  expect(alone.decision).toBeNull();
  expect(validateStateInvariantsV2(alone)).toEqual([]);
  state.cards[host].attribute = 2;
  const pending = play(state, command);
  expect(pending.decision).toMatchObject({ choices: [host], min: 1, max: 1 });
  const done = answer(pending, host);
  expect(done.players[actor].void).toEqual([sourceCardId]);
  expect(done.players[actor].hand).toEqual([host]);
  expect(validateStateInvariantsV2(done)).toEqual([]);
});

// The following preserve observable HRA behavior while the questions in designer-questions.md are open.
it.each([["BP02-013","machine-recycle"], ["BP02-002","asgard-legacy"], ["BP02-066","sleight-of-hand"]])(
  "provisional FIELD source %s distinguishes face-up characters and attached cards", (no, effect) => {
    const { state, own, actor, put, putPrinted } = fixture();
    const host = put(own.field.vanguard);
    const source = putPrinted(own.baseCards, no);
    putPrinted(own.retreat, "BP02-001");
    expect(inspectActivationV2(state, actor, source, effect).ok).toBe(true);
    state.attachments[host] = own.baseCards.splice(0);
    expect(inspectActivationV2(state, actor, source, effect).ok).toBe(false);
    expect(validateStateInvariantsV2(state)).toEqual([]);
  });

it.each([1, 2])("103.1.b Wong with %i remaining before discarding", n => {
  const { state, own, actor, putPrinted } = fixture();
  const id = putPrinted(own.retreat, "BP02-060");
  own.hand.push(...own.deck.splice(n));
  const done = accept(trigger(state, { type: "CARDS_RETREATED", reason: "effect", cardIds: [id], fromFieldCardIds: [id] }));
  expect(done.players[actor].deck).toEqual(n === 1 ? [] : [id, own.deck[1]]);
  expect(done.players[actor].retreat).toContain(own.deck[0]);
  expect(done.winner).toBe(n === 1 ? 1 - actor : null);
  expect(done.status).toBe(n === 1 ? "finished" : "playing");
  expect(validateStateInvariantsV2(done)).toEqual([]);
});

it.each([[3,3,0,3],[4,3,1,0],[4,4,1,1]])("provisional Annie prunes with %i vs %i remaining", (a,b,x,y) => {
  const { state, own, actor, foe, putPrinted, put } = fixture();
  const cardId = putPrinted(own.field.rear, "SP01-015");
  const sourceCardId = put(own.void);
  own.hand.push(...own.deck.splice(a));
  foe.hand.push(...foe.deck.splice(b));
  const done = accept(trigger(state, { type: "CARD_PLACED_FIELD_BY_EFFECT", actor, sourceCardId, cardId, destination: "rear", fromZone: "void" }));
  expect(done.players[actor].deck).toHaveLength(x);
  expect(done.players[1 - actor].deck).toHaveLength(y);
  expect(done.winner).toBe(!x ? 1 - actor : !y ? actor : null);
  expect(validateStateInvariantsV2(done)).toEqual([]);
});

for (const no of ["BP02-031", "BP02-020"]) {
  it.each([[false,0,1],[true,0,2],[true,8,9]] as const)("provisional " + no + " onslaught=%s starting at %i", (double, start, end) => {
    const { state, actor, own, put, putPrinted } = fixture();
    const attackerId = put(own.field.vanguard);
    if (double) state.cards[attackerId].printedKeywords = ["onslaught"];
    state.turnNumber = 3;
    own.timeline.push(...own.rushDeck.splice(0, start));
    if (no === "BP02-031") {
      const loki = putPrinted(own.field.rear, no);
      state.attachments[loki] = [];
      put(state.attachments[loki]);
      put(state.attachments[loki]);
    } else {
      putPrinted(own.hand, no);
      putPrinted(own.field.rear, "BP02-016");
    }
    let current = state;
    function send(command: GameCommandV2) {
      const result = executeAuthoritativeCommandV2(current, {
        actor: current.decision?.actor ?? ("priority" in current.flow ? current.flow.priority : actor), command,
        expectedRevision: current.revision, commandId: "breach-" + current.revision,
      });
      if (!result.ok) throw Error(result.message);
      current = result.state;
      return result.events;
    }
    send({ type: "END_ACTION_PHASE" });
    send({ type: "SUBMIT_BATTLE_LAYOUT", layout: { vanguard: attackerId, flankLeft: null, flankRight: null, rear: own.field.rear[0] } });
    send({ type: "DECLARE_ATTACK", attackerId, target: { kind: "breach", zone: "vanguard" } });
    send({ type: "PASS_PRIORITY" });
    const hits = send({ type: "PASS_PRIORITY" }).filter(e => e.type === "BREACH_HIT");
    expect(hits.map(hit => hit.rushCount ?? 1)).toEqual([end - start]);
    expect(current.players[actor].timeline).toHaveLength(end);
    expect(current.winner).toBe(end === 9 ? actor : null);
    if (end < 9) {
      expect(current.decision?.kind).toBe("OPTIONAL_EFFECT");
      if (current.decision?.kind === "OPTIONAL_EFFECT") {
        expect(current.decision.continuation.effect.effectId).toBe(no === "BP02-031" ? "asgard-assault" : "timeline-reinforcement");
      }
      send({ type: "ANSWER_DECISION", decisionId: current.decision!.id, cardIds: ["skip"] });
    }
    expect(current.decision).toBeNull();
    expect(validateStateInvariantsV2(current)).toEqual([]);
  });
}
