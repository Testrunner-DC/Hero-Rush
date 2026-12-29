import { expect, it } from "vitest";
import {
  executeAuthoritativeCommandV2, projectBattleViewV2, registerEffectV2, validateStateInvariantsV2,
  type GameCommandV2, type GameStateV2,
} from "../index";
import { fixture } from "./expansionFixture";

function step(game: GameStateV2, command: GameCommandV2) {
  const actor = game.decision?.actor ?? (game.flow.kind === "BATTLE_RESPONSE" ? game.flow.priority : game.activePlayer);
  const result = executeAuthoritativeCommandV2(game, {
    actor, command, expectedRevision: game.revision, commandId: "foundation-" + game.revision,
  });
  if (!result.ok) throw Error(result.message);
  expect(validateStateInvariantsV2(result.state)).toEqual([]);
  return result;
}

function start(game: GameStateV2) {
  game.turnNumber = 3;
  const field = game.players[game.activePlayer].field;
  const adjust = step(game, { type: "END_ACTION_PHASE" });
  return step(adjust.state, { type: "SUBMIT_BATTLE_LAYOUT", layout: {
    vanguard: field.vanguard[0] ?? null, flankLeft: field.flankLeft[0] ?? null,
    flankRight: field.flankRight[0] ?? null, rear: field.rear[0] ?? null,
  } }).state;
}

const pass = { type: "PASS_PRIORITY" } as const;
const breach = { kind: "breach", zone: "vanguard" } as const;

it.each(["flankLeft", "flankRight"] as const)("303.2.a.4.10 rear responses cannot reopen %s", destination => {
  const { state, actor, own, put, putPrinted } = fixture();
  const attackerId = put(own.field.rear);
  const cardId = putPrinted(own.hand, "SD03-014");
  const declared = step(start(state), { type: "DECLARE_ATTACK", attackerId, target: breach });
  const response = step(step(declared.state, pass).state, { type: "SUMMON_CHARACTER", cardId, destination });
  const end = step(step(response.state, pass).state, pass);
  expect(end.state.players[actor].field[destination]).toEqual([cardId]);
  expect(end.state.players[actor].timeline).toHaveLength(1);
  expect(end.state.flow.kind).toBe("TURN_RESPONSE");
});

it("303.2.a.4.3.1.6 an attack trigger retires the original target before either side can respond", () => {
  const { state, actor, own, foe, put } = fixture();
  const attackerId = put(own.field.vanguard, "foundation-strike");
  const cardId = put(foe.field.vanguard, "target", foe);
  registerEffectV2({
    cardNo: "foundation-strike", effectId: "retire", sourceZones: ["field"], trigger: "ATTACK_DECLARED",
    eventFilter: (_s, _a, _id, { triggerEvent: e }) => e?.type === "ATTACK_DECLARED" && e.target.kind === "character",
    buildOperations: () => [{ kind: "RETREAT", cardIds: [cardId] }],
  });
  const result = step(start(state), { type: "DECLARE_ATTACK", attackerId, target: { kind: "character", cardId } });
  expect(result.events.map(e => e.type)).toContain("CARDS_RETREATED");
  expect(result.state.flow.kind).toBe("BATTLE_TARGET");
  expect(projectBattleViewV2(result.state, actor === 0 ? 1 : 0, result.stateHash).availableActions).toEqual([]);
  const reselect = step(result.state, { type: "DECLARE_ATTACK", attackerId, target: breach });
  expect(reselect.state.battle?.attackedCardIds).toEqual([attackerId]);
  expect(reselect.state.flow).toEqual({ kind: "BATTLE_RESPONSE", actor, priority: actor === 0 ? 1 : 0 });
});

it.each([true, false])("303.2.a.4.3.1.3 wait for nested triggers before checking range (recover=%s)", recover => {
  const { state, actor, own, put } = fixture();
  const attackerId = put(own.field.vanguard, "foundation-range");
  registerEffectV2({
    cardNo: "foundation-range", effectId: "disable", sourceZones: ["field"], trigger: "ATTACK_DECLARED",
    buildOperations: () => [{ kind: "ADD_MODIFIER", modifier: { id: "range-zero", sourceCardId: attackerId,
      targetCardId: attackerId, type: "range", mode: "replace", value: 0, duration: "turn" } }],
  });
  registerEffectV2({
    cardNo: "foundation-range", effectId: "recover", sourceZones: ["field"], trigger: "CARD_VALUE_CHANGED", optional: true,
    eventFilter: s => s.modifiers.some(m => m.id === "range-zero"),
    buildOperations: () => [{ kind: "REMOVE_MODIFIER", modifierId: "range-zero" }],
  });
  const pending = step(start(state), { type: "DECLARE_ATTACK", attackerId, target: breach });
  expect(pending.state.decision?.kind).toBe("OPTIONAL_EFFECT");
  expect(pending.events.some(e => e.type === "ATTACK_TARGET_INVALIDATED")).toBe(false);
  const answer = step(pending.state, { type: "ANSWER_DECISION", decisionId: pending.state.decision!.id,
    cardIds: [recover ? "resolve" : "skip"] });
  expect(answer.state.flow.kind).toBe(recover ? "BATTLE_RESPONSE" : "TURN_RESPONSE");
  expect(answer.events.some(e => e.type === "ATTACK_TARGET_INVALIDATED")).toBe(!recover);
  expect(answer.state.players[actor].timeline).toHaveLength(0);
});
