import { expect, it } from "vitest";
import {
  applyAtomicOperationsV2, collectTriggeredEffectsV2, effectiveValueV2, executeAuthoritativeCommandV2,
  prepareTriggerResolutionV2, validateStateInvariantsV2, type AtomicOperationV2, type GameCommandV2,
} from "../index";
import { fixture } from "./expansionFixture";

function board() {
  const setup = fixture();
  const { actor } = setup;
  const opponent = actor === 0 ? 1 : 0;
  let s = setup.state;
  function attempt(command: GameCommandV2) {
    const priority = s.flow.kind === "BATTLE_RESPONSE" || s.flow.kind === "TURN_RESPONSE" ? s.flow.priority : s.activePlayer;
    return executeAuthoritativeCommandV2(s, {
      actor: s.decision?.actor ?? priority, command, expectedRevision: s.revision, commandId: "bp02-" + s.revision,
    });
  }
  function send(command: GameCommandV2) {
    const result = attempt(command);
    if (!result.ok) throw Error(result.message + " " + JSON.stringify(s.decision));
    s = result.state;
    expect(validateStateInvariantsV2(s)).toEqual([]);
  }
  function answer(...cardIds: string[]) {
    expect(s.decision, s.flow.kind).not.toBeNull();
    send({ type: "ANSWER_DECISION", decisionId: s.decision!.id, cardIds });
  }
  function activate(sourceCardId: string, effectId: string, ...choices: string[]) {
    send({ type: "ACTIVATE_EFFECT", sourceCardId, effectId });
    if (choices.length) answer(...choices);
  }
  function resolve(...choices: string[]) {
    expect(s.decision?.kind).toBe("OPTIONAL_EFFECT");
    answer("resolve");
    if (choices.length) answer(...choices);
  }
  function atom(operation: AtomicOperationV2) {
    const moved = applyAtomicOperationsV2(s, [operation]);
    s = prepareTriggerResolutionV2(moved.state, collectTriggeredEffectsV2(moved.state, moved.events)).state;
    expect(validateStateInvariantsV2(s)).toEqual([]);
  }
  function passes() {
    send({ type: "PASS_PRIORITY" });
    send({ type: "PASS_PRIORITY" });
  }
  function attack(attackerId: string, cardId?: string) {
    if (s.flow.kind === "ACTION") {
      s.turnNumber = 3;
      const field = s.players[actor].field;
      send({ type: "END_ACTION_PHASE" });
      send({ type: "SUBMIT_BATTLE_LAYOUT", layout: {
        vanguard: field.vanguard[0] ?? null, flankLeft: field.flankLeft[0] ?? null,
        flankRight: field.flankRight[0] ?? null, rear: field.rear[0] ?? null,
      } });
    }
    send({ type: "DECLARE_ATTACK", attackerId, target: cardId ? { kind: "character", cardId } : { kind: "breach", zone: "vanguard" } });
    passes();
  }
  function enemyTurn() {
    s.firstPlayer = opponent;
    s.activePlayer = opponent;
    s.flow = { kind: "ACTION", actor: opponent };
  }
  function endFirstTurn() {
    send({ type: "END_ACTION_PHASE" });
    passes();
  }
  return {
    ...setup, attempt, send, answer, activate, resolve, atom, attack, enemyTurn, endFirstTurn, passes,
    get s() { return s; }, get mine() { return s.players[actor]; }, get theirs() { return s.players[opponent]; },
    value: (id: string, stat: "power" | "level" | "range") => effectiveValueV2(s, id, stat),
  };
}

