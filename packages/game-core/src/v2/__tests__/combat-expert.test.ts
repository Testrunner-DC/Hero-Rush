import { expect, it } from "vitest";
import { effectiveValueV2, executeAuthoritativeCommandV2, projectBattleViewV2, validateStateInvariantsV2, type GameCommandV2, type GameStateV2 } from "../index";
import { fixture } from "./expansionFixture";

function submit(state: GameStateV2, command: GameCommandV2) {
  const actor = state.decision?.actor
    ?? (state.flow.kind === "BATTLE_RESPONSE" || state.flow.kind === "TURN_RESPONSE" ? state.flow.priority : state.activePlayer);
  return executeAuthoritativeCommandV2(state, { actor, expectedRevision: state.revision, commandId: "combat-" + state.revision, command });
}

function step(state: GameStateV2, command: GameCommandV2) {
  const result = submit(state, command);
  if (!result.ok) throw Error(command.type + ": " + result.message);
  expect(validateStateInvariantsV2(result.state)).toEqual([]);
  return result.state;
}

function start(state: GameStateV2) {
  if (state.turnNumber === 1) state.turnNumber = 3;
  const field = state.players[state.activePlayer].field;
  return step(step(state, { type: "END_ACTION_PHASE" }), {
    type: "SUBMIT_BATTLE_LAYOUT",
    layout: { vanguard: field.vanguard[0] ?? null, flankLeft: field.flankLeft[0] ?? null,
      flankRight: field.flankRight[0] ?? null, rear: field.rear[0] ?? null },
  });
}

function passBoth(s: GameStateV2) {
  return step(step(s, { type: "PASS_PRIORITY" }), { type: "PASS_PRIORITY" });
}

function answer(s: GameStateV2, cardId: string) {
  return step(s, { type: "ANSWER_DECISION", decisionId: s.decision!.id, cardIds: [cardId] });
}

it("301.50 BP01-094 counts a character that declined its opportunity at turn end", () => {
  const { state, own, foe, putPrinted } = fixture();
  putPrinted(own.baseCards, "BP01-094");
  const attackerId = putPrinted(own.field.vanguard, "SD03-014");
  const target = putPrinted(foe.baseCards, "SD02-005", foe);
  const end = passBoth(step(start(state), { type: "PASS_ATTACK_OPPORTUNITY", attackerId }));
  expect(end.decision?.kind).toBe("OPTIONAL_EFFECT");
  expect(answer(end, "resolve").decision?.choices).toContain(target);
});

it.each([true, false])("301.50 BP01-093 checks a declaration, not spent opportunities (pass=%s)", (pass) => {
  const { state, own, putPrinted } = fixture();
  const left = putPrinted(own.field.flankLeft, "SD03-014");
  const right = putPrinted(own.field.flankRight, "BP01-093");
  const chosen = step(start(state), { type: "CHOOSE_FLANK_ATTACKER", zone: "flankLeft" });
  const next = pass ? step(chosen, { type: "PASS_ATTACK_OPPORTUNITY", attackerId: left })
    : passBoth(step(chosen, { type: "DECLARE_ATTACK", attackerId: left, target: { kind: "breach", zone: "vanguard" } }));
  const attack = step(next, { type: "DECLARE_ATTACK", attackerId: right, target: { kind: "breach", zone: "vanguard" } });
  if (pass) {
    expect(attack.decision?.choices).toEqual([left]);
    expect(effectiveValueV2(answer(attack, left), right, "power")).toBe(5000);
  } else {
    expect(attack.decision).toBeNull();
    expect(effectiveValueV2(attack, right, "power")).toBe(3500);
  }
});

it.each([true, false])("301.51 PB01-002 recognizes a prior target (intercept=%s)", (intercept) => {
  const { state, own, foe, actor, putPrinted } = fixture();
  const first = putPrinted(own.field.vanguard, "SD03-014");
  const second = putPrinted(own.field.flankLeft, "PB01-002");
  const cardId = putPrinted(foe.field.vanguard, "SD04-004", foe);
  const attack = step(start(state), { type: "DECLARE_ATTACK", attackerId: first,
    target: intercept ? { kind: "breach", zone: "flankLeft" } : { kind: "character", cardId } });
  const next = passBoth(intercept ? step(attack, { type: "ACTIVATE_KEYWORD", sourceCardId: cardId, keyword: "intercept" }) : attack);
  const finish = step(next, { type: "DECLARE_ATTACK", attackerId: second, target: { kind: "character", cardId } });
  expect(finish.players[actor === 0 ? 1 : 0].retreat).toContain(cardId);
});

it("303.2.a.4.6 skips a rear R1 without legal attack targets", () => {
  const { state, own, putPrinted } = fixture();
  putPrinted(own.field.rear, "SD02-011");
  expect(start(state).flow.kind).toEqual("TURN_RESPONSE");
});

it("303.2.a.4.9 skips ordering if only one flank can attack", () => {
  const { state, own, putPrinted } = fixture();
  putPrinted(own.field.flankLeft, "SD02-011");
  const attackerId = putPrinted(own.field.flankRight, "SD03-014");
  expect(start(state).flow).toMatchObject({ kind: "BATTLE_ATTACK", zone: "flankRight", attackerId });
});

