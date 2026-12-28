import { describe, expect, it } from "vitest";
import type { Card } from "../../types/card";
import {
  advanceAutomaticFlowV2, applyAtomicOperationsV2, createGameV2, effectiveValueV2, executeAuthoritativeCommandV2, executeCommandV2,
  projectBattleViewV2, validateStateInvariantsV2,
  type AtomicOperationV2, type GameCommandV2, type GameStateV2,
} from "../index";

function fixture() {
  const mainDeck = Array.from({ length: 50 }, (_, i) => "main-" + i);
  const rushDeck = Array.from({ length: 9 }, (_, i) => "rush-" + i);
  const cardDefinitions = [...mainDeck, ...rushDeck].map((id, i): Card => ({
    id, card_no: id, name: id, card_type: i < 50 ? 1 : 2, card_type_name: "Test", cost: 1, cost_name: "Lv1",
    attribute: 1, attribute_name: "Test", attribute_color: "#333", pp_value: null, dp_value: null,
    power: i < 50 ? "2000" : null, signal_color: null, signal_color_text: null, feature: null, feature_text: null,
    effect: "", package: "TEST", package_short: "T", rarity: 1, rarity_code: "C", rarity_cn: "普通",
    rarity_color: "#000", image_url: "", r: 2,
  }));
  const state = createGameV2({
    matchId: "swap", seed: "field-state", cardDefinitions,
    players: [{ name: "A", mainDeck, rushDeck }, { name: "B", mainDeck, rushDeck }],
  });
  state.status = "playing";
  state.decision = null;
  state.turnNumber = 2;
  state.activePlayer = 0;
  state.flow = { kind: "ACTION", actor: 0 };
  const [own, rival] = state.players;
  const [a, b] = own.hand.splice(0, 2);
  const [x, y] = rival.hand.splice(0, 2);
  own.field.vanguard.push(a);
  own.field.rear.push(b);
  rival.field.vanguard.push(x);
  rival.baseCards.push(y);
  return { state, own, rival, a, b, x, y };
}

function responding({ state, a, x }: ReturnType<typeof fixture>) {
  state.flow = { kind: "BATTLE_RESPONSE", actor: 0, priority: 1 };
  state.battle = {
    order: ["vanguard", "flankLeft", "flankRight", "rear"], cursor: 0, attackerId: a,
    target: { kind: "character", cardId: x }, attackedCardIds: [a],
    priorityPlayer: 1, consecutivePasses: 0, responseSummoned: [false, false],
  };
  state.usage.attackedCardIdsByPlayer = [[a], []];
  state.usage.attackedTargetCardIdsThisTurn = [x, x];
}

function submit(state: GameStateV2, command: GameCommandV2) {
  const actor = state.flow.kind === "BATTLE_RESPONSE" ? state.flow.priority : state.activePlayer;
  const result = executeCommandV2(state, { actor, command, commandId: "step-" + state.revision, expectedRevision: state.revision });
  if (!result.ok) throw Error(result.message);
  expect(validateStateInvariantsV2(result.state)).toEqual([]);
  return result;
}

function passBoth(state: GameStateV2) {
  const pass = { type: "PASS_PRIORITY" } as const;
  return submit(submit(state, pass).state, pass);
}

function augment(state: GameStateV2, id: string, source: string) {
  state.modifiers.push(
    { id: "replace", sourceCardId: id, targetCardId: id, type: "range", mode: "replace", value: 5, duration: "turn" },
    { id: "delta", sourceCardId: source, targetCardId: id, type: "level", value: 3, duration: "permanent" },
  );
  state.keywordGrants.push({ id: "grant", sourceCardId: source, targetCardId: id, keyword: "combo", duration: "turn" });
  state.effectCopies.push({ id: "copy", sourceCardId: id, targetCardId: id, copiedCardNo: state.cards[source].cardNo, copiedFromCardId: source, duration: "turn" });
  state.usage.movedCardIds = [id];
  state.usage.enteredThisTurn = [id];
  state.usage.characterOnlyAdditionalAttackCardIds = [id];
  state.usage.summonPaymentBlockedCardIds = [id];
  state.usage.attackBlockedCardIds = [id];
  state.usage.effectUseKeysThisTurn = [id + ":used"];
  state.usage.interceptUsedCardIds = [id];
}

