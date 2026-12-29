import { expect, it } from "vitest";
import {
  applyAtomicOperationsV2, collectTriggeredEffectsV2, effectiveValueV2, prepareTriggerResolutionV2,
  executeAuthoritativeCommandV2, type GameStateV2, type AtomicOperationV2,
} from "../index";
import { expireTurnEffectsV2 } from "../effects/atomicOps";
import { accept, answer, fixture, play, trigger } from "./expansionFixture";

const activate = (s: GameStateV2, sourceCardId: string, effectId: string) =>
  play(s, { type: "ACTIVATE_EFFECT", sourceCardId, effectId });
const move = (s: GameStateV2, cardId: string) =>
  play(s, { type: "MOVE_BATTLE_BASE", cardId, from: "base", destination: "vanguard" });
const power = (s: GameStateV2, id: string) => effectiveValueV2(s, id, "power");
const guardian = ["银河护卫队"];

function resolve(s: GameStateV2, op: AtomicOperationV2) {
  const { state, events } = applyAtomicOperationsV2(s, [op]);
  return prepareTriggerResolutionV2(state, collectTriggeredEffectsV2(state, events)).state;
}

function reject(s: GameStateV2, ...ids: string[]) {
  expect(s.decision?.kind).toBe("EFFECT_TARGETS");
  expect(() => play(s, { type: "ANSWER_DECISION", decisionId: s.decision!.id, cardIds: ids })).toThrow();
}

function attack(s: GameStateV2, attackerId: string, cardId: string) {
  const adjust = play({ ...s, turnNumber: 3 }, { type: "END_ACTION_PHASE" });
  const ready = play(adjust, { type: "SUBMIT_BATTLE_LAYOUT", layout: {
    vanguard: attackerId, flankLeft: null, flankRight: null, rear: null,
  } });
  return play(ready, { type: "DECLARE_ATTACK", attackerId, target: { kind: "character", cardId } });
}

it("EB01-008:chaos-origin counts own void only and cannot repeat on an effect move", () => {
  const { state, own, foe, put, putPrinted } = fixture();
  const id = putPrinted(own.baseCards, "EB01-008");
  put(own.void); put(own.void); put(own.retreat); put(foe.void, "other", foe);
  const before = power(state, id);
  const first = move(state, id);
  expect(power(first, id)).toBe(before + 2000);
  const again = resolve(first, { kind: "MOVE_BATTLE_BASE", cardId: id, destination: "base", sourceCardId: id });
  expect(again.players[state.activePlayer].baseCards).toEqual([id]);
  expect(power(again, id)).toBe(before + 2000);
  expect(power(expireTurnEffectsV2(again).state, id)).toBe(before);
});

it("EB01-014:web-reinforce EB01-014:web-reinforce-place EB01-014:web-reinforce-retreat pays exactly five webs before entry and cannot retire a cover", () => {
  const { state, actor, own, foe, put, putPrinted } = fixture();
  const id = putPrinted(own.hand, "EB01-014");
  const other = put(own.retreat);
  state.cards[other].features = ["人类"];
  const toll = Array.from({ length: 4 }, () => put(own.retreat));
  expect(() => activate(state, id, "web-reinforce")).toThrow();
  toll.push(put(own.retreat));
  const cover = put(foe.baseCovered, "cover", foe);
  const enemy = put(foe.baseCards, "enemy", foe);
  const pending = activate(structuredClone(state), id, "web-reinforce");
  const duplicate = putPrinted(own.baseCards, "EB01-014");
  expect(() => activate(state, id, "web-reinforce")).toThrow();
  expect(state.players[actor].baseCards).toEqual([duplicate]);
  expect(state.players[actor].void).toEqual([]);
  reject(pending, ...toll.slice(1), other);
  const paid = answer(pending, ...toll);
  expect(paid.players[actor].void).toEqual(toll);
  expect(paid.players[actor].retreat).toEqual([other]);
  expect(paid.players[actor].hand).toEqual([id]);
  reject(paid, "zone:base");
  const arrived = answer(paid, "zone:flankRight");
  expect(arrived.players[actor].field.flankRight).toEqual([id]);
  expect(arrived.players[actor].hand).toEqual([]);
  reject(arrived, cover);
  const end = answer(arrived, enemy);
  expect(end.players[1 - actor].retreat).toEqual([enemy]);
  expect(end.players[1 - actor].baseCovered).toEqual([cover]);
});