it.each([true, false])("305.3 Combo only counts actual attacks but spends both opportunities (first attack=%s)", attack => {
  const { state, actor, own, putPrinted } = fixture();
  const attackerId = putPrinted(own.field.vanguard, "BP02-067");
  const first = start(state);
  const skip = { type: "PASS_ATTACK_OPPORTUNITY", attackerId } as const;
  const second = attack ? passBoth(step(first, { type: "DECLARE_ATTACK", attackerId, target: { kind: "breach", zone: "vanguard" } }))
    : step(first, skip);
  expect(second.flow).toMatchObject({ kind: "BATTLE_ATTACK", attackerId });
  expect(projectBattleViewV2(second, actor, "expert").players[actor].exhaustedCardIds).toEqual([]);
  const end = step(second, skip);
  expect(end.flow.kind).toBe("TURN_RESPONSE");
  const opponentTurn = passBoth(end);
  for (const snapshot of [end, opponentTurn]) {
    for (const viewer of [0, 1] as const) {
      const player = projectBattleViewV2(snapshot, viewer, "expert").players[actor];
      expect(player.exhaustedCardIds).toEqual([attackerId]);
      expect(player.attackedCardIds).toEqual(attack ? [attackerId] : []);
    }
  }
  const nextTurn = passBoth(start(opponentTurn));
  expect(nextTurn.activePlayer).toBe(actor);
  const reset = projectBattleViewV2(nextTurn, actor, "expert").players[actor];
  expect(reset.exhaustedCardIds).toEqual([]);
  expect(reset.attackedCardIds).toEqual([]);
});

it("303.2.a.4.3.2.3.1.1 limits counter summons in the battle phase", () => {
  const { state, own, foe, putPrinted, actor } = fixture();
  const first = putPrinted(own.field.vanguard, "SD03-014");
  const second = putPrinted(own.field.flankLeft, "SD03-014");
  const mine = putPrinted(own.hand, "SD03-014");
  const one = putPrinted(foe.hand, "SD03-014", foe);
  const two = putPrinted(foe.hand, "SD03-014", foe);
  const attack = step(start(state), { type: "DECLARE_ATTACK", attackerId: first, target: { kind: "breach", zone: "vanguard" } });
  const response = step(attack, { type: "SUMMON_CHARACTER", cardId: one, destination: "rear" });
  const both = step(response, { type: "SUMMON_CHARACTER", cardId: mine, destination: "base" });
  expect(both.players[actor].baseCards).toEqual([mine]);
  const next = passBoth(both);
  const last = step(next, { type: "DECLARE_ATTACK", attackerId: second, target: { kind: "breach", zone: "vanguard" } });
  expect(submit(last, { type: "SUMMON_CHARACTER", cardId: two, destination: "flankLeft" })).toMatchObject({ ok: false, code: "LIMIT_REACHED" });
  const separate = passBoth(last);
  expect(separate.flow.kind).toBe("TURN_RESPONSE");
  const fresh = step(separate, { type: "SUMMON_CHARACTER", cardId: two, destination: "flankLeft" });
  expect(fresh.players[actor === 0 ? 1 : 0].field.flankLeft).toEqual([two]);
});

it("303.2.a.4.3.2.2 reselecting a target does not refresh a counter summon or block intercept", () => {
  const { state, own, foe, putPrinted } = fixture();
  const attackerId = putPrinted(own.field.vanguard, "SD03-014");
  const interceptor = putPrinted(foe.field.flankLeft, "SD04-004", foe);
  const cardId = putPrinted(foe.hand, "SD03-014", foe);
  const extra = putPrinted(foe.hand, "SD03-014", foe);
  const attack = step(start(state), { type: "DECLARE_ATTACK", attackerId, target: { kind: "breach", zone: "vanguard" } });
  const response = step(attack, { type: "SUMMON_CHARACTER", cardId, destination: "vanguard" });
  const reselect = passBoth(response);
  expect(reselect.flow.kind).toBe("BATTLE_TARGET");
  const redirected = step(reselect, { type: "DECLARE_ATTACK", attackerId, target: { kind: "character", cardId } });
  expect(submit(redirected, { type: "SUMMON_CHARACTER", cardId: extra, destination: "rear" })).toMatchObject({ ok: false, code: "LIMIT_REACHED" });
  const intercepted = step(redirected, { type: "ACTIVATE_KEYWORD", sourceCardId: interceptor, keyword: "intercept" });
  expect(intercepted.battle?.target).toEqual({ kind: "character", cardId: interceptor });
  expect(intercepted.usage.attackedTargetCardIdsThisTurn).toEqual([cardId, interceptor]);
});

it("304.1.g a tie gives each player's SD02-011 a decision, active first", () => {
  const { state, own, foe, actor, putPrinted } = fixture();
  const enemy = actor === 0 ? 1 : 0;
  const attackerId = putPrinted(own.field.vanguard, "SD03-014");
  const cardId = putPrinted(foe.field.vanguard, "SD03-014", foe);
  putPrinted(own.field.rear, "SD02-011");
  putPrinted(foe.field.rear, "SD02-011", foe);
  const left = putPrinted(own.baseCovered, "SD03-014");
  const right = putPrinted(foe.baseCovered, "SD03-014", foe);
  const first = passBoth(step(start(state), { type: "DECLARE_ATTACK", attackerId, target: { kind: "character", cardId } }));
  expect(first.decision).toMatchObject({ actor, choices: [left] });
  const second = answer(first, left);
  expect(second.decision).toMatchObject({ actor: enemy, choices: [right] });
  const end = answer(second, right);
  expect(end.players[actor].baseCards).toEqual([left]);
  expect(end.players[enemy].baseCards).toEqual([right]);
  expect(end.players[actor].retreat).toEqual([attackerId]);
  expect(end.players[enemy].retreat).toEqual([cardId]);
  expect(end.decision).toBeNull();
});
