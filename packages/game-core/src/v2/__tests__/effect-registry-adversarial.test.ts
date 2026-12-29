import { bpEvents, setupBpFixture } from "./adversarialBpFixture";
import { pbEvents, setupPbFixture } from "./adversarialPbFixture";
import { readFileSync, writeFileSync } from "node:fs";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import type { CardDatabase } from "../../types/card";
import {
  collectTriggeredEffectsV2, createGameV2, executeAuthoritativeCommandV2, implementedEffectDefinitionsV2,
  prepareTriggerResolutionV2, projectBattleViewV2, validateStateInvariantsV2,
  printedAbilitiesV2, type EffectDefinitionV2, type GameCommandV2, type GameEventV2, type GameStateV2, type FieldZoneV2, type PlayerIndex,
} from "../index";
import { applyAtomicOperationsV2 } from "../effects/atomicOps";
import type { AtomicOperationV2 } from "../model";
import { isCardEffectSuppressedV2 } from "../effects/suppression";
import { effectiveValueV2 } from "../effects/effectiveValues";
import { inspectActivationV2 } from "../effects/activation";

// Use real source definitions and neutral supporting roles so a fixture cannot
// accidentally test a second card's trigger instead of the one under test.
const { cards } = JSON.parse(readFileSync(new URL("../../../../../public/cards.json", import.meta.url), "utf8")) as CardDatabase;
const definitions = implementedEffectDefinitionsV2();
const characters = [...new Map(cards.filter(card => card.card_type === 1).map(c => [c.card_no, c])).values()];
const mainDeck = [...new Map(characters.map(c => [c.name, c.id])).values()].slice(0, 50);
const player = { name: "test", mainDeck, rushDeck: Array(9).fill(cards.find(c => c.card_type === 2)!.id) };
const initial = createGameV2({ matchId: "audit", seed: "adversarial", cardDefinitions: cards, players: [player, player] });
const other = (actor: PlayerIndex): PlayerIndex => actor === 0 ? 1 : 0;
const groups = ["人类", "机械", "复仇者联盟", "蛛网", "共生体", "阿斯加德", "多元", "银河护卫队", "神奇四侠", "神盾局", "变种人"];
const names = ["美国队长 钢铁侠 蜘蛛侠 宿敌 浩克 奥创 纳尔", "黄蜂女 蚁人 洛基 格温 夜魔侠 幽灵蜘蛛 反浩克装甲"];