it("EB01-014:web-resonance recovers either web while remaining attached", () => {
  const { state, own, actor, put, putPrinted } = fixture();
  const cardId = putPrinted(own.hand, "EB01-014");
  const hostCardId = put(own.field.rear);
  const first = put(own.retreat), second = put(own.void), other = put(own.void);
  state.cards[other].features = ["人类"];
  const pending = resolve(state, { kind: "ATTACH", cardId, hostCardId });
  reject(pending, other);
  for (const web of [first, second]) {
    const end = answer(pending, web);
    expect(end.players[actor].hand).toEqual([web]);
    expect(end.attachments[hostCardId]).toEqual([cardId]);
    expect([...end.players[actor].retreat, ...end.players[actor].void]).not.toContain(web);
  }
});

it("LP01-056:lasting-arrow SD04-002:cluster-arrow both prints discard two, ignore base targets and expire even if the archer leaves", () => {
  for (const no of ["LP01-056", "SD04-002"]) {
    const { state, actor, own, foe, put, putPrinted } = fixture();
    const cardId = putPrinted(own.baseCards, no);
    const enemy = put(foe.field.vanguard, "enemy", foe);
    const base = put(foe.baseCards, "base", foe);
    const top = own.deck.slice(0, 3);
    for (const [i, id] of top.entries()) Object.assign(state.cards[id], { level: [3, 1, 6][i], cardNo: "neutral" });
    const pending = trigger(state, { type: "CHARACTER_PLACED", actor, cardId, placementKind: "effect", destination: "base" });
    reject(pending, base);
    const hit = answer(pending, enemy);
    expect(hit.players[actor].retreat).toEqual(top.slice(0, 2));
    expect(hit.players[actor].deck[0]).toBe(top[2]);
    expect(power(hit, enemy)).toBe(1000);
    const gone = resolve(hit, { kind: "RETREAT", cardIds: [cardId] });
    expect(power(gone, enemy)).toBe(1000);
    expect(power(expireTurnEffectsV2(gone).state, enemy)).toBe(5000);
  }
});

it("PB01-002:warm-bunny-finish checks the same target's prior attack history before battle", () => {
  const { state, actor, own, foe, put, putPrinted } = fixture();
  const id = putPrinted(own.field.vanguard, "PB01-002");
  const enemy = put(foe.field.vanguard, "enemy", foe);
  state.usage.attackedTargetCardIdsThisTurn = [put(foe.field.rear, "other", foe)];
  expect(attack(state, id, enemy).players[1 - actor].field.vanguard).toEqual([enemy]);
  state.usage.attackedTargetCardIdsThisTurn = [enemy];
  const next = attack(state, id, enemy);
  expect(next.players[1 - actor].retreat).toEqual([enemy]);
  expect(next.players[1 - actor].field.vanguard).toEqual([]);
});

it("PB01-003:galactic-dancer-bottom-deck ignores summons and puts only the newly placed enemy at the bottom", () => {
  const { state, actor, own, foe, put, putPrinted } = fixture();
  const id = putPrinted(own.baseCards, "PB01-003");
  const cardId = put(foe.field.vanguard, "enemy", foe);
  const entry = { type: "CHARACTER_PLACED", actor: actor === 0 ? 1 : 0, cardId, destination: "vanguard" } as const;
  expect(trigger(state, { ...entry, placementKind: "summon" }).decision).toBeNull();
  const end = accept(trigger(state, { ...entry, placementKind: "effect" }));
  expect(end.players[actor].void).toEqual([id]);
  expect(end.players[1 - actor].deck).toEqual([...foe.deck, cardId]);
  expect(end.players[1 - actor].field.vanguard).toEqual([]);
});