it("BP02-001:storm-purge 替换数值不触发，首次实际减战同值不裁剪，第二次不能重复触发", () => {
  const b = board();
  const storm = b.putPrinted(b.own.field.rear, "BP02-001");
  const enemy = b.put(b.foe.baseCards, "enemy", b.foe);
  b.s.cards[enemy].power = 6000;
  const change = (id: string, mode: "replace" | "delta", value: number) =>
    b.atom({ kind: "ADD_MODIFIER", modifier: { id, sourceCardId: storm, targetCardId: enemy,
      type: "power", mode, value, duration: "turn" } });
  change("set", "replace", 5000);
  expect(b.value(enemy, "power")).toBe(5000);
  expect(b.value(storm, "power")).toBe(3500);
  change("first", "delta", -500);
  expect(b.value(storm, "power")).toBe(4500);
  expect(b.value(enemy, "power")).toBe(4500);
  expect(b.theirs.baseCards).toEqual([enemy]);
  change("second", "delta", -500);
  expect(b.value(enemy, "power")).toBe(4000);
  expect(b.value(storm, "power")).toBe(4500);
  expect(b.theirs.void).toEqual([]);
});

it("BP02-003:thunderbolts-command grants one extra action to a different Thunderbolt, never the namesake", () => {
  const b = board();
  const leader = b.putPrinted(b.own.baseCards, "BP02-003");
  b.putPrinted(b.own.field.rear, "BP02-003");
  const guard = b.putPrinted(b.own.field.vanguard, "BP02-005");
  const pieces = b.s.attachments[guard] = [] as string[];
  for (let n = 0; n < 3; n++) b.put(pieces);
  const convert = { type: "ACTIVATE_EFFECT", sourceCardId: guard, effectId: "convert-armor" } as const;
  b.activate(guard, "convert-armor", pieces[0], leader);
  expect(b.attempt(convert).ok).toBe(false);
  b.activate(leader, "thunderbolts-command");
  expect(b.s.decision?.choices).toEqual([guard]);
  b.answer(guard);
  b.activate(guard, "convert-armor", pieces[1], leader);
  expect(b.value(leader, "power")).toBe(13500);
  expect(b.mine.void).toEqual(pieces.slice(0, 2));
  expect(b.attempt(convert).ok).toBe(false);
});

it("BP02-004:mutant-rescue BP02-004:wing-prune discards a different mutant and prunes only the eligible wing", () => {
  const b = board();
  const girl = b.putPrinted(b.own.hand, "BP02-004");
  const twin = b.putPrinted(b.own.hand, "BP02-004");
  const cost = b.putPrinted(b.own.hand, "BP02-011");
  const target = b.put(b.foe.field.flankLeft, "small", b.foe);
  b.s.cards[target].level = 3;
  const large = b.put(b.foe.field.flankRight, "large", b.foe);
  b.s.cards[b.put(b.foe.field.rear, "rear", b.foe)].level = 2;
  b.activate(girl, "mutant-rescue");
  expect(b.s.decision?.choices).not.toContain(twin);
  b.answer(cost, "zone:rear");
  expect(b.mine.retreat).toEqual([cost]);
  expect(b.mine.field.rear).toEqual([girl]);
  expect(b.s.decision?.choices).toEqual([target]);
  b.answer(target);
  expect(b.theirs.void).toEqual([target]);
  expect(b.theirs.field.flankRight).toEqual([large]);
});

it("BP02-016:mutant-recall a covered yellow Lv3 cannot be recalled or substituted for the face-up role", () => {
  const b = board();
  const id = b.putPrinted(b.own.field.rear, "BP02-016");
  const cost = b.putPrinted(b.own.hand, "BP02-011");
  const face = b.put(b.own.baseCards);
  const cover = b.put(b.own.baseCovered);
  for (const c of [face, cover]) Object.assign(b.s.cards[c], { attribute: 2, level: 3 });
  b.activate(id, "mutant-recall");
  expect(b.attempt({ type: "ANSWER_DECISION", decisionId: b.s.decision!.id, cardIds: [cost, cover] }).ok).toBe(false);
  b.answer(cost, face);
  expect(b.mine.hand).toEqual([face]);
  expect(b.mine.retreat).toEqual([cost]);
  expect(b.mine.baseCovered).toEqual([cover]);
});