function fixture(def: EffectDefinitionV2, zone: string, variant = 0) {
  const game = structuredClone(initial);
  const actor = game.activePlayer;
  const enemy = other(actor);
  game.status = "playing";
  game.flow = { kind: "ACTION", actor };
  game.decision = null;
  for (const [index, card] of Object.values(game.cards).entries()) {
    if (card.deckKind !== "main") continue;
    Object.assign(card, { name: names[index % 2], cardNo: "test-" + index, level: 1 + index % 6,
      attribute: 1 + index % 3, features: groups, printedKeywords: [], power: 3000, range: 2, effectText: "AUTO" });
  }
  const side = game.players[actor];
  const foe = game.players[enemy];
  const add = (owner: PlayerIndex, ids: string[], level: number, attribute = 1, power = 3000) => {
    const id = game.players[owner].deck.pop()!;
    Object.assign(game.cards[id], { level, attribute, power });
    ids.push(id);
    return id;
  };
  for (const seat of [actor, enemy]) {
    const p = game.players[seat];
    p.timeline.push(...p.rushDeck.splice(0, 4));
    for (const lv of [1, 1, 2, 3, 4, 5, 6]) add(seat, p.retreat, lv);
    for (const lv of [1, 2, 5]) add(seat, p.void, lv);
    add(seat, p.field.vanguard, seat === enemy ? 3 : 1, variant ? 2 : 3);
    add(seat, p.field.flankRight, 5, variant ? 2 : 1, 5500);
    if (seat === enemy && variant !== 2) add(seat, p.field.rear, 6, 2, 6000);
    if (variant !== 1) {
      add(seat, p.baseCards, 2, 3);
      add(seat, p.baseCards, 4, 1);
      add(seat, p.baseCovered, 1);
      add(seat, p.baseCovered, 3);
    }
    const host = p.field.vanguard[0];
    game.attachments[host] = [];
    add(seat, game.attachments[host], 1);
    add(seat, game.attachments[host], 2);
    p.hand.forEach((id, i) => Object.assign(game.cards[id], { level: i + 1, attribute: i % 3 + 1 }));
  }
  const host = side.field.vanguard[0];
  const sourceZone = zone === "field" ? variant ? side.field.rear : side.field.flankLeft
    : zone === "attachment" ? game.attachments[host] : zone === "base" ? side.baseCards
      : zone === "covered" ? side.baseCovered : zone === "retreat" ? side.retreat : zone === "void" ? side.void : side.hand;
  const original = characters.find(c => c.card_no === def.cardNo)!;
  const source = add(def.cardNo === "SP01-042" && zone === "base" ? enemy : actor, sourceZone, original.cost,
    original.attribute, Number(original.power));
  Object.assign(game.cards[source], { cardNo: original.card_no, definitionId: original.id, name: original.name,
    effectText: original.abilityKinds, features: original.feature_text?.split("/") ?? [], range: original.r ?? 1 });
  game.cards[source].printedKeywords = printedAbilitiesV2(original.abilityKinds ?? "");
  if (zone === "field" || zone === "base") add(actor, game.attachments[source] = [], def.cardNo === "SD01-001" ? 3 : 1);
  game.cards[host].name = names[0];
  game.cards[side.field.flankRight[0]].name = names[0];
  game.cards[side.hand[0]].hasEffectText = false;
  game.cards[side.hand[3]].attribute = 4;
  game.cards[side.retreat[0]].attribute = 2;
  game.cards[side.retreat[1]].name = "战争机器";
  game.cards[side.void[1]].name = names[0];
  game.cards[side.void[1]].level = 3;
  game.cards[foe.field.flankRight[0]].level = 2;
  if (variant) {
    game.cards[host].attribute = 1;
    Object.assign(game.cards[side.field.flankRight[0]], { level: 6, attribute: 3, power: 3000 });
  }
  if (variant === 2) {
    game.cards[host].attribute = 2;
    for (const id of side.baseCards) game.cards[id].name = names[0];
    add(enemy, foe.field.flankLeft, 1);
  }
  if (zone !== "covered" && def.cardNo.startsWith("SD06-")) {
    Object.assign(game.cards[side.retreat[0]], { attribute: 5, features: ["秘密内阁"] });
    game.cards[side.retreat[1]].features = ["黑暗教团"];
    game.cards[side.void[0]].features = ["秘密内阁"];
    const target = foe.field.vanguard[0];
    if (def.cardNo === "SD06-002" || def.cardNo === "SD06-003") {
      const from = variant ? "rear" : "flankLeft";
      [side.field.vanguard, side.field[from]] = [side.field[from], side.field.vanguard];
      if (def.cardNo === "SD06-002") game.modifiers.push({
        id: "wound", sourceCardId: target, targetCardId: target, type: "power", value: -500, duration: "turn",
      });
      else game.cards[target].range = 0;
    }
    if (def.cardNo === "SD06-018") game.cards[target].effectText = "ACTI";
  }
  if (zone !== "covered" && def.cardNo.startsWith("SD05-")) {
    Object.assign(game.cards[side.retreat[3]], { attribute: 6, level: 3 });
    Object.assign(game.cards[side.deck[0]], { attribute: 6, level: 3 });
    game.cards[side.retreat[0]].name = "海拉";
    game.cards[foe.field.vanguard[0]].level = 3;
  }
  if (zone !== "covered") switch (def.cardNo) {
    // Keep the full three-card branch under the conditional-operation contract.
    case "SD03-007": side.deck.push(side.baseCovered.pop()!); break;
    case "SD02-007":
      add(actor, side.retreat, 1);
      add(actor, side.retreat, 1);
      for (const id of side.retreat) game.cards[id].attribute = 2;
      break;
    case "PB01-002": game.usage.attackedTargetCardIdsThisTurn = Array(2).fill(foe.field.vanguard[0]); break;
    case "PB01-009":
      add(actor, side.baseCovered, 1);
      add(actor, side.baseCovered, 1);
      break;
    case "PB01-010": add(actor, side.baseCovered, 1); break;
    case "SP01-049": add(enemy, foe.field.flankLeft, 1); break;
    case "SP01-040": game.cards[foe.field.vanguard[0]].level = 1; break;
    case "SP01-058": [side.field.vanguard, side.field.flankLeft] = [side.field.flankLeft, side.field.vanguard]; break;
    case "BP01-039":
      add(actor, side.field.rear, 1);
      for (const id of Object.values(side.field).flat()) game.cards[id].attribute = 2;
      break;
    case "BP01-067":
      game.activePlayer = enemy;
      game.flow = { kind: "BATTLE_RESPONSE", actor: enemy, priority: actor };
      game.battle = { attackerId: foe.field.vanguard[0], target: { kind: "character", cardId: host }, priorityPlayer: actor,
        order: ["vanguard"], cursor: 0, attackedCardIds: [], consecutivePasses: 0, responseSummoned: [false, false] };
      break;
    case "BP01-091":
      for (const id of [...side.baseCards, ...Object.values(side.field).flat()]) game.cards[id].attribute = 4;
      break;
    case "BP01-093": game.cards[side.field.flankRight[0]].power = 3000; break;
  }
  const ctx = { game, actor, enemy, host, source, side, foe };
  if (def.cardNo.startsWith("BP02-")) setupBpFixture(def, ctx, zone);
  if (/^(PB|EB|LP)/.test(def.cardNo)) setupPbFixture(def, ctx, zone);
  return ctx;
}