describe("301.18 / 301.54 field state", () => {
  it("swaps both battle roles, attack counts, attachments and applied results, preserving the actual sources and history", () => {
    const start = fixture();
    const { state, own, rival, a, b, x, y } = start;
    responding(start);
    const [follower, second] = own.hand.splice(0, 2);
    const [other] = rival.hand.splice(0, 1);
    state.attachments = { [a]: [follower, second], [b]: [other] };
    state.battle!.attackedCardIds = [a, b, a];
    augment(state, a, x);
    state.modifiers.push({ id: "reverse", sourceCardId: b, targetCardId: b, type: "power", value: -500, duration: "turn" });
    const old = structuredClone(state);
    const { state: next, events } = applyAtomicOperationsV2(state, [
      { kind: "SWAP_POSITIONS", cardIds: [a, b] },
      { kind: "SWAP_POSITIONS", cardIds: [y, x] },
    ]);
    expect(state).toEqual(old);
    expect(next.battle).toMatchObject({ attackerId: b, target: { kind: "character", cardId: y }, attackedCardIds: [b, a, b] });
    expect(next.usage).toMatchObject({
      attackedCardIdsByPlayer: [[a], []], attackedTargetCardIdsThisTurn: [x, x],
      effectUseKeysThisTurn: [a + ":used"], interceptUsedCardIds: [a],
      movedCardIds: [b], enteredThisTurn: [b], characterOnlyAdditionalAttackCardIds: [b],
      attackBlockedCardIds: [b], summonPaymentBlockedCardIds: [b],
    });
    expect(next.attachments).toEqual({ [b]: [follower, second], [a]: [other] });
    expect(next.modifiers.map(m => [m.sourceCardId, m.targetCardId])).toEqual([[a, b], [x, b], [b, a]]);
    expect(next.keywordGrants[0].targetCardId).toBe(b);
    expect(next.effectCopies[0]).toMatchObject({ sourceCardId: a, targetCardId: b, copiedFromCardId: x });
    expect(effectiveValueV2(next, b, "range")).toBe(5);
    expect(effectiveValueV2(next, b, "level")).toBe(4);
    expect(effectiveValueV2(next, a, "power")).toBe(1500);
    expect(events.some(event => event.type === "CHARACTER_PLACED")).toBe(false);
    expect(validateStateInvariantsV2(next)).toEqual([]);
  });

  it.each(["hand", "retreat"] as const)("keeps followers on the field when a character replaces one from %s", origin => {
    const start = fixture();
    const { state, own, a, b } = start;
    responding(start);
    const [first, last] = own.hand.splice(0, 2);
    const incoming = own.hand[0];
    if (origin === "retreat") own.retreat.push(own.hand.shift()!);
    state.attachments[a] = [first, last];
    augment(state, a, b);
    const { state: next, events } = applyAtomicOperationsV2(state, [{ kind: "SWAP_POSITIONS", cardIds: [incoming, a] }]);
    expect(next.attachments).toEqual({ [incoming]: [first, last] });
    expect(next.players[0][origin]).toContain(a);
    expect(next.players[0][origin]).not.toContain(first);
    expect(next.battle).toMatchObject({ attackerId: incoming, attackedCardIds: [incoming] });
    expect(next.usage.movedCardIds).toEqual([incoming]);
    expect(next.usage.enteredThisTurn).toEqual([incoming]);
    expect(next.modifiers.every(m => m.targetCardId === incoming)).toBe(true);
    expect(events[0]).toMatchObject({ type: origin === "hand" ? "CARDS_RETURNED_TO_HAND" : "CARDS_RETREATED", cardIds: [a] });
    expect(events).toContainEqual(expect.objectContaining({ type: "CHARACTER_PLACED", cardId: incoming }));
    expect(validateStateInvariantsV2(next)).toEqual([]);
  });

  it("exchanges host and attachment at the same depth and restores the exact state on reversal", () => {
    const { state, own, a, b } = fixture();
    const [first, middle, last] = own.hand.splice(0, 3);
    state.attachments[a] = [first, middle, last];
    augment(state, a, b);
    const op = { kind: "SWAP_POSITIONS", cardIds: [middle, a] } as AtomicOperationV2;
    const next = applyAtomicOperationsV2(state, [op]).state;
    expect(next.attachments).toEqual({ [middle]: [first, a, last] });
    expect(next.usage.movedCardIds).toEqual([middle]);
    expect(next.keywordGrants[0].targetCardId).toBe(middle);
    expect(applyAtomicOperationsV2(next, [op]).state).toEqual(state);
  });

  it("rejects an illegal UNIQUE replacement atomically, but permits replacing the only same-name card", () => {
    const { state, own, a, b } = fixture();
    const incoming = own.hand[0];
    state.cards[incoming].name = state.cards[b].name;
    state.cards[incoming].printedKeywords = ["unique"];
    const denied = applyAtomicOperationsV2(state, [
      { kind: "SWAP_POSITIONS", cardIds: [a, incoming] },
      { kind: "DRAW", actor: 0, count: 1, requiresPreviousSuccess: true },
    ]);
    expect(denied.trace.map(step => step.succeeded)).toEqual([false, false]);
    expect(denied.trace[0].validationIssues).toEqual([expect.stringContaining("唯一")]);
    expect(denied.state).toEqual(state);
    expect(denied.events).toEqual([]);
    expect(applyAtomicOperationsV2(state, [{ kind: "SWAP_POSITIONS", cardIds: [b, incoming] }]).state.players[0].field.rear).toEqual([incoming]);
  });

  it.each(["MOVE_TO_BASE", "PLACE_FIELD"] as const)("reports UNIQUE at the actual %s step, allowing prior removal", kind => {
    const { state, own, a } = fixture();
    const incoming = own.hand[0];
    state.cards[a].printedKeywords = ["unique"];
    state.cards[incoming].name = state.cards[a].name;
    const op: AtomicOperationV2 = kind === "MOVE_TO_BASE" ? { kind, cardId: incoming, face: "up" }
      : { kind, cardId: incoming, destination: "flankLeft" };
    const denied = applyAtomicOperationsV2(state, [op]);
    expect(denied.trace[0]).toMatchObject({ succeeded: false, validationIssues: [expect.stringContaining("唯一")] });
    expect(denied.state).toEqual(state);
    const allowed = applyAtomicOperationsV2(state, [{ kind: "RETREAT", cardIds: [a] }, op]);
    expect(allowed.trace.map(step => step.succeeded)).toEqual([true, true]);
    expect(validateStateInvariantsV2(allowed.state)).toEqual([]);
  });
});

