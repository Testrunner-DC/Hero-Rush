import { describe, expect, it } from "vitest";
import { effectiveValueV2, executeAuthoritativeCommandV2, type GameStateV2 } from "../index";
import { inspectActivationV2 } from "../effects/activation";
import { opponentOf } from "../effects/selectors";
import { fixture, play, answer, trigger, accept } from "./expansionFixture";

const activate = (state: GameStateV2, sourceCardId: string, effectId: string) =>
  play(state, { type: "ACTIVATE_EFFECT", sourceCardId, effectId });

function decide(state: GameStateV2, ...cardIds: string[]) {
  const d = state.decision!;
  const result = executeAuthoritativeCommandV2(state, { actor: d.actor, expectedRevision: state.revision,
    commandId: "test-" + state.revision, command: { type: "ANSWER_DECISION", decisionId: d.id, cardIds } });
  if (!result.ok) throw Error(result.message);
  return result.state;
}

describe("BP02 Asgard and the battle line", () => {
  it("051 selects only remaining Asgard cards, then covers the source", () => {
    const { state, actor, own, put, putPrinted } = fixture();
    const id = putPrinted(own.baseCards, "BP02-051");
    const paid = putPrinted(own.hand, "BP02-052");
    const asgard = putPrinted(own.hand, "BP02-063");
    put(own.hand);
    const choice = accept(answer(activate(state, id, "bifrost-crossing"), paid));
    expect(choice.decision?.choices).toEqual([asgard]);
    const after = answer(choice, asgard).players[actor];
    expect(after.retreat).toEqual([paid]);
    expect(after.baseCards).toEqual([asgard]);
    expect(after.baseCovered).toEqual([id]);
  });

  it.each(["BP02-051", "BP02-052"])("052 cannot use the hidden level of %s to start", no => {
    const { state, own, actor, putPrinted } = fixture();
    const sourceCardId = putPrinted(own.baseCards, "BP02-052");
    const set = putPrinted(own.baseCovered, no);
    const command = { type: "ACTIVATE_EFFECT", sourceCardId, effectId: "awaken-einherjar" } as const;
    expect(inspectActivationV2(state, actor, sourceCardId, command.effectId).ok).toBe(false);
    expect(executeAuthoritativeCommandV2(state, { actor, command, expectedRevision: state.revision, commandId: "hidden" }).ok).toBe(false);
    expect(own.baseCovered).toEqual([set]);
  });

  it("052 needs an existing Lv1 at capacity, then may choose a newly uncovered Lv1", () => {
    const { state, own, actor, put, putPrinted } = fixture();
    const id = putPrinted(own.baseCards, "BP02-052");
    const paid = putPrinted(own.baseCovered, "BP02-051");
    putPrinted(own.retreat, "BP02-051");
    for (let i = 0; i < 4; i++) put(own.baseCovered);
    const result = answer(answer(activate(state, id, "awaken-einherjar"), paid), paid);
    expect(result.players[actor].baseCards).toEqual([id, paid]);
    expect(inspectActivationV2(result, actor, id, "awaken-einherjar").ok).toBe(false);
  });

  it("053 pays from retreat and attaches to a base character", () => {
    const { state, own, actor, put, putPrinted } = fixture();
    const id = putPrinted(own.hand, "BP02-053");
    const host = put(own.baseCards);
    const paid = put(own.retreat);
    const done = answer(activate(state, id, "mind-takeover"), host, paid);
    expect(done.players[actor].void).toEqual([paid]);
    expect(done.attachments[host]).toEqual([id]);
    expect(done.players[actor].hand).toEqual([]);
  });

  it("054 checks the origin of a prune and cannot spend an unrelated hand card", () => {
    const { state, own, actor, put, putPrinted } = fixture();
    const id = putPrinted(own.void, "BP02-054");
    const paid = putPrinted(own.hand, "BP02-053");
    const other = put(own.hand);
    const event = { type: "CARDS_BANISHED" as const, cardIds: [id] };
    expect(trigger(state, event).decision).toBeNull();
    const choice = accept(trigger(state, { ...event, fromRetreatCardIds: [id] }));
    expect(choice.decision?.choices).not.toContain(other);
    const after = answer(choice, "zone:rear", paid).players[actor];
    expect(after.field.rear).toEqual([id]);
    expect(after.void).toEqual([paid]);
  });

  it("056 cannot free the attacked slot before placing X-23", () => {
    const { state, own, foe, actor, put, putPrinted } = fixture();
    const id = putPrinted(own.hand, "BP02-056");
    const cardId = putPrinted(own.field.vanguard, "BP02-053");
    const attackerId = put(foe.field.vanguard, "neutral", foe);
    const pick = accept(trigger(state, { type: "ATTACK_DECLARED", actor: opponentOf(actor), attackerId,
      target: { kind: "character", cardId } }));
    expect(pick.decision?.choices).not.toContain("zone:vanguard");
    const done = answer(pick, "zone:rear").players[actor];
    expect(done.hand).toEqual([cardId]);
    expect(done.field.rear).toEqual([id]);
  });

  it.each([0, 2, 3])("059 partial resolution prunes %i but needs three for R=1", count => {
    const { state, own, foe, actor, put, putPrinted } = fixture();
    putPrinted(own.field.vanguard, "BP02-059");
    const attackerId = put(foe.field.vanguard, "neutral", foe);
    for (let i = 0; i < count; i++) put(own.retreat);
    const attack = { type: "ATTACK_DECLARED" as const, actor: opponentOf(actor), attackerId,
      target: { kind: "breach" as const, zone: "rear" as const } };
    const pending = trigger(state, attack);
    const done = count ? answer(pending, ...own.retreat) : pending;
    expect(done.players[actor].void).toHaveLength(count);
    expect(effectiveValueV2(done, attackerId, "range")).toBe(count === 3 ? 1 : 3);
    done.players[actor].retreat.push(...done.players[actor].deck.splice(-3));
    expect(trigger(done, attack).decision).toBeNull();
  });

  it.each([5, 6])("061 only offers a second choice after moving six, paid %i", count => {
    const { state, own, foe, actor, put, putPrinted } = fixture();
    const cardId = putPrinted(own.baseCards, "BP02-061");
    const target = put(foe.baseCards, "neutral", foe);
    for (let i = 0; i < count; i++) put(own.void);
    const step = answer(accept(trigger(state, { type: "CHARACTER_SUMMONED", actor, cardId, destination: "base",
      paymentCardIds: [], summonKind: "action" })), ...own.void);
    expect(step.players[actor].deck.slice(-count)).toEqual(own.void);
    if (count < 6) expect(step.decision).toBeNull();
    else expect(answer(accept(step), target).players[opponentOf(actor)].retreat).toContain(target);
  });

  it("063 uses level and control before retreat and ignores friendly effects", () => {
    const { state, own, actor, putPrinted } = fixture();
    const id = putPrinted(own.baseCards, "BP02-063");
    const fallen = putPrinted(own.retreat, "BP02-051");
    const event = { type: "CARDS_RETREATED" as const, cardIds: [fallen], fromFieldCardIds: [fallen],
      reason: "effect" as const, fromFieldLevels: { [fallen]: 6 } };
    expect(trigger(state, { ...event, effectController: actor }).decision).toBeNull();
    const choice = trigger(state, { ...event, effectController: opponentOf(actor) });
    const done = answer(accept(choice), "zone:base").players[actor];
    expect(done.void).toEqual([id]);
    expect(done.baseCards).toEqual([fallen]);
  });

  it("064 counts attached Fantastic Four cards on BATTLE, excluding BASE", () => {
    const { state, own, foe, actor, put, putPrinted } = fixture();
    const cardId = putPrinted(own.baseCards, "BP02-064");
    const mr = put(own.field.vanguard, "神奇先生");
    const other = put(own.baseCards, "隐形女");
    const enemy = put(foe.baseCards, "enemy", foe);
    const event = { type: "CHARACTER_PLACED" as const, cardId, actor, destination: "base" as const, placementKind: "effect" as const };
    expect(trigger(state, event).decision).toBeNull();
    own.baseCards.pop();
    state.attachments[mr] = [other];
    const after = answer(accept(trigger(state, event)), enemy);
    expect(after.players[actor].deck.at(-1)).toBe(cardId);
    expect(after.players[opponentOf(actor)].void).toContain(enemy);
  });

  it("069 never prunes a set card or the source to pay for itself", () => {
    const { state, own, actor, put, putPrinted } = fixture();
    const id = putPrinted(own.baseCards, "BP02-069");
    put(own.baseCovered);
    expect(inspectActivationV2(state, actor, id, "pack-hunt").ok).toBe(false);
    const cost = put(own.baseCards);
    const done = answer(activate(state, id, "pack-hunt"), cost);
    expect(done.players[actor].void).toEqual([cost, id]);
  });
});