// Construct individual examples of each timing without simulating an entire
// preceding turn. The collected candidate still follows the actual resolver.
function events({ game, source, host, actor, enemy }: ReturnType<typeof fixture>, type: GameEventV2["type"]) {
  const side = game.players[actor];
  const foe = game.players[enemy];
  const opponent = foe.field.vanguard[0];
  const ally = side.field.flankRight[0];
  const result: GameEventV2[] = [];
  const add = (event: GameEventV2) => result.push(event);
  for (const [seat, id] of [[actor, source], [actor, host], [actor, ally], [enemy, opponent], [enemy, foe.field.rear[0]], [enemy, foe.field.flankRight[0]]] as const) {
    if (!id) continue;
    const target = seat === actor ? opponent : host;
    const rear = foe.field.rear[0] ?? foe.field.flankRight[0];
    const field = game.players[seat].field;
    const location = game.players[seat].baseCards.includes(id) ? "base"
      : (Object.keys(field) as FieldZoneV2[]).find(zone => field[zone].includes(id)) ?? "vanguard";
    switch (type) {
      case "CHARACTER_SUMMONED": add({ type, actor: seat, cardId: id, destination: location, paymentCardIds: side.retreat.slice(0, 2), summonKind: "action" }); break;
      case "CHARACTER_PLACED":
        for (const placementKind of ["effect", "summon"] as const) add({ type, actor: seat, cardId: id, destination: location, placementKind });
        break;
      case "BATTLE_BASE_MOVED": add({ type, actor: seat, sourceCardId: source, cardId: id, from: location === "base" ? "rear" : "base", destination: location }); break;
      case "ATTACK_DECLARED":
        add({ type, actor: seat, attackerId: id, target: { kind: "character", cardId: target } });
        add({ type, actor: seat, attackerId: id, target: { kind: "character", cardId: seat === actor ? rear : source } });
        add({ type, actor: seat, attackerId: id, target: { kind: "breach", zone: "rear" } });
        break;
      case "CHARACTER_BATTLE_RESOLVED":
        if (side.retreat.length) add({ type, attackerId: opponent, targetId: side.retreat[0], winnerCardId: opponent,
          defeatedCardIds: [side.retreat[0]], tied: false });
        for (const winnerCardId of [id, target, null]) add({ type, attackerId: id, targetId: target, winnerCardId,
          defeatedCardIds: [id, target].filter(value => value !== winnerCardId), tied: !winnerCardId });
        break;
      case "CARD_VALUE_CHANGED":
        add({ type, sourceCardId: opponent, targetCardId: host, valueType: "power", delta: -500 });
        for (const delta of [-1000, 1000]) add({ type, sourceCardId: source, targetCardId: id, valueType: "power", delta });
        break;
      case "CARD_ATTACHED": add({ type, previousAttachmentCount: 2, cardId: id, hostCardId: id === source ? host : source, sourceCardId: source }); break;
      case "CARD_PLACED_FIELD_BY_EFFECT":
        for (const fromZone of ["retreat", "hand"] as const) add({ type, cardId: id, actor: seat, destination: "rear", fromZone, sourceCardId: source });
        break;
      case "CARDS_PLACED_IN_BASE":
        for (const face of ["down", "up"] as const) add({ type, actor: seat, cardIds: [id], face, sourceCardId: source });
        break;
      case "CARD_MOVED_TO_DECK_BOTTOM": add({ type, actor: seat, cardId: id }); break;
      case "TURN_STARTED":
      case "END_TRIGGERS_PROCESSED": add({ type, actor: seat }); break;
      case "BREACH_HIT": add({ type, attacker: seat, attackerCardId: id, defender: other(seat), rushCardId: game.players[seat].timeline[0] }); break;
      case "TURN_CARDS_DRAWN": add({ type, actor: seat, count: 2 }); add({ type, actor: seat, count: 1, sourceCardId: source, contextValue: 1 }); break;
      case "CARDS_DISCARDED":
        add({ type, sourceCardId: source, cardIds: side.retreat.slice(0, 3) });
        if (side.retreat.includes(source)) add({ type, sourceCardId: source, cardIds: [source] });
        add({ type, cardIds: [...new Set([id, ...side.retreat.slice(0, 1)])] });
        add({ type, sourceCardId: source, cardIds: [side.retreat[0]] });
        add({ type, sourceCardId: source, cardIds: side.retreat.slice(0, 2), contextValue: 3 });
        break;
      case "CARDS_RETREATED":
        add({ type, reason: "effect", cardIds: [id], fromFieldCardIds: [id], sourceCardId: source });
        add({ type, reason: "state", cardIds: [side.retreat[0]], fromFieldCardIds: [side.retreat[0]], sourceCardId: source, directTargetId: side.retreat[0] });
        if (side.retreat.length) add({ type, reason: "battle", cardIds: [side.retreat[0]], fromFieldCardIds: [side.retreat[0]], fromFieldZones: { [side.retreat[0]]: "rear" } });
        for (const reason of ["effect", "battle", "summon_payment", "state"] as const) add({ type, reason, cardIds: [id],
          fromFieldCardIds: [id], fromFieldZones: { [id]: "vanguard" }, followedAttachmentCardIds: [id], sourceCardId: source });
        break;
      case "CARDS_BANISHED":
        if (side.void.length) add({ type, cardIds: [side.void[0]], sourceCardId: source });
        add({ type, cardIds: side.void.slice(0, 3), sourceCardId: source });
        add({ type, cardIds: [...new Set([id, ...side.void.slice(0, 1)])], fromRetreatCardIds: [id], sourceCardId: source }); break;
      case "CARDS_RETURNED_TO_HAND": add({ type, sourceCardId: source, cardIds: [side.hand[0]] }); break;
      case "CARDS_REVEALED": add({ type, cards: game.players[seat].deck.slice(0, 3).map(instanceId => ({ instanceId,
        definitionId: game.cards[instanceId].definitionId })), sourceCardId: source }); break;
      default: throw new Error("Add event samples for " + type);
    }
  }
  return result;
}