it("PB01-005:dangerous-sisters-gamora-deploy counts Guardians in battle, excluding attached crew and base", () => {
  const { state, own, actor, put, putPrinted } = fixture();
  const id = putPrinted(own.hand, "PB01-005");
  const ally = put(own.field.rear);
  for (const target of [ally, put(own.baseCards), put(state.attachments[ally] = [])]) state.cards[target].features = guardian;
  const start = () => activate(state, id, "dangerous-sisters-gamora-deploy");
  expect(start).toThrow();
  state.cards[put(own.field.flankLeft)].features = guardian;
  const pending = start();
  reject(pending, "zone:rear");
  const next = answer(pending, "zone:base");
  expect(next.players[actor].hand).toEqual([]);
  expect(next.players[actor].baseCards).toEqual([...own.baseCards, id]);
});

it("PB01-007:preemptive-strike only applies above the attacker power, for one turn", () => {
  const { state, own, foe, put, putPrinted } = fixture();
  const id = putPrinted(own.field.vanguard, "PB01-007");
  const enemy = put(foe.field.vanguard, "enemy", foe);
  const equal = power(state, id);
  state.cards[enemy].power = equal;
  expect(power(attack(state, id, enemy), enemy)).toBe(equal);
  state.cards[enemy].power = equal + 500;
  expect(attack(state, id, enemy).players[1 - state.activePlayer].retreat).toEqual([enemy]);
  state.cards[enemy].power = 5000;
  const hit = attack(state, id, enemy);
  expect(power(hit, enemy)).toBe(3000);
  expect(power(expireTurnEffectsV2(hit).state, enemy)).toBe(5000);
});

it("PB01-009:divine-descent-hulk requires six base cards and may enter the vacated base", () => {
  const { state, own, actor, put, putPrinted } = fixture();
  const id = putPrinted(own.hand, "PB01-009");
  const cards = Array.from({ length: 5 }, () => put(own.baseCovered));
  const start = () => activate(state, id, "divine-descent-hulk");
  expect(start).toThrow();
  cards.push(put(own.baseCards));
  const pending = start();
  reject(pending, ...cards.slice(1), cards[1], "zone:base");
  const end = answer(pending, ...cards, "zone:base").players[actor];
  expect(end.retreat.slice().sort()).toEqual(cards.slice().sort());
  expect(end.baseCards).toEqual([id]);
  expect(end.baseCovered).toEqual([]);
  expect(end.hand).toEqual([]);
});

it("PB01-011:astral-visitor filters level three and trades a level four for the visitor in void", () => {
  const { state, own, actor, put, putPrinted } = fixture();
  const id = putPrinted(own.void, "PB01-011");
  const low = put(own.retreat), paid = put(own.retreat);
  state.cards[low].level = 3;
  const pending = activate(state, id, "astral-visitor");
  reject(pending, low, "zone:vanguard");
  const end = answer(pending, paid, "zone:vanguard").players[actor];
  expect(end.retreat).toEqual([low]);
  expect(end.void).toEqual([paid]);
  expect(end.field.vanguard).toEqual([id]);
});