it("BP02-020:timeline-reinforcement BP02-020:timeline-reinforcement-place a breach opens a new slot by retiring a battlefield mutant", () => {
  const b = board();
  const attacker = b.put(b.own.field.vanguard);
  const mutant = b.putPrinted(b.own.field.rear, "BP02-016");
  const base = b.putPrinted(b.own.baseCards, "BP02-011");
  const id = b.putPrinted(b.own.hand, "BP02-020");
  b.attack(attacker);
  expect(b.mine.timeline).toHaveLength(1);
  b.resolve();
  expect(b.s.decision?.choices).toEqual([mutant]);
  b.answer(mutant);
  expect(b.mine.retreat).toEqual([mutant]);
  b.answer("zone:rear");
  expect(b.mine.field.rear).toEqual([id]);
  expect(b.mine.baseCards).toEqual([base]);
  expect(b.mine.hand).toEqual([]);
});

it.each([3, 4, 5])("BP02-027:four-base-reveal BP02-027:four-base-place BP02-026:revealed-strike resolve the hand trigger with %i base cards", count => {
  const b = board();
  const reed = b.putPrinted(b.own.field.rear, "BP02-027");
  const torch = b.putPrinted(b.own.hand, "BP02-026");
  const target = b.put(b.foe.field.rear, "enemy", b.foe);
  const host = b.put(b.own.baseCards);
  b.put(b.s.attachments[host] = []);
  for (let i = 2; i < count; i++) b.put(b.own.baseCovered);
  b.activate(reed, "four-base-reveal", torch);
  if (count === 4) b.answer("zone:flankLeft");
  expect(b.mine.field.flankLeft).toEqual(count === 4 ? [torch] : []);
  expect(b.mine.hand).toEqual(count === 4 ? [] : [torch]);
  b.answer(target);
  expect(b.value(target, "power")).toBe(4000);
  b.endFirstTurn();
  expect(b.value(target, "power")).toBe(5000);
});

it("BP02-029:fantastic-return BP02-029:fantastic-redeploy a returned attachment becomes eligible while the host remains", () => {
  const b = board();
  const id = b.putPrinted(b.own.baseCards, "BP02-029");
  const host = b.put(b.own.field.vanguard);
  const attached = b.putPrinted(b.s.attachments[host] = [], "BP02-027");
  b.activate(id, "fantastic-return", attached);
  expect(b.mine.hand).toEqual([attached]);
  expect(b.s.attachments[host] ?? []).toEqual([]);
  b.resolve("zone:base");
  expect(b.mine.baseCards).toEqual([id, attached]);
  expect(b.mine.field.vanguard).toEqual([host]);
  expect(b.mine.hand).toEqual([]);
});

it.each([true, false])("BP02-030:fantastic-attach preserves the revealed hand and grants Lv+4 only for Fantastic Four (%s)", eligible => {
  const b = board();
  const id = b.putPrinted(b.own.baseCards, "BP02-030");
  const host = b.put(b.own.field.rear);
  const reveal = b.putPrinted(b.own.hand, eligible ? "BP02-027" : "BP02-011");
  b.activate(id, "fantastic-reveal", reveal);
  if (eligible) b.answer(host);
  expect(b.mine.hand).toEqual([reveal]);
  expect(b.mine.baseCards).toEqual(eligible ? [] : [id]);
  expect(b.s.attachments[host] ?? []).toEqual(eligible ? [id] : []);
  expect(b.value(host, "level")).toBe(eligible ? 8 : 4);
});

it("BP02-031:asgard-assault prunes one attachment for one real additional attack", () => {
  const b = board();
  const id = b.putPrinted(b.own.field.vanguard, "BP02-031");
  const payment = b.put(b.s.attachments[id] = []);
  b.attack(id);
  b.resolve(payment);
  expect(b.mine.void).toEqual([payment]);
  expect(b.s.flow.kind).toBe("BATTLE_ATTACK");
  b.attack(id);
  expect(b.mine.timeline).toHaveLength(2);
  expect(b.s.flow.kind).toBe("TURN_RESPONSE");
});