function submit(state: GameStateV2, actor: PlayerIndex, command: GameCommandV2) {
  return executeAuthoritativeCommandV2(state, { actor, commandId: "probe-" + state.revision, expectedRevision: state.revision, command });
}

function sideHasSource({ side, source }: ReturnType<typeof fixture>) {
  return side.baseCards.includes(source) || Object.values(side.field).flat().includes(source);
}

// This manifest is also checked against English "If you/they do" clauses by
// scripts/audit_effect_text.mjs. The > suffix names a separately queued effect.
const conditionalChains: Record<string, string> = JSON.parse(readFileSync(new URL("./conditional-effects.json", import.meta.url), "utf8"));

function failStep(step: AtomicOperationV2): AtomicOperationV2 {
  // Inject a missing entity or invalid quantity at the execution boundary.
  // Keep the remaining plan identical so an ungated later operation is visible.
  switch (step.kind) {
    case "BANISH": case "RETREAT": case "DISCARD": case "RETURN_TO_HAND": case "MOVE_TO_HAND": case "REVEAL":
      return { ...step, cardIds: ["missing"] };
    case "ATTACH": return { ...step, hostCardId: step.cardId };
    case "SWAP_POSITIONS": return { ...step, cardIds: [step.cardIds[0], step.cardIds[0]] };
    case "ADD_MODIFIER": return { ...step, modifier: { ...step.modifier, targetCardId: "missing" } };
    case "FLIP_BASE_FACE_UP": case "MOVE_TO_DECK_BOTTOM":
    case "MOVE_TO_BASE": case "MOVE_BATTLE_BASE": case "COVER": case "DETACH": case "PLACE_FIELD":
      return { ...step, cardId: "missing" };
    case "DRAW": case "REVEAL_RANDOM_HAND": case "DISCARD_DECK_TOP": case "BANISH_DECK_TOP":
      return { ...step, count: 0 };
    default: throw new Error("Missing failure probe for " + step.kind);
  }
}