it("PB02-003:ace-rescue excludes friendly losses, then places the ship and attaches the fallen Guardian", () => {
  const { state, own, foe, actor, put, putPrinted } = fixture();
  const id = putPrinted(own.hand, "PB02-003");
  const lost = put(own.field.vanguard), friend = put(own.baseCards), enemy = put(foe.field.rear, "foe", foe);
  state.cards[lost].features = guardian;
  const loss = (sourceCardId: string) => resolve(state, { kind: "RETREAT", cardIds: [lost], sourceCardId });
  expect(loss(friend).decision).toBeNull();
  const pending = accept(loss(enemy));
  const end = answer(pending, "zone:vanguard");
  expect(end.players[actor].hand).toEqual([]);
  expect(end.players[actor].retreat).toEqual([]);
  expect(end.players[actor].field.vanguard).toEqual([id]);
  expect(end.attachments[id]).toEqual([lost]);
  expect(power(end, id)).toBe(state.cards[id].power + 4000);
  expect(effectiveValueV2(end, id, "range")).toBe(state.cards[id].range + 4);

  // P49.2-A: an opponent's reduction to zero also qualifies, but a base loss does not.
  state.cards[friend].features = guardian;
  const reduce = (targetCardId: string) => resolve(state, { kind: "ADD_MODIFIER", modifier: {
    sourceCardId: enemy, targetCardId, id: "lethal", type: "power", mode: "delta", value: -5000, duration: "turn",
  } });
  expect(reduce(friend).decision).toBeNull();
  const saved = answer(accept(reduce(lost)), "zone:base");
  expect(saved.players[actor].baseCards).toEqual([friend, id]);
  expect(saved.attachments[id]).toEqual([lost]);
  expect(power(saved, id)).toBe(state.cards[id].power);
});

it("PB02-006:galaxy-scout requires both level two and Guardians, and spends a use even on failure", () => {
  for (const [level, group, take] of [[2, guardian, true], [1, guardian, false], [2, ["人类"], false]] as const) {
    const { state, own, actor, putPrinted } = fixture();
    const id = putPrinted(own.baseCards, "PB02-006");
    const top = own.deck[0];
    Object.assign(state.cards[top], { cardNo: "neutral", level, features: [...group] });
    const end = activate(state, id, "galaxy-scout");
    expect(end.players[actor].hand).toEqual(take ? [top] : []);
    expect(end.players[actor].retreat).toEqual(take ? [] : [top]);
    expect(end.players[actor].deck[0]).toBe(own.deck[1]);
    expect(() => activate(end, id, "galaxy-scout")).toThrow();
  }
});

it("PB02-011:stone-power PB02-011:stone-prune requires six timeline cards, then prunes three allies and one enemy in battle", () => {
  const { state, actor, own, foe, put, putPrinted } = fixture();
  putPrinted(own.baseCards, "PB02-011");
  const toll = Array.from({ length: 3 }, () => put(own.retreat));
  const cardId = put(foe.baseCards, "entrant", foe), target = put(foe.field.rear, "target", foe);
  const entered = (s: GameStateV2) => trigger(s, { type: "CHARACTER_PLACED", actor: actor === 0 ? 1 : 0,
    cardId, placementKind: "effect", destination: "base" });
  own.timeline.push(...own.rushDeck.splice(0, 5));
  expect(entered(state).decision).toBeNull();
  own.timeline.push(own.rushDeck.shift()!);
  const pending = accept(entered(state));
  const spoof = executeAuthoritativeCommandV2(pending, {
    actor: actor === 0 ? 1 : 0, commandId: "spoof", expectedRevision: pending.revision,
    command: { type: "ANSWER_DECISION", decisionId: pending.decision!.id, cardIds: toll },
  });
  expect(spoof.ok).toBe(false);
  expect(pending.players[actor].void).toEqual([]);
  reject(pending, ...toll.slice(1));
  const paid = answer(pending, ...toll);
  expect(paid.players[actor].void).toEqual(toll);
  expect(paid.players[actor].retreat).toEqual([]);
  reject(paid, cardId);
  const end = answer(paid, target);
  expect(end.players[1 - actor].void).toEqual([target]);
  expect(end.players[1 - actor].baseCards).toEqual([cardId]);
});