it("BP02-032:sovereign-attach checks the bot and Doom separately, then draws exactly one", () => {
  const b = board();
  const id = b.putPrinted(b.own.baseCards, "BP02-032");
  const bot = b.putPrinted(b.own.hand, "BP02-077");
  const wrong = b.put(b.own.field.rear, "毁灭机器人");
  const next = b.own.deck[0];
  b.activate(id, "sovereign-attach");
  expect(b.attempt({ type: "ANSWER_DECISION", decisionId: b.s.decision!.id, cardIds: [bot, wrong] }).ok).toBe(false);
  b.answer(bot, id);
  expect(b.mine.hand).toEqual([next]);
  expect(b.s.attachments[id]).toEqual([bot]);
});

it.each(["retreat", "hand"] as const)("BP02-054:veil-of-mind checks the actual origin of a pruned Professor X (%s)", origin => {
  const b = board();
  const id = b.putPrinted(b.own[origin], "BP02-054");
  const cost = b.putPrinted(b.own.hand, "BP02-011");
  const enemy = b.put(b.foe.field.vanguard, "enemy", b.foe);
  b.atom({ kind: "BANISH", cardIds: [id] });
  if (origin === "retreat") {
    b.resolve(cost, "zone:flankRight");
    expect(b.mine.void).toEqual([cost]);
    expect(b.mine.field.flankRight).toEqual([id]);
    expect(b.value(enemy, "range")).toBe(0);
  } else {
    expect(b.s.decision).toBeNull();
    expect(b.mine.void).toEqual([id]);
    expect(b.mine.hand).toEqual([cost]);
    expect(b.value(enemy, "range")).toBe(3);
  }
});

it.each([true, false])("BP02-057:hegemony-counter tests the remaining Human after a Lv6 summon, face up = %s", faceUp => {
  const b = board();
  const cardId = b.putPrinted(b.own.hand, "BP02-057");
  b.put(faceUp ? b.own.baseCards : b.own.baseCovered);
  const payment = b.put(b.own.field.vanguard);
  b.s.cards[payment].level = 6;
  const target = b.put(b.foe.field.vanguard, "R4", b.foe);
  b.s.cards[target].range = 4;
  const short = b.put(b.foe.field.rear, "R3", b.foe);
  b.send({ type: "SUMMON_CHARACTER", cardId });
  b.answer(payment);
  b.answer("zone:vanguard");
  expect(b.mine.retreat).toEqual([payment]);
  expect(b.value(cardId, "range")).toBe(2);
  if (faceUp) {
    expect(b.s.decision?.choices).toEqual([target]);
    b.answer(target);
  }
  expect(b.s.decision).toBeNull();
  expect(b.theirs.retreat).toEqual(faceUp ? [target] : []);
  expect(b.theirs.field.rear).toEqual([short]);
  expect(b.value(cardId, "range")).toBe(faceUp ? 0 : 2);
});

it.each([5, 6])("BP02-061:sword-of-bone-retreat after a summon, moving %i cards only unlocks the optional retreat at six", count => {
  const b = board();
  const cardId = b.putPrinted(b.own.hand, "BP02-061");
  const payment = Array.from({ length: count }, () => b.put(b.own.void));
  const cover = b.put(b.foe.baseCovered, "cover", b.foe);
  const victim = b.put(b.foe.baseCards, "victim", b.foe);
  b.send({ type: "SUMMON_CHARACTER", cardId, destination: "base" });
  b.resolve(...payment);
  expect(b.mine.deck.slice(-count)).toEqual(payment);
  expect(b.mine.void).toEqual([]);
  if (count === 6) b.resolve(victim);
  expect(b.s.decision).toBeNull();
  expect(b.theirs.retreat).toEqual(count === 6 ? [victim] : []);
  expect(b.theirs.baseCovered).toEqual([cover]);
});