function checkConditional(def: EffectDefinitionV2, context: ReturnType<typeof fixture>, ids: string[], triggerEvent?: GameEventV2) {
  const plan = conditionalChains[def.cardNo + ":" + def.effectId];
  if (!plan) return;
  const { actor, source } = context;
  const game = structuredClone(context.game);
  const [expected, followUp] = plan.split(" > ");
  // Pick the affirmative branch of each optional follow-up and meet the
  // extra conditions (red pair, equal level, lethal modifier, etc.).
  const player = game.players[actor];
  if (def.cardNo === "BP02-012") player.deck.push(...player.hand.splice(0));
  if (def.cardNo === "SD01-005") for (const id of ids) game.cards[id].attribute = 1;
  if (def.cardNo === "SD02-011" && triggerEvent?.type === "CHARACTER_BATTLE_RESOLVED") {
    const lost = triggerEvent.defeatedCardIds.find(id => game.cards[id].owner === actor && game.cards[id].level <= 3)!;
    game.cards[ids[0]].level = game.cards[lost].level;
  }
  if (def.cardNo === "EB01-007") ids = [ids[0], player.hand[2], "zone:rear"];
  if (def.cardNo === "SP01-043") {
    game.cards[player.hand[1]].name = "宿敌";
    ids = [player.hand[1], player.hand[0], "zone:flankLeft"];
  }
  if (def.effectId === "symbiote-god-knull-arrival") ids = [ids[0], player.retreat[0]];
  if (def.cardNo === "SP01-038") game.cards[ids[0]].power = 1000;
  if (def.cardNo === "SP01-054" && triggerEvent?.type === "BATTLE_BASE_MOVED") game.cards[triggerEvent.cardId].power = 1000;
  if (def.cardNo === "SP01-062") {
    game.cards[ids[0]].level = 1;
    game.cards[player.hand[1]].hasEffectText = false;
    game.cards[player.hand[1]].level = 1;
  }
  if (def.validateTargets) expect(def.validateTargets(game, actor, source, ids, { triggerEvent })).toBeNull();
  const ops = def.buildOperations(game, actor, source, ids, { triggerEvent });
  const run = (steps: readonly AtomicOperationV2[]) => applyAtomicOperationsV2(game, steps, source);
  const next = (r: ReturnType<typeof run>) => collectTriggeredEffectsV2(r.state, r.events)
    .filter(t => t.sourceCardId === source && t.effectId === followUp);
  const resolved = run(ops);
  expect(ops.filter(op => op.kind !== "MARK_EFFECT_USED").map(op => op.kind).join(" ")).toBe(expected);
  expect(resolved.trace.filter(t => !t.succeeded)).toEqual([]);
  expect(resolved.trace).toHaveLength(ops.length);
  expect(validateStateInvariantsV2(resolved.state)).toEqual([]);
  if (followUp) {
    const queue = next(resolved);
    expect(queue.map(t => t.effectId)).toEqual([followUp]);
    const prepared = prepareTriggerResolutionV2(resolved.state, queue);
    let current = prepared.state;
    const events = [...prepared.events];
    // Finish the actual child decision on its parent's post-payment board.
    for (let i = 0; i < 2 && current.decision; i++) {
      const d = current.decision;
      const reply = (cardIds: string[]) => submit(current, d.actor, { type: "ANSWER_DECISION", decisionId: d.id, cardIds });
      const options = d.kind === "OPTIONAL_EFFECT" ? [["resolve"]]
        : [...selections(d.choices.length, Math.max(1, d.min), d.max)].map(indices => indices.map(k => d.choices[k]));
      let accepted: ReturnType<typeof reply> | undefined;
      for (const ids of options) {
        accepted = reply(ids);
        if (accepted.ok) break;
      }
      if (!accepted?.ok) throw new Error("No answer for " + followUp);
      current = accepted.state;
      events.push(...accepted.events);
    }
    expect(events.some(e => e.type === "EFFECT_PRESENTED" && e.effectId === followUp && e.sourceCardId === source)).toBe(true);
    expect(events.some(e => e.type === "EFFECT_RESOLVED" && e.effectInstanceId === queue[0].id)).toBe(true);
    expect(validateStateInvariantsV2(current)).toEqual([]);
  }
  // SP01-058 pays from both decks. Neither half alone grants range.
  // Once-per-turn usage may be consumed before a conditional first step.
  const firstStep = ops.findIndex(op => op.kind !== "MARK_EFFECT_USED");
  expect(firstStep).toBeGreaterThanOrEqual(0);
  for (const index of def.cardNo === "SP01-058" ? [0, 1] : [firstStep]) {
    const failed = run(ops.map((op, i) => i === index ? failStep(op) : op));
    expect(failed.trace[index].succeeded).toBe(false);
    expect(failed.trace.slice(index + 1).filter(t => t.succeeded || t.emittedEvents.length)).toEqual([]);
    const beforeFailure = run(ops.slice(0, index));
    expect(failed.events).toEqual(beforeFailure.events);
    expect(failed.state).toEqual(beforeFailure.state);
    if (followUp) expect(next(failed)).toEqual([]);
    expect(validateStateInvariantsV2(failed.state)).toEqual([]);
  }
}

// Run every successful fixture again with protection on opposing characters.
// The original trigger and context are retained, including continuation events.
function checkProtectedBoard(def: EffectDefinitionV2, context: ReturnType<typeof fixture>, event?: GameEventV2) {
  const { actor, enemy, source } = context;
  const board = structuredClone(context.game);
  const foe = board.players[enemy];
  const hosts = [...foe.baseCards, ...Object.values(foe.field).flat()];
  // Preserve continuous Lv adjustments (e.g. BP02-071/072) when sizing each guard.
  board.modifiers.push({ id: "probe-level", sourceCardId: source, targetCardId: source,
    type: "level", mode: "replace", value: 3, duration: "turn" });
  const count = effectiveValueV2(board, source, "level");
  const guarded = new Set<string>();
  for (const host of hosts) {
    const ids = board.attachments[host] ??= [];
    if (ids.length >= count || foe.deck.length <= count - ids.length) continue;
    while (ids.length < count) ids.push(foe.deck.pop()!);
    Object.assign(board.cards[ids[count - 1]], { cardNo: "BP02-083", level: 3, printedKeywords: [] });
    for (const id of [host, ...ids]) guarded.add(id);
  }
  expect(validateStateInvariantsV2(board)).toEqual([]);
  expect(guarded.size).toBeGreaterThan(0);
  expect(effectiveValueV2(board, source, "level")).toBe(count);
  const admission = def.activation && inspectActivationV2(board, actor, source, def.effectId);
  const targets = event ? collectTriggeredEffectsV2(board, [event])
    .find(t => t.sourceCardId === source && t.effectId === def.effectId)?.targeting
    : admission && admission.ok ? admission.targeting : null;
  if (targets && !def.referenceOnly) {
    expect(targets.choices.filter(id => guarded.has(id))).toEqual([]);
    const { choices, min, max } = targets;
    const possible = selections(choices.length, min, max);
    let ok = false;
    for (const indices of possible) {
      if (!def.validateTargets?.(board, actor, source, indices.map(i => choices[i]), { triggerEvent: event })) {
        ok = true;
        break;
      }
    }
    expect(ok, "protection left a decision without a valid answer").toBe(true);
  }
  const blocked = applyAtomicOperationsV2(board, [...guarded].map(cardId => ({ kind: "FORBID_ATTACK", cardId })), source);
  expect(blocked.trace.every(t => !t.succeeded)).toBe(true);
  expect(blocked.events).toEqual([]);
}