it("PB02-018:soul-resonance compares levels after pruning, granting just one extra activation on a match", () => {
  const { state, own, foe, actor, put, putPrinted } = fixture();
  const id = putPrinted(own.field.rear, "PB02-018");
  const [first, second] = Array.from({ length: 3 }, () => put(own.retreat));
  state.cards[second].level = 2;
  const covers = [put(foe.baseCovered, "a", foe), put(foe.baseCovered, "b", foe)];
  const visible = put(foe.baseCards, "face", foe);
  const start = (s: GameStateV2) => activate(s, id, "soul-resonance");
  const paid = answer(start(state), first);
  expect(paid.players[1 - actor].void).toHaveLength(1);
  expect(paid.players[actor].void).toEqual([first]);
  const end = answer(start(paid), second);
  expect(end.players[1 - actor].void.slice().sort()).toEqual(covers.sort());
  expect(end.players[1 - actor].baseCards).toEqual([visible]);
  expect(end.players[actor].void).toEqual([first, second]);
  expect(() => start(end)).toThrow();
  expect(() => start(answer(start(state), second))).toThrow();
});

it("PB02-021:fleeting-illusion excludes non-humans and blocks a second activation with another human available", () => {
  const { state, own, actor, put, putPrinted } = fixture();
  const id = putPrinted(own.baseCards, "PB02-021");
  const human = put(own.retreat), other = put(own.retreat), extra = put(own.retreat);
  state.cards[other].features = ["机械"];
  const pending = activate(state, id, "fleeting-illusion");
  reject(pending, other);
  const end = answer(pending, human);
  expect(end.players[actor].void).toEqual([human]);
  expect(end.players[actor].retreat).toEqual([other, extra]);
  expect(() => activate(end, id, "fleeting-illusion")).toThrow();
});

it("SD01-001:attachment-self-destruct checks enemy battle level before spending both attachments and may target base", () => {
  const { state, own, foe, actor, put, putPrinted } = fixture();
  const hostCardId = putPrinted(own.field.rear, "SD01-001");
  const first = put(state.attachments[hostCardId] = []), cardId = put(own.hand);
  state.cards[first].level = 2;
  state.cards[cardId].level = 3;
  const enemy = put(foe.field.rear, "high", foe), base = put(foe.baseCards, "base", foe);
  state.cards[base].level = 5;
  const attach = () => resolve(state, { kind: "ATTACH", hostCardId, cardId });
  expect(attach().decision).toBeNull();
  state.cards[enemy].level = 6;
  const pending = accept(attach());
  reject(pending, enemy);
  const end = answer(pending, base);
  expect(end.players[1 - actor].void).toEqual([base]);
  expect(end.players[actor].retreat).toEqual([first, cardId]);
  expect(end.attachments[hostCardId] ?? []).toEqual([]);
});

it("SD02-014:underdog grants exactly 1500 for a level four target but nothing at level three", () => {
  const { state, own, foe, put, putPrinted } = fixture();
  const id = putPrinted(own.field.vanguard, "SD02-014"), enemy = put(foe.field.vanguard, "enemy", foe);
  const before = power(state, id);
  state.cards[enemy].level = 3;
  expect(power(attack(state, id, enemy), id)).toBe(before);
  state.cards[enemy].level = 4;
  const hit = attack(state, id, enemy);
  expect(power(hit, id)).toBe(before + 1500);
  expect(power(expireTurnEffectsV2(hit).state, id)).toBe(before);
});

it("SD03-001:supreme-watch-copy-power adds an enemy's current power once, excluding covers", () => {
  const { state, own, foe, actor, put, putPrinted } = fixture();
  const cardId = putPrinted(own.baseCards, "SD03-001");
  const target = put(foe.baseCards, "enemy", foe), covered = put(foe.baseCovered, "cover", foe);
  const before = power(state, cardId);
  const boosted = resolve(state, { kind: "ADD_MODIFIER", modifier: { sourceCardId: target, targetCardId: target,
    id: "boost", type: "power", mode: "delta", value: 500, duration: "turn" } });
  const pending = trigger(boosted, { type: "CHARACTER_PLACED", cardId, actor, placementKind: "effect", destination: "base" });
  reject(pending, covered);
  const end = answer(pending, target);
  expect(power(end, cardId)).toBe(before + 5500);
  expect(power(resolve(end, { kind: "RETREAT", cardIds: [target] }), cardId)).toBe(before + 5500);
  expect(power(expireTurnEffectsV2(end).state, cardId)).toBe(before);
});