it.each([5, 6])("BP02-063:undying-blessing defeated Asgard Lv%i is checked before leaving battle", level => {
  const b = board();
  const blessing = b.putPrinted(b.own.baseCards, "BP02-063");
  const ally = b.put(b.own.field.vanguard);
  Object.assign(b.s.cards[ally], { level, features: ["阿斯加德"] });
  const enemy = b.put(b.foe.field.vanguard, "victor", b.foe);
  b.s.cards[enemy].power = 6000;
  b.attack(ally, enemy);
  expect(b.mine.retreat).toEqual([ally]);
  if (level === 6) b.resolve("zone:base");
  expect(b.s.decision).toBeNull();
  expect(b.mine.baseCards).toEqual([level === 6 ? ally : blessing]);
  expect(b.mine.void).toEqual(level === 6 ? [blessing] : []);
  expect(b.mine.retreat).toEqual(level === 6 ? [] : [ally]);
});

it.each([true, false])("BP02-064:causality-control a named attachment counts, a covered matching card does not (attached=%s)", attached => {
  const b = board();
  const id = b.putPrinted(b.own.hand, "BP02-064");
  const reed = b.put(b.own.field.rear, "「计算」神奇先生");
  b.put(attached ? b.s.attachments[reed] = [] : b.own.baseCovered, "「屏障」隐形女");
  const victim = b.put(b.foe.baseCards, "Lv4", b.foe);
  b.s.cards[b.put(b.foe.field.rear, "Lv5", b.foe)].level = 5;
  b.atom({ kind: "PLACE_FIELD", cardId: id, destination: "vanguard" });
  if (attached) {
    b.resolve();
    expect(b.s.decision?.choices).toEqual([victim]);
    b.answer(victim);
    expect(b.mine.deck.at(-1)).toBe(id);
    expect(b.mine.field.vanguard).toEqual([]);
  } else {
    expect(b.s.decision).toBeNull();
    expect(b.mine.field.vanguard).toEqual([id]);
  }
  expect(b.theirs.void).toEqual(attached ? [victim] : []);
});

it("BP02-065:barrier-annihilation discards top and retires only a battle role satisfying both thresholds", () => {
  const b = board();
  const id = b.putPrinted(b.own.hand, "BP02-065");
  const victim = b.put(b.foe.field.vanguard, "Lv4 R0", b.foe);
  const high = b.put(b.foe.field.flankRight, "Lv5 R0", b.foe);
  const base = b.put(b.foe.baseCards, "base R0", b.foe);
  for (const c of [victim, high, base]) b.s.cards[c].range = 0;
  b.s.cards[high].level = 5;
  b.put(b.foe.field.rear, "Lv4 R3", b.foe);
  const [top, next] = b.own.deck;
  b.atom({ kind: "MOVE_TO_BASE", cardId: id, face: "up" });
  b.resolve();
  expect(b.s.decision?.choices).toEqual([victim]);
  b.answer(victim);
  expect(b.mine.retreat).toEqual([top]);
  expect(b.mine.deck[0]).toBe(next);
  expect(b.theirs.retreat).toEqual([victim]);
});

it("BP02-069:pack-hunt blocks covered and self payment, even if a covered card prints a valid level", () => {
  const b = board();
  const id = b.putPrinted(b.own.baseCards, "BP02-069");
  const cost = b.put(b.own.baseCards);
  const cover = b.put(b.own.baseCovered);
  const enemy = b.put(b.foe.baseCards, "Lv4", b.foe);
  const fake = b.put(b.foe.baseCovered, "hidden", b.foe);
  b.activate(id, "pack-hunt");
  for (const cardIds of [[cover, enemy], [id, enemy], [cost, fake]]) {
    expect(b.attempt({ type: "ANSWER_DECISION", decisionId: b.s.decision!.id, cardIds }).ok).toBe(false);
  }
  b.answer(cost, enemy);
  expect(b.mine.void).toEqual([cost, id]);
  expect(b.theirs.void).toEqual([enemy]);
  expect(b.mine.baseCovered).toEqual([cover]);
  expect(b.theirs.baseCovered).toEqual([fake]);
});