function probe(def: EffectDefinitionV2, context: ReturnType<typeof fixture>) {
  const { game, actor, enemy, source } = context;
  const activate = { type: "ACTIVATE_EFFECT", sourceCardId: source, effectId: def.effectId } as const;
  expect(inspectActivationV2(game, enemy, source, def.effectId).ok).toBe(false);
  if (def.trigger) {
    expect(inspectActivationV2(game, actor, source, def.effectId)).toMatchObject({ ok: false, code: "EFFECT_NOT_AVAILABLE" });
    expect(submit(game, actor, activate)).toMatchObject({ ok: false, code: game.flow.kind === "ACTION" && actor !== game.flow.actor ? "WRONG_ACTOR" : "EFFECT_NOT_AVAILABLE" });
  }
  if (def.activation === "action") {
    const response: GameStateV2 = { ...game, flow: { kind: "TURN_RESPONSE", actor, priority: actor },
      turnResponse: { priorityPlayer: actor, consecutivePasses: 0, responseSummoned: [false, false] } };
    expect(inspectActivationV2(response, actor, source, def.effectId).ok).toBe(false);
  }
  const withSuppression = () => {
    const suppressed = structuredClone(game);
    const inhibitor = suppressed.players[actor].deck.pop()!;
    suppressed.cards[inhibitor].cardNo = "SP01-067";
    (suppressed.attachments[source] ??= []).push(inhibitor);
    // These hosts disable the attached inhibitor itself. Exercise both directions.
    if (def.cardNo === "BP02-011" || def.cardNo === "BP02-044") {
      expect(isCardEffectSuppressedV2(suppressed, inhibitor)).toBe(true);
      expect(isCardEffectSuppressedV2(suppressed, source)).toBe(false);
      suppressed.usage.suppressedCardIds = [source];
    }
    expect(validateStateInvariantsV2(suppressed)).toEqual([]);
    return suppressed;
  };
  let state: GameStateV2;
  let emitted: GameEventV2[];
  let event: GameEventV2 | undefined;
  if (def.trigger) {
    const matching = (s: GameStateV2, e: GameEventV2[]) => collectTriggeredEffectsV2(s, e)
      .filter(item => item.effectId === def.effectId && item.sourceCardId === source);
    expect(matching(game, [{ type: "TURN_ENDED", actor, nextActor: enemy, turnNumber: 3 }])).toEqual([]);
    const extras = def.cardNo.startsWith("BP02-") ? bpEvents(def, context) : /^(PB|EB|LP)/.test(def.cardNo) ? pbEvents(def, context) : [];
    const queued = matching(game, [...extras, ...events(context, def.trigger)])[0];
    if (!queued) return;
    expect(queued.controller).toBe(actor);
    event = queued.triggerEvent!;
    if (def.usage === "turn_once") expect(matching(game, [event, event])).toHaveLength(1);
    if (sideHasSource(context)) expect(matching(withSuppression(), [event])).toEqual([]);
    const prepared = prepareTriggerResolutionV2(game, [queued]);
    state = prepared.state;
    emitted = prepared.events;
    if (def.optional) {
      if (state.decision?.kind !== "OPTIONAL_EFFECT") throw new Error("optional trigger absent");
      const decisionId = state.decision.id;
      const skip = submit(state, actor, { type: "ANSWER_DECISION", decisionId, cardIds: ["skip"] });
      expect(skip.ok && skip.state.usage).toEqual(game.usage);
      const resolved = submit(state, actor, { type: "ANSWER_DECISION", decisionId, cardIds: ["resolve"] });
      if (!resolved.ok) throw new Error(resolved.message);
      state = resolved.state;
      emitted = resolved.events;
    }
  } else {
    const admission = inspectActivationV2(game, actor, source, def.effectId);
    if (!admission.ok) return;
    if (sideHasSource(context)) expect(inspectActivationV2(withSuppression(), actor, source, def.effectId).ok).toBe(false);
    const result = submit(game, actor, activate);
    if (!result.ok) throw new Error(result.message);
    state = result.state;
    emitted = result.events;
  }
  expect(validateStateInvariantsV2(state)).toEqual([]);
  checkProtectedBoard(def, context, event);
  const decision = state.decision;
  const verify = (resolved: GameStateV2, log: GameEventV2[]) => {
    expect(log.some(e => e.type === "EFFECT_PRESENTED" && e.effectId === def.effectId && e.sourceCardId === source)).toBe(true);
    expect(log.some(e => e.type === "EFFECT_RESOLVED")).toBe(true);
    if (def.usage === "turn_once") {
      const repeat = { ...game, usage: { ...game.usage, effectUseKeysThisTurn: resolved.usage.effectUseKeysThisTurn } };
      if (event) expect(collectTriggeredEffectsV2(repeat, [event]).some(item => item.effectId === def.effectId && item.sourceCardId === source)).toBe(false);
      else expect(inspectActivationV2(repeat, actor, source, def.effectId).ok).toBe(false);
    }
  };
  if (!def.targeting) {
    checkConditional(def, context, [], event);
    verify(state, emitted);
    return true;
  }
  if (decision?.kind !== "EFFECT_TARGETS") return false;
  const chooser = def.targetingActor === "opponent" ? enemy : actor;
  expect(decision.actor).toBe(chooser);
  const view = projectBattleViewV2(state, chooser, "test");
  expect(projectBattleViewV2(state, other(chooser), "test").pendingDecision).toBeNull();
  const choices = view.pendingDecision!.choices;
  const answer = (cardIds: string[], seat = chooser) => submit(state, seat, {
    type: "ANSWER_DECISION", decisionId: decision.id, cardIds,
  });
  const count = Math.max(1, decision.min);
  expect(answer(choices.slice(0, count), other(chooser)).ok).toBe(false);
  expect(answer(["unlisted", ...choices.slice(1, count)])).toMatchObject({ ok: false, code: "CHOICE_NOT_AVAILABLE" });
  if (decision.max > 1) expect(answer([choices[0], ...choices.slice(0, Math.max(1, count - 1))])).toMatchObject({ ok: false, code: "DUPLICATE_CHOICE" });
  let invalidChecked = false;
  for (const indices of selections(choices.length, count, decision.max)) {
    const actual = indices.map(i => decision.choices[i]);
    const offered = indices.map(i => choices[i]);
    if (def.validateTargets?.(state, actor, source, actual, { triggerEvent: event })) {
      if (!invalidChecked) expect(answer(offered)).toMatchObject({ ok: false, code: "INVALID_TARGET" });
      invalidChecked = true;
      continue;
    }
    const result = answer(offered);
    if (!result.ok) throw new Error(result.message);
    expect(validateStateInvariantsV2(result.state)).toEqual([]);
    checkConditional(def, context, actual, event);
    verify(result.state, result.events);
    return true;
  }
  throw new Error("No valid target set: " + JSON.stringify(choices));
}