it("SD03-003:emergency-call places the Avenger in an empty battle slot and retires Fury only on success", () => {
  const { state, actor, own, put, putPrinted } = fixture();
  const id = putPrinted(own.baseCards, "SD03-003");
  const other = put(own.hand);
  expect(move(state, id).decision).toBeNull();
  const ally = put(own.hand);
  state.cards[ally].features = ["复仇者联盟"];
  const pending = accept(move(state, id));
  reject(pending, "zone:base");
  reject(pending, "zone:vanguard");
  expect(pending.players[actor].field.vanguard).toEqual([id]);
  const end = answer(pending, "zone:flankLeft").players[actor];
  expect(end.field.flankLeft).toEqual([ally]);
  expect(end.field.vanguard).toEqual([]);
  expect(end.hand).toEqual([other]);
  expect(end.retreat).toEqual([id]);
});

it("SD03-005:battlefield-recovery returns one cover but cannot retrieve a face-up card or repeat the effect", () => {
  const { state, actor, own, put, putPrinted } = fixture();
  const id = putPrinted(own.baseCards, "SD03-005");
  const visible = put(own.baseCards), first = put(own.baseCovered), other = put(own.baseCovered);
  const pending = accept(move(state, id));
  reject(pending, visible);
  const end = answer(pending, first);
  expect(end.players[actor].hand).toEqual([first]);
  expect(end.players[actor].baseCovered).toEqual([other]);
  const again = resolve(end, { kind: "MOVE_BATTLE_BASE", cardId: id, destination: "base", sourceCardId: visible });
  expect(again.players[actor].baseCards).toContain(id);
  expect(again.decision).toBeNull();
  expect(again.players[actor].baseCovered).toEqual([other]);
});

it("SD03-007:quantum-siphon 同时点先退场或被盖伏，不能再裁剪来源并盖放", () => {
  const { state, actor, own, putPrinted } = fixture();
  const cardId = putPrinted(own.baseCards, "SD03-007");
  const waiting = collectTriggeredEffectsV2(state, [{ type: "BATTLE_BASE_MOVED", actor, cardId, from: "rear", destination: "base" }]);
  expect(waiting.map(e => e.effectId)).toEqual(["quantum-siphon"]);
  for (const op of [{ kind: "COVER", cardId }, { kind: "RETREAT", cardIds: [cardId] }] satisfies AtomicOperationV2[]) {
    const changed = applyAtomicOperationsV2(state, [op]).state;
    const end = prepareTriggerResolutionV2(changed, waiting).state;
    expect(end.decision).toBeNull();
    expect(end.players[actor].deck).toEqual(own.deck);
    expect(end.players[actor].void).toEqual([]);
  }
});

it("SD03-007:quantum-siphon prunes itself and covers as many as fit, including the slot it vacates", () => {
  for (const space of [3, 2, 1]) {
    const { state, actor, own, put, putPrinted } = fixture();
    const cardId = putPrinted(own.field.rear, "SD03-007");
    const kept = Array.from({ length: 6 - space }, () => put(own.baseCovered));
    const pending = play(state, { type: "MOVE_BATTLE_BASE", cardId, from: "rear", destination: "base" });
    const end = accept(pending).players[actor];
    expect(end.void).toEqual([cardId]);
    expect(end.baseCovered).toEqual([...kept, ...own.deck.slice(0, space)]);
    expect(end.baseCards).toEqual([]);
    expect(end.deck).toEqual(own.deck.slice(space));
  }
});