it("BP02-070:time-lover an allied summon returns only Lv6 Captain America and prunes the listener", () => {
  const b = board();
  const id = b.putPrinted(b.own.field.rear, "BP02-070");
  const cardId = b.put(b.own.hand);
  b.s.cards[cardId].level = 3;
  const captain = b.put(b.own.retreat, "「归来」美国队长");
  const wrong = b.put(b.own.retreat, "钢铁侠");
  for (const c of [captain, wrong]) b.s.cards[c].level = 6;
  b.put(b.own.retreat, "「演习」美国队长");
  b.send({ type: "SUMMON_CHARACTER", cardId, destination: "base" });
  b.resolve();
  expect(b.s.decision?.choices).toEqual([captain]);
  b.answer(captain);
  expect(b.mine.void).toEqual([id]);
  expect(b.mine.hand).toEqual([captain]);
  expect(b.mine.baseCards).toEqual([cardId]);
});

it.each([true, false])("BP02-071:genius-discard counts a Buster attached elsewhere but ignores a covered one (attached=%s)", attached => {
  const b = board();
  const id = b.putPrinted(b.own.field.rear, "BP02-071");
  const host = b.put(b.own.baseCards);
  b.put(attached ? b.s.attachments[host] = [] : b.own.baseCovered, "反浩克装甲");
  const bot = b.putPrinted(b.own.hand, "BP02-077");
  const cost = b.put(b.own.hand);
  b.activate(id, "genius-burden", bot);
  if (attached) b.answer(cost);
  expect(b.s.decision).toBeNull();
  expect(b.s.attachments[id]).toEqual([bot]);
  expect(b.value(id, "level")).toBe(4);
  expect(b.value(id, "range")).toBe(1);
  expect(b.mine.retreat).toEqual(attached ? [cost] : []);
  expect(b.mine.hand).toEqual(attached ? [] : [cost]);
});

it.each([4, 5])("BP02-072:hidden-strategist BP02-072:strategist-place compares Lv4 against Lv%i and deploys only the discarded mutant", enemyLevel => {
  const b = board();
  const id = b.putPrinted(b.own.baseCards, "BP02-072");
  const mutant = b.putPrinted(b.own.hand, "BP02-011");
  b.putPrinted(b.own.hand, "BP02-016");
  const older = b.putPrinted(b.own.retreat, "BP02-016");
  b.put(b.own.field.rear);
  b.s.cards[b.put(b.foe.field.rear, "enemy", b.foe)].level = enemyLevel;
  b.activate(id, "hidden-strategist", mutant);
  expect(b.mine.retreat).toEqual([older, mutant]);
  if (enemyLevel > 4) b.resolve("zone:vanguard");
  expect(b.s.decision).toBeNull();
  expect(b.mine.field.vanguard).toEqual(enemyLevel > 4 ? [mutant] : []);
  expect(b.mine.retreat).toContain(older);
  expect(b.attempt({ type: "ACTIVATE_EFFECT", sourceCardId: id, effectId: "hidden-strategist" }).ok).toBe(false);
});

it("BP02-074:legion-recall recalls only the newly pruned member, once per turn", () => {
  const b = board();
  b.putPrinted(b.own.baseCards, "BP02-074");
  const older = b.put(b.own.void);
  const first = b.put(b.own.field.rear);
  const next = b.put(b.own.field.flankLeft);
  for (const c of [first, older, next]) b.s.cards[c].features = ["秘密内阁"];
  b.atom({ kind: "BANISH", cardIds: [first] });
  b.resolve("zone:vanguard");
  expect(b.mine.field.vanguard).toEqual([first]);
  b.atom({ kind: "BANISH", cardIds: [next] });
  expect(b.s.decision).toBeNull();
  expect(b.mine.void).toEqual([older, next]);
});