function* selections(size: number, min: number, max: number, path: number[] = []): Generator<number[]> {
  if (path.length >= min) yield path;
  if (path.length === max) return;
  for (let i = (path.at(-1) ?? -1) + 1; i < size; i++) yield* selections(size, min, max, [...path, i]);
}

// A non-empty menu may still be impossible to finish. Exercise states that
// remove one whole target group while leaving several legal-looking choices.
function checkBoundaries(def: EffectDefinitionV2, context: ReturnType<typeof fixture>) {
  const { game, actor, source } = context;
  const check = (board: GameStateV2, label: string) => {
    expect(validateStateInvariantsV2(board)).toEqual([]);
    const inspect = def.activation && inspectActivationV2(board, actor, source, def.effectId);
    const pending = def.trigger
      ? collectTriggeredEffectsV2(board, events({ ...context, game: board }, def.trigger))
        .filter(item => item.sourceCardId === source && item.effectId === def.effectId && item.targeting)
      : inspect && inspect.ok ? [{ targeting: inspect.targeting, triggerEvent: undefined }] : [];
    for (const { targeting, triggerEvent } of pending) {
      if (!targeting || !def.validateTargets) continue;
      const { choices, min, max } = targeting;
      const options = selections(choices.length, min, max);
      let valid = false;
      for (const indices of options) {
        const selection = indices.map(i => choices[i]);
        if (!def.validateTargets(board, actor, source, selection, { triggerEvent })) {
          valid = true;
          break;
        }
      }
      if (!valid) throw new Error(label + " emitted an impossible decision: " + JSON.stringify(choices));
    }
  };
  const full = structuredClone(game);
  for (const p of full.players) {
    for (const ids of Object.values(p.field)) if (!ids.length) ids.push(p.deck.pop()!);
    while (p.baseCovered.length + p.baseCards.length < 6) p.baseCovered.push(p.deck.pop()!);
  }
  check(full, "full");
  const sparse = structuredClone(game);
  for (const p of sparse.players) {
    for (const ids of [p.hand, p.baseCovered, p.retreat, p.void]) {
      p.deck.push(...ids.filter(id => id !== source));
      ids.splice(0, ids.length, ...ids.filter(id => id === source));
    }
    for (const id of [...p.baseCards, ...Object.values(p.field).flat()]) {
      sparse.usage.movementBlockedCardIds.push(id);
    }
  }
  check(sparse, "sparse");
}

