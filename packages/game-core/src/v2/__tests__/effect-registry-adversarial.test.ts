import { fixture, cards, player, other, events, triggerSamples } from "./registryFixture";
import { readFileSync, writeFileSync } from "node:fs";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import {
  collectTriggeredEffectsV2, createGameV2, executeAuthoritativeCommandV2, implementedEffectDefinitionsV2,
  prepareTriggerResolutionV2, projectBattleViewV2, validateStateInvariantsV2,
  type EffectDefinitionV2, type GameCommandV2, type GameEventV2, type GameStateV2, type PlayerIndex,
} from "../index";
import { applyAtomicOperationsV2 } from "../effects/atomicOps";
import type { AtomicOperationV2 } from "../model";
import { isCardEffectSuppressedV2 } from "../effects/suppression";
import { effectiveValueV2 } from "../effects/effectiveValues";
import { inspectActivationV2 } from "../effects/activation";

const definitions = implementedEffectDefinitionsV2();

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
    const queued = matching(game, triggerSamples(def, context))[0];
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