it("BP02-071:genius-burden → BP02-077:wreckage-barrier BP02-077:wreckage-next BP02-077:wreckage-recycle 敌方应对时从手牌结附进场，连续增援且不产生角色进场限制", () => {
  const b = board();
  const doom = b.putPrinted(b.own.field.rear, "BP02-071");
  const bot = b.putPrinted(b.own.hand, "BP02-077");
  const bots = ["BP02-092","BP02-083","BP02-093"].map(no=>b.putPrinted(b.own.retreat,no));
  b.enemyTurn();
  b.send({type:"END_ACTION_PHASE"});
  if (b.s.flow.kind==="TURN_RESPONSE" && b.s.flow.priority!==b.actor) b.send({type:"PASS_PRIORITY"});
  b.activate(doom,"genius-burden",bot);
  expect(b.s.attachments[doom]).toContain(bot);
  expect(b.s.usage.enteredThisTurn).not.toContain(bot);
  for (const [index,zone] of (["vanguard","flankLeft","flankRight"] as const).entries()) {
    if (index === 2) b.resolve("zone:"+zone); // The sole remaining card is implicit.
    else b.resolve(bots[index],"zone:"+zone);
    expect(b.mine.field[zone]).toEqual([bots[index]]);
  }
  expect(b.s.decision).toBeNull();
  b.passes();
  expect(b.mine.field.rear).toEqual([doom]);
  expect(b.mine.deck).toEqual(expect.arrayContaining(bots));
});

it.each(["alreadyAttached","ownTurn"])("BP02-077:wreckage-barrier no reinforcement / %s", mode => {
  const b=board();
  const doom=b.putPrinted(b.own.field.rear,"BP02-071");
  const first=b.put(b.own.field.vanguard);
  const bot=b.putPrinted(mode==="ownTurn" ? b.own.hand : (b.s.attachments[first]=[]),"BP02-077");
  b.putPrinted(b.own.retreat,"BP02-092");
  if(mode!=="ownTurn") b.enemyTurn();
  b.atom({kind:"ATTACH",cardId:bot,hostCardId:doom});
  expect(b.s.decision).toBeNull();
});

it("BP02-077:wreckage-barrier BP02-077:wreckage-next BP02-077:wreckage-recycle recruit three, spare Doom, recycle only Doombots", () => {
  const b = board();
  const id = b.putPrinted(b.own.hand, "BP02-077");
  const doom = b.put(b.own.field.rear, "毁灭博士");
  const previous = b.put(b.own.void, "毁灭机器人0");
  const bots = ["毁灭机器人1", "反浩克装甲2", "毁灭机器人3", "毁灭机器人4"].map(name => b.put(b.own.retreat, name));
  b.enemyTurn();
  b.atom({ kind: "MOVE_TO_BASE", cardId: id, face: "up" });
  for (const [index, zone] of (["vanguard", "flankLeft", "flankRight"] as const).entries()) {
    b.resolve(bots[index], "zone:" + zone);
    expect(b.mine.field[zone]).toEqual([bots[index]]);
  }
  expect(b.mine.retreat).toEqual([bots[3]]);
  expect(b.s.decision).toBeNull();
  b.endFirstTurn();
  expect(b.mine.field.rear).toEqual([doom]);
  expect(b.mine.void).toEqual([bots[1]]);
  expect(b.mine.deck.slice(-3)).toEqual(expect.arrayContaining([previous, bots[0], bots[2]]));
});

it("BP02-077:wreckage-recycle does not reclaim a Doombot retired as an attachment under 301.25.l", () => {
  const b = board();
  b.putPrinted(b.own.baseCards, "BP02-077");
  const host = b.put(b.own.field.rear, "armored ally");
  const bot = b.put(b.s.attachments[host] = [], "毁灭机器人");
  const armor = b.put(b.s.attachments[host], "反浩克装甲");
  b.endFirstTurn();
  expect(b.mine.void).toEqual([host]);
  expect(b.mine.retreat).toEqual([bot, armor]);
  expect(b.mine.deck).not.toContain(bot);
});

it.each([true, false])("BP02-078:psychic-riposte covers the top only when both sides have a breach (enemy breach=%s)", breach => {
  const b = board();
  b.putPrinted(b.own.baseCards, "BP02-078");
  if (!breach) for (const zone of Object.values(b.foe.field)) b.put(zone, "full", b.foe);
  const [top, next] = b.own.deck;
  b.endFirstTurn();
  expect(b.mine.baseCovered).toEqual(breach ? [top] : []);
  expect(b.mine.deck[0]).toBe(breach ? next : top);
});