describe("BP02 legion and Doombots", () => {
  it("071 checks for Buster after the attachment leaves hand", () => {
    const { state, own, actor, put, putPrinted } = fixture();
    const id = putPrinted(own.field.vanguard, "BP02-071");
    const bot = put(own.hand, "反浩克装甲");
    const sacrifice = put(own.hand);
    const done = answer(answer(activate(state, id, "genius-burden"), bot), sacrifice);
    expect(done.attachments[id]).toEqual([bot]);
    expect(done.players[actor].retreat).toEqual([sacrifice]);
  });

  it.each([4, 5])("072 compares total battle levels with enemy Lv%i, excluding bases", level => {
    const { state, actor, own, foe, put, putPrinted } = fixture();
    const id = putPrinted(own.baseCards, "BP02-072");
    const mutant = putPrinted(own.hand, "BP02-053");
    put(own.field.rear);
    state.cards[put(foe.field.vanguard, "neutral", foe)].level = level;
    const step = answer(activate(state, id, "hidden-strategist"), mutant);
    if (level === 4) expect(step.decision).toBeNull();
    else expect(answer(accept(step), "zone:vanguard").players[actor].field.vanguard).toEqual([mutant]);
  });

  it("073 only triggers for a battle zone loss and includes the discarded copy", () => {
    const { state, own, actor, putPrinted } = fixture();
    const source = putPrinted(own.hand, "BP02-073");
    const lost = putPrinted(own.retreat, "BP02-087");
    const event = { type: "CARDS_RETREATED" as const, reason: "battle" as const, cardIds: [lost], fromFieldCardIds: [lost] };
    expect(trigger(state, event).decision).toBeNull();
    const step = accept(trigger(state, { ...event, fromFieldZones: { [lost]: "vanguard" } }));
    expect(step.decision?.choices).toEqual(expect.arrayContaining([lost, source]));
    expect(answer(step, source, "zone:rear").players[actor].field.rear).toEqual([source]);
  });

  it("074 places from hand then returns only the newly pruned ally", () => {
    const { state, own, actor, put, putPrinted } = fixture();
    const id = putPrinted(own.hand, "BP02-074");
    const ally = put(own.field.vanguard);
    const pruned = put(own.void);
    state.cards[ally].features = state.cards[pruned].features = ["秘密内阁"];
    const hand = trigger(state, { type: "CHARACTER_PLACED", actor, cardId: ally, destination: "vanguard", placementKind: "summon" });
    const placed = answer(accept(hand), "zone:base");
    expect(placed.players[actor].hand).toHaveLength(1);
    expect(placed.players[actor].baseCards).toEqual([id]);
    const done = answer(accept(trigger(placed, { type: "CARDS_BANISHED", cardIds: [pruned] })), "zone:rear");
    expect(done.players[actor].field.rear).toEqual([pruned]);
  });

  it("076 swaps with a differently named attachment and leaves the host in place", () => {
    const { state, actor, own, put, putPrinted } = fixture();
    const id = putPrinted(own.hand, "BP02-076");
    const host = put(own.baseCards);
    const bot = putPrinted(state.attachments[host] = [], "BP02-083");
    const after = answer(activate(state, id, "rend-the-mind"), bot);
    expect(after.attachments[host]).toEqual([id]);
    expect(after.players[actor].hand).toEqual([bot]);
    expect(after.players[actor].baseCards).toEqual([host]);
  });

  it("076 entering as a character mills once before retreating an eligible enemy in battle", () => {
    const { state, actor, own, foe, put, putPrinted } = fixture();
    const source = putPrinted(own.hand, "BP02-076");
    const swapped = put(own.field.vanguard, "毁灭机器人");
    const enemy = put(foe.field.rear, "target", foe);
    const base = put(foe.baseCards, "excluded", foe);
    state.cards[enemy].level = state.cards[base].level = 3;
    const step = accept(answer(activate(state, source, "rend-the-mind"), swapped));
    expect(step.decision?.choices).toEqual([enemy]);
    const after = answer(step, enemy);
    expect(after.players[actor].hand).toEqual([swapped]);
    expect(after.players[actor].retreat).toEqual([own.deck[0]]);
    expect(after.players[opponentOf(actor)].retreat).toEqual([enemy]);
  });

  it("077 checks each vacancy afresh and caps the sequence at three", () => {
    const { state, actor, own, put, putPrinted } = fixture();
    const cardId = putPrinted(own.baseCards, "BP02-077");
    const bots = [1, 2, 3, 4].map(i => put(own.retreat, "毁灭机器人" + i));
    state.activePlayer = opponentOf(actor);
    state.flow = { kind: "ACTION", actor: state.activePlayer };
    let next = trigger(state, { type: "CHARACTER_PLACED", actor, cardId, destination: "base", placementKind: "effect" });
    for (const [index, zone] of ["vanguard", "flankLeft", "rear"].entries()) {
      expect(next.decision?.kind).toBe("OPTIONAL_EFFECT");
      const choice = decide(next, "resolve");
      if (index) expect(choice.decision?.choices).not.toContain("zone:vanguard");
      next = decide(choice, bots[index], "zone:" + zone);
    }
    expect(next.players[actor].retreat).toEqual([bots[3]]);
    expect(next.decision).toBeNull();
  });

  it("077 recycles the source and previous void bots after pruning, never on zero", () => {
    const { state, actor, own, put, putPrinted } = fixture();
    const old = put(own.void, "毁灭机器人");
    const doom = put(own.field.rear, "毁灭博士");
    const source = putPrinted(own.baseCards, "BP02-077");
    const event = { type: "END_TRIGGERS_PROCESSED" as const, actor };
    expect(trigger(state, event).players[actor].void).toEqual([old]);
    own.baseCards.pop();
    own.field.vanguard.push(source);
    const after = trigger(state, event).players[actor];
    expect(after.deck.slice(-2)).toEqual([old, source]);
    expect(after.field.rear).toEqual([doom]);
  });

  it("078 requires both players to have a weakness at own end", () => {
    const { state, actor, own, putPrinted } = fixture();
    putPrinted(own.baseCards, "BP02-078");
    expect(trigger(state, { type: "END_TRIGGERS_PROCESSED", actor: opponentOf(actor) }).players[actor].baseCovered).toEqual([]);
    expect(trigger(state, { type: "END_TRIGGERS_PROCESSED", actor }).players[actor].baseCovered).toEqual([own.deck[0]]);
  });
});