describe("attack opportunity after victory triggers", () => {
  function victory() {
    const start = fixture();
    responding(start);
    start.state.cards[start.a].power = 3000;
    start.state.cards[start.b].range = 3; // The rear must reach the opposing vanguard.
    return start;
  }

  function advance(state: GameStateV2) {
    const advanced = advanceAutomaticFlowV2(state);
    if (!advanced.ok) throw Error(advanced.message);
    expect(advanced.state.battle).not.toHaveProperty("pendingComboCardId");
    return advanced.state;
  }

  it.each(["resolve", "skip"] as const)("resumes the real victory swap after a saved optional decision (%s)", answer => {
    const { state, own, a, b } = victory();
    const source = own.hand[0];
    state.cards[a].features = ["蛛网"];
    state.cards[source].cardNo = "SP01-022";
    const passed = submit(state, { type: "PASS_PRIORITY" }).state;
    const pending = executeAuthoritativeCommandV2(passed, {
      actor: 0, commandId: "victory", expectedRevision: passed.revision, command: { type: "PASS_PRIORITY" },
    });
    if (!pending.ok || pending.state.decision?.kind !== "OPTIONAL_EFFECT") throw Error("missing victory choice");
    expect(projectBattleViewV2(pending.state, 1, pending.stateHash).battle).not.toHaveProperty("pendingComboCardId");
    const restored = JSON.parse(JSON.stringify(pending.state)) as GameStateV2;
    const resolved = executeAuthoritativeCommandV2(restored, {
      actor: 0, commandId: "choice", expectedRevision: restored.revision,
      command: { type: "ANSWER_DECISION", decisionId: restored.decision!.id, cardIds: [answer] },
    });
    if (!resolved.ok) throw Error(resolved.message);
    const next = resolved.state;
    expect(next.battle).not.toHaveProperty("pendingComboCardId");
    expect(next.flow).toMatchObject({ kind: "BATTLE_ATTACK", attackerId: answer === "resolve" ? source : b });
    expect(next.battle?.attackedCardIds).toEqual([answer === "resolve" ? source : a]);
    if (answer === "resolve") {
      expect(next.players[0].hand).toContain(a);
      const declined = submit(next, { type: "PASS_ATTACK_OPPORTUNITY", attackerId: source }).state;
      expect(declined.battle?.attackedCardIds).toEqual([source, source]);
      expect(advance(declined).flow).toMatchObject({ kind: "BATTLE_ATTACK", attackerId: b });
    }
  });

  it("follows the slot through a field swap but never grants a third attack", () => {
    const { state, a, b } = victory();
    const after = passBoth(state).state;
    const swapped = applyAtomicOperationsV2(after, [
      { kind: "SWAP_POSITIONS", cardIds: [b, a] },
      { kind: "GRANT_KEYWORD", grant: { id: "combo", sourceCardId: a, targetCardId: b, keyword: "combo", duration: "turn" } },
    ]).state;
    expect(advance(swapped).flow).toMatchObject({ kind: "BATTLE_ATTACK", attackerId: b, zone: "vanguard" });
    state.battle!.attackedCardIds.push(a);
    state.cards[a].printedKeywords = ["combo"];
    const second = passBoth(state).state;
    // A post-win trigger can now grant a genuine third attack. Combo alone cannot.
    expect(second.battle?.pendingComboCardId).toBe(a);
    const bonus = applyAtomicOperationsV2(second, [{ kind: "GRANT_EXTRA_ATTACK", cardId: a }]).state;
    expect(advance(bonus).flow).toMatchObject({ kind: "BATTLE_ATTACK", attackerId: a });
    expect(advance(second).flow).toMatchObject({ kind: "BATTLE_ATTACK", attackerId: b, zone: "rear" });
  });

  it("resumes only the winning flank and continues in the chosen order after the second opportunity", () => {
    const { state, own, a } = victory();
    const other = own.hand.shift()!;
    own.field.flankRight = own.field.vanguard;
    own.field.vanguard = [];
    own.field.flankLeft = [other];
    state.battle!.order = ["vanguard", "flankRight", "flankLeft", "rear"];
    state.battle!.flankOrderChosen = true;
    state.battle!.cursor = 1;
    state.cards[a].range = 3;
    const after = passBoth(state).state;
    const extra = applyAtomicOperationsV2(after, [
      { kind: "GRANT_KEYWORD", grant: { id: "combo", sourceCardId: a, targetCardId: a, keyword: "combo", duration: "turn" } },
    ]).state;
    const second = advance(extra);
    expect(second.flow).toMatchObject({ kind: "BATTLE_ATTACK", attackerId: a, zone: "flankRight" });
    const decline = submit(second, { type: "PASS_ATTACK_OPPORTUNITY", attackerId: a });
    expect(advance(decline.state).flow).toMatchObject({ kind: "BATTLE_ATTACK", attackerId: other, zone: "flankLeft" });
  });

  it("does not return to the previous zone if the winner moved away or the new holder cannot attack", () => {
    const { a, state } = victory();
    const after = passBoth(state).state;
    const grant: AtomicOperationV2 = { kind: "GRANT_KEYWORD", grant: {
      id: "combo", sourceCardId: a, targetCardId: a, keyword: "combo", duration: "turn",
    } };
    const moved = applyAtomicOperationsV2(after, [{ kind: "MOVE_FIELD", cardId: a, destination: "flankLeft" }, grant]);
    expect(advance(moved.state).flow).toMatchObject({ kind: "BATTLE_ATTACK", attackerId: a, zone: "flankLeft" });
    const blocked = applyAtomicOperationsV2(after, [grant, { kind: "FORBID_ATTACK", cardId: a }]);
    expect(advance(blocked.state).flow).toMatchObject({ kind: "BATTLE_ATTACK", zone: "rear" });
  });

  it.each(["defeat", "replacement", "pass"] as const)("does not revisit a resolved zone after %s", reason => {
    const { state, a, b, x, own } = victory();
    const extra = own.hand[0];
    if (reason === "defeat") state.cards[x].power = 4000;
    if (reason === "pass") {
      state.flow = { kind: "BATTLE_ATTACK", actor: 0, zone: "vanguard", attackerId: a };
      state.battle!.attackedCardIds = [];
      state.battle!.target = null;
      state.battle!.priorityPlayer = null;
    }
    const after = reason === "pass" ? submit(state, { type: "PASS_ATTACK_OPPORTUNITY", attackerId: a }).state : passBoth(state).state;
    const id = reason === "pass" ? a : extra;
    const operations: AtomicOperationV2[] = [];
    if (reason === "replacement") operations.push({ kind: "RETREAT", cardIds: [a] });
    if (reason !== "pass") operations.push({ kind: "PLACE_FIELD", cardId: extra, destination: "vanguard" });
    operations.push({ kind: "GRANT_KEYWORD", grant: { id: "late", sourceCardId: id, targetCardId: id, keyword: "combo", duration: "turn" } });
    const modified = applyAtomicOperationsV2(after, operations).state;
    expect(advance(modified).flow).toMatchObject({ kind: "BATTLE_ATTACK", attackerId: b, zone: "rear" });
  });
});