it("SD04-006:covert-operation returns only a face-up Avenger before the draw", () => {
  const { state, own, actor, put, putPrinted } = fixture();
  const id = putPrinted(own.baseCards, "SD04-006");
  const ally = put(own.field.rear), cover = put(own.baseCovered), wrong = put(own.baseCards);
  for (const c of [ally, cover]) state.cards[c].features = ["复仇者联盟"];
  const pending = move(state, id);
  reject(pending, cover);
  reject(pending, wrong);
  const end = answer(pending, ally).players[actor];
  expect(end.hand).toEqual([ally, own.deck[0]]);
  expect(end.field.rear).toEqual([]);
  expect(end.baseCovered).toEqual([cover]);
  expect(end.deck).toEqual(own.deck.slice(1));
});

it("SD04-017:hit-and-run rejects enemy base targets and wears off after the turn", () => {
  const { state, own, foe, put, putPrinted } = fixture();
  const id = putPrinted(own.baseCards, "SD04-017");
  const target = put(foe.field.rear, "target", foe), base = put(foe.baseCards, "base", foe);
  const pending = move(state, id);
  reject(pending, base);
  const end = answer(pending, target);
  expect(power(end, target)).toBe(4000);
  expect(power(end, base)).toBe(5000);
  expect(power(expireTurnEffectsV2(end).state, target)).toBe(5000);
});

it("SD04-018:run-and-search-draw SD04-018:run-and-search-discard the new card can itself be discarded, but not a card still in deck", () => {
  const { state, own, actor, put, putPrinted } = fixture();
  const id = putPrinted(own.baseCards, "SD04-018"), old = put(own.hand), top = own.deck[0];
  state.cards[top].cardNo = "neutral";
  const pending = move(state, id);
  expect(pending.players[actor].hand).toEqual([old, top]);
  reject(pending, own.deck[1]);
  for (const [discard, keep] of [[old, top], [top, old]]) {
    const end = answer(pending, discard).players[actor];
    expect(end.hand).toEqual([keep]);
    expect(end.retreat).toEqual([discard]);
    expect(end.deck).toEqual(own.deck.slice(1));
  }
});

it("SD05-001:nine-realms SD05-001:nine-realms-bonus draws only if Odin's reduction actually retires his target", () => {
  const { state, own, actor, foe, put, putPrinted } = fixture();
  const id = putPrinted(own.field.rear, "SD05-001");
  const equal = put(foe.baseCards, "equal", foe), higher = put(foe.baseCards, "higher", foe);
  const covered = put(foe.baseCovered, "covered", foe);
  state.cards[equal].power = power(state, id);
  state.cards[higher].power = power(state, id) + 500;
  const pending = trigger(state, { type: "END_TRIGGERS_PROCESSED", actor });
  reject(pending, covered);
  const alive = answer(pending, higher);
  expect(power(alive, higher)).toBe(500);
  expect(alive.players[actor].hand).toEqual([]);
  expect(alive.players[1 - actor].retreat).toEqual([]);
  const end = answer(pending, equal);
  expect(end.players[1 - actor].retreat).toEqual([equal]);
  expect(end.players[actor].hand).toEqual([own.deck[0]]);
});

it("SD06-016:interstellar-commander requires a friendly prune and places only a low-level Cabal member in battle", () => {
  const { state, own, foe, actor, put, putPrinted } = fixture();
  const id = putPrinted(own.retreat, "SD06-016");
  const ally = put(own.baseCards), enemy = put(foe.baseCards, "enemy", foe);
  const low = put(own.void), other = put(own.void), high = put(own.void);
  state.cards[other].level = state.cards[low].level = 2;
  state.cards[high].level = 3;
  for (const c of [low, high]) state.cards[c].features = ["秘密内阁"];
  const prune = (sourceCardId: string) => resolve(state, { kind: "BANISH", cardIds: [id], sourceCardId });
  expect(prune(enemy).decision).toBeNull();
  const pending = accept(prune(ally));
  reject(pending, "zone:base");
  const end = answer(pending, "zone:rear").players[actor];
  expect(end.field.rear).toEqual([low]);
  expect(end.void).toEqual([other, high, id]);
  expect(end.retreat).toEqual([]);
});