describe("V2 impact card cross-check", () => {
  const impacts = cards.filter(c => c.card_type === 2);
  it.each(impacts)("$id scores only for the attacker and ends the game on point nine", print => {
    expect((print.effect ?? "").trim()).toMatch(/^-?$/);
    const side = { ...player, rushDeck: Array(9).fill(print.id) };
    const game = createGameV2({ matchId: "impact", seed: print.id, cardDefinitions: cards, players: [side, side] });
    const actor = game.activePlayer;
    const foe = other(actor);
    const own = game.players[actor];
    const attackerId = own.hand.shift()!;
    Object.assign(game.cards[attackerId], { cardNo: "neutral", range: 3, power: 3000, printedKeywords: [] });
    own.field.vanguard.push(attackerId);
    own.timeline.push(...own.rushDeck.splice(0, 8));
    const point = own.rushDeck[0];
    expect(game.cards[point].definitionId).toBe(print.id);
    game.status = "playing";
    game.turnNumber = 3;
    game.decision = null;
    game.flow = { kind: "BATTLE_RESPONSE", actor, priority: actor };
    game.battle = { order: ["vanguard"], cursor: 0, attackerId, target: { kind: "breach", zone: "vanguard" },
      priorityPlayer: actor, attackedCardIds: [attackerId], consecutivePasses: 1, responseSummoned: [false, false] };
    const result = submit(game, actor, { type: "PASS_PRIORITY" });
    if (!result.ok) throw new Error(result.message);
    expect(result.state.players[actor].timeline).toEqual([...own.timeline, point]);
    expect(result.state.players[foe].timeline).toEqual([]);
    expect(result.state.winner).toBe(actor);
    expect(result.events.filter(e => e.type === "GAME_WON")).toEqual([{ type: "GAME_WON", winner: actor, reason: "timeline" }]);
    expect(validateStateInvariantsV2(result.state)).toEqual([]);
  });
});

describe("V2 registry adversarial", () => {
  const path = new URL("../../../../../contracts/observed-atoms.v1.json", import.meta.url);
  const generate = process.env.HRA_WRITE_ATOMS === "1";
  const observed: Record<string, string[]> = {};
  const baseline = generate ? null : JSON.parse(readFileSync(path, "utf8"));
  afterEach(() => { vi.restoreAllMocks(); });
  afterAll(() => {
    if (generate && Object.keys(observed).length === definitions.length) {
      writeFileSync(path, JSON.stringify(Object.fromEntries(Object.entries(observed).sort()), null, 2) + "\n");
    }
  });
  it("covers the entire registered set", () => {
    const identities = new Set(definitions.map(def => def.cardNo + ":" + def.effectId));
    // The two former SP01-065 swaps belonged only to SP01-064.
    expect(Object.keys(conditionalChains)).toHaveLength(252);
    expect(conditionalChains["EB01-014:web-reinforce"]).toBe("BANISH > web-reinforce-place");
    expect(Object.keys(conditionalChains).filter(id => !identities.has(id))).toEqual([]);
    expect(definitions.length).toBeGreaterThanOrEqual(482);
    expect(definitions.filter(d => d.targeting).length).toBeGreaterThanOrEqual(201);
    expect(definitions.find(d => d.cardNo === "BP01-112")?.targeting).toBeUndefined();
  });

  it.each(definitions)("$cardNo $effectId rejects invalid access and resolves from a legal prompt", def => {
    const operations = vi.spyOn(def, "buildOperations");
    const blocked = fixture(def, "covered");
    expect(inspectActivationV2(blocked.game, blocked.actor, blocked.source, def.effectId).ok).toBe(false);
    if (def.trigger) expect(collectTriggeredEffectsV2(blocked.game, events(blocked, def.trigger))).toEqual([]);
    for (const zone of def.sourceZones!) {
      for (const variant of [0, 1, 2]) {
        const context = fixture(def, zone, variant);
        expect(validateStateInvariantsV2(context.game)).toEqual([]);
        if (probe(def, context)) {
          const key = def.cardNo + ":" + def.effectId;
          const kinds = operations.mock.results.flatMap(result =>
            result.type === "return" ? result.value.map(op => op.kind) : []);
          observed[key] = [...new Set(kinds)].sort();
          if (!generate) expect(observed[key]).toEqual(baseline[key]);
          if (def.validateTargets) checkBoundaries(def, context);
          return;
        }
      }
    }
    throw new Error("No legal resolution reached");
  });
});