describe("301.14 / 301.45 refresh", () => {
  it.each(["RETREAT", "BANISH", "RETURN_TO_HAND", "MOVE_TO_DECK_TOP", "MOVE_TO_DECK_BOTTOM", "COVER"] as const)(
    "removes stale effects and restrictions on %s, including followers", kind => {
      const { state, own, a, b } = fixture();
      const follower = own.hand.shift()!;
      state.attachments[a] = [follower];
      augment(state, a, b);
      state.usage.movementBlockedCardIds = [a, follower];
      state.modifiers.push(
        { id: "follower", sourceCardId: a, targetCardId: follower, type: "power", value: 500, duration: "turn" },
        { id: "other", sourceCardId: a, targetCardId: b, type: "power", value: 500, duration: "turn" },
        { id: "aura", sourceCardId: a, targetCardId: b, type: "range", value: 1, duration: "while_source_present" },
      );
      const op: AtomicOperationV2 = kind === "RETREAT" || kind === "BANISH" || kind === "RETURN_TO_HAND"
        ? { kind, cardIds: [a] } : { kind, cardId: a };
      const next = applyAtomicOperationsV2(state, [op]).state;
      expect(next.modifiers.map(m => m.id)).toEqual(["other"]);
      expect(next.keywordGrants).toEqual([]);
      expect(next.effectCopies).toEqual([]);
      expect(next.usage).toMatchObject({
        movementBlockedCardIds: [], enteredThisTurn: [], movedCardIds: [], attackBlockedCardIds: [],
        summonPaymentBlockedCardIds: [], characterOnlyAdditionalAttackCardIds: [], effectUseKeysThisTurn: [a + ":used"],
      });
      expect(validateStateInvariantsV2(next)).toEqual([]);
    },
  );

  it.each(["attacker", "target"] as const)("does not revive a departed %s when the same physical card returns during responses", role => {
    const start = fixture();
    const { state, a, x } = start;
    responding(start);
    const id = role === "attacker" ? a : x;
    const returned = applyAtomicOperationsV2(state, [
      { kind: "RETREAT", cardIds: [id] }, { kind: "PLACE_FIELD", cardId: id, destination: "vanguard" },
    ]).state;
    expect(returned.battle?.target).toBeNull();
    expect(projectBattleViewV2(returned, 0, "hash").battle).not.toHaveProperty("departedAttackerId");
    const result = passBoth(returned);
    expect(result.events).toContainEqual({ type: "ATTACK_TARGET_INVALIDATED", actor: 0, attackerId: a, canReselect: role === "target" });
    expect(result.state.battle).not.toHaveProperty("departedAttackerId");
    expect(result.state.flow.kind).toBe(role === "target" ? "BATTLE_TARGET" : "BATTLE_NEXT");
  });

  it("cleans simultaneous battle departures while retaining attack history", () => {
    const start = fixture();
    const { state, a, x } = start;
    responding(start);
    for (const id of [a, x]) state.modifiers.push({ id, sourceCardId: id, targetCardId: id, type: "power", value: 100, duration: "turn" });
    state.usage.movedCardIds = [a, x];
    const { state: next, events } = passBoth(state);
    expect(events).toContainEqual(expect.objectContaining({ type: "CHARACTER_BATTLE_RESOLVED", tied: true }));
    expect(next.modifiers).toEqual([]);
    expect(next.usage.movedCardIds).toEqual([]);
    expect(next.battle?.attackedCardIds).toEqual([]);
    expect(next.usage.attackedCardIdsByPlayer).toEqual([[a], []]);
    expect(next.battle).not.toHaveProperty("departedAttackerId");
  });

  it("clears lingering card state when deploying a hand card face down", () => {
    const { state, own, a } = fixture();
    const id = own.hand[0];
    augment(state, id, a);
    const deployed = submit(state, { type: "DEPLOY_BASE", cardId: id }).state;
    expect(deployed.usage.baseDeployedThisTurn).toBe(true);
    expect(deployed.modifiers).toEqual([]);
    expect(deployed.keywordGrants).toEqual([]);
    expect(deployed.effectCopies).toEqual([]);
    expect(deployed.usage.movedCardIds).toEqual([]);
  });

  it("keeps payment cleanup through both call decisions", () => {
    const { state, own, a, b } = fixture();
    const incoming = own.hand[0];
    state.cards[incoming].level = 4;
    state.modifiers.push({ id: "lv", sourceCardId: a, targetCardId: a, type: "level", value: 3, duration: "turn" });
    state.modifiers.push({ id: "aura", sourceCardId: a, targetCardId: b, type: "power", value: 100, duration: "while_source_present" });
    state.usage.movedCardIds.push(a);
    const started = submit(state, { type: "SUMMON_CHARACTER", cardId: incoming }).state;
    const paid = submit(started, { type: "ANSWER_DECISION", decisionId: started.decision!.id, cardIds: [a] }).state;
    expect(paid.modifiers).toEqual([]);
    const placed = submit(paid, { type: "ANSWER_DECISION", decisionId: paid.decision!.id, cardIds: ["zone:vanguard"] }).state;
    expect(placed.players[0].field.vanguard).toEqual([incoming]);
    expect(placed.usage.enteredThisTurn).toEqual([incoming]);
    expect(placed.usage.movedCardIds).toEqual([]);
    expect(placed.modifiers).toEqual([]);
  });
});