it("BP02-085:tempest-surge pays with a covered card after defeat and returns to battle with a temporary boost", () => {
  const b = board();
  const id = b.putPrinted(b.own.field.vanguard, "BP02-085");
  const victim = b.put(b.foe.field.vanguard, "stronger", b.foe);
  const cover = b.put(b.own.baseCovered);
  const face = b.put(b.own.baseCards);
  b.attack(id, victim);
  expect(b.mine.retreat).toEqual([id]);
  b.resolve(cover, "zone:rear");
  expect(b.mine.retreat).toEqual([cover]);
  expect(b.mine.baseCards).toEqual([face]);
  expect(b.mine.field.rear).toEqual([id]);
  expect(b.value(id, "power")).toBe(7000);
  if (b.s.flow.kind === "BATTLE_ATTACK") b.send({ type: "PASS_ATTACK_OPPORTUNITY", attackerId: id });
  b.send({ type: "PASS_PRIORITY" });
  b.send({ type: "PASS_PRIORITY" });
  expect(b.value(id, "power")).toBe(4000);
});

it("BP02-086:limit-break returns a mutant to the top before the first draw of the turn", () => {
  const b = board();
  b.putPrinted(b.own.baseCards, "BP02-086");
  const mutant = b.putPrinted(b.own.retreat, "BP02-011");
  const other = b.put(b.own.retreat);
  const [top, next] = b.own.deck;
  b.enemyTurn();
  b.endFirstTurn();
  expect(b.mine.hand).toEqual([]);
  b.resolve();
  expect(b.s.decision?.choices).toEqual([mutant]);
  b.answer(mutant);
  expect(b.mine.hand).toEqual([mutant, top]);
  expect(b.mine.retreat).toEqual([other]);
  expect(b.mine.deck[0]).toBe(next);
});

it("BP02-089:photonic-relay includes the newly boosted source at 3000, ignores base, enemies and weaker allies", () => {
  const b = board();
  const id = b.putPrinted(b.own.field.vanguard, "BP02-089");
  const weak = b.put(b.own.field.rear);
  b.s.cards[weak].power = 2500;
  const strong = b.put(b.own.field.flankRight);
  const base = b.put(b.own.baseCards);
  const enemy = b.put(b.foe.field.rear, "enemy", b.foe);
  const ranges = () => [id, weak, strong, base, enemy].map(c => b.value(c, "range"));
  b.atom({ kind: "ADD_MODIFIER", modifier: { id: "threshold", sourceCardId: strong, targetCardId: id,
    type: "power", mode: "delta", value: 1000, duration: "turn" } });
  expect(ranges()).toEqual([2, 3, 4, 3, 3]);
  b.endFirstTurn();
  expect(ranges()).toEqual([1, 3, 3, 3, 3]);
});

it("BP02-094:mutant-recruit takes control of the Lv3 only and covers itself, then the recruit returns to its owner", () => {
  const b = board();
  const cardId = b.putPrinted(b.own.hand, "BP02-094");
  const enemy = b.put(b.foe.retreat, "Lv3", b.foe);
  b.s.cards[enemy].level = 3;
  const other = b.put(b.foe.retreat, "Lv4", b.foe);
  b.send({ type: "SUMMON_CHARACTER", cardId, destination: "base" });
  expect(b.s.decision?.choices).toEqual([enemy]);
  b.answer(enemy);
  expect(b.mine.baseCards).toEqual([enemy]);
  expect(b.mine.baseCovered).toEqual([cardId]);
  expect(b.theirs.retreat).toEqual([other]);
  b.atom({ kind: "RETREAT", cardIds: [enemy] });
  expect(b.theirs.retreat).toEqual([other, enemy]);
  expect(b.mine.retreat).toEqual([]);
});
