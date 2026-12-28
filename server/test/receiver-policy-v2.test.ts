import { describe, expect, it } from "vitest";
import type { GameEventV2, GameStateV2 } from "@hero-rush/game-core";
import { playerEventsV2, publicReplayEventsV2 } from "../src/access/receiverEventsV2.js";
import { RECEIVER_PERMISSION_MATRIX_V2, ReceiverAccessPolicyV2 } from "../src/access/receiverPolicyV2.js";

describe("P11 receiver access policy", () => {
  it("filters earlier references and keyed metadata when the same batch returns a card to a hidden zone", () => {
    const id = "formerly-visible";
    const state = {
      cards: { [id]: { owner: 1 } },
      players: [0, 1].map(seat => ({ hand: seat ? [id] : [], baseCovered: [], deck: [], rushDeck: [] })),
    } as unknown as GameStateV2;
    const events: GameEventV2[] = [
      { type: "CARD_ATTACHED", cardId: id, hostCardId: "host" },
      { type: "CARD_MOVE_FORBIDDEN", cardId: id },
      { type: "CARDS_RETREATED", cardIds: ["visible", id], reason: "effect", directTargetId: id,
        fromFieldCardIds: [id], previousControllers: { [id]: 1, visible: 0 }, fromFieldZones: { [id]: "rear" }, directAttachmentCardIds: [id], followedAttachmentCardIds: [id] },
      { type: "CARDS_BANISHED", cardIds: [id], fromRetreatCardIds: [id], nonCharacterCardIds: [id], fromFieldCardIds: [id], previousControllers: { [id]: 1 } },
      { type: "CARDS_PLACED_IN_BASE", actor: 1, face: "up", cardIds: [id] },
      { type: "CARDS_RETURNED_TO_HAND", cardIds: [id] },
    ];
    const before = structuredClone(events);
    const projected = playerEventsV2(events, 0, state);
    expect(JSON.stringify(projected)).not.toContain(id);
    expect(projected).toContainEqual(expect.objectContaining({ type: "CARDS_RETREATED", cardIds: ["visible", ""], directAttachmentCardIds: [""], followedAttachmentCardIds: [""], previousControllers: { visible: 0 } }));
    expect(projected).toContainEqual({ type: "CARDS_BANISHED", cardIds: [""], fromRetreatCardIds: [""], nonCharacterCardIds: [""], fromFieldCardIds: [""], previousControllers: {} });
    const levelEvent = { type: "CARDS_RETREATED", reason: "effect", cardIds: [id], fromFieldLevels: { [id]: 4 } } as const;
    expect(playerEventsV2([{ ...levelEvent, cardIds: [id] }], 0, state)).toEqual([{ type: "CARDS_RETREATED", reason: "effect", cardIds: [""] }]);
    expect(playerEventsV2(events, 1, state)).toEqual(before);
    expect(events).toEqual(before);
  });

  it("keeps visible combat references live but archives only actions, counts and positions", () => {
    const state = { players: ["private-a", "private-b"].map(id => ({
      hand: [id], deck: [], rushDeck: [], baseCovered: [],
    })) } as unknown as GameStateV2;
    const events: GameEventV2[] = [
      { type: "CHARACTER_SUMMONED", actor: 0, cardId: "private-a", paymentCardIds: ["private-b", "visible"], destination: "rear", summonKind: "action" },
      { type: "ATTACK_DECLARED", actor: 0, attackerId: "visible", target: { kind: "character", cardId: "private-b" } },
      { type: "CHARACTER_BATTLE_RESOLVED", attackerId: "visible", targetId: "private-b", winnerCardId: "visible", defeatedCardIds: ["private-b"], tied: false },
    ];
    const live = publicReplayEventsV2(events, state);
    expect(JSON.stringify(live)).not.toMatch(/private-/);
    expect(live[0]).toMatchObject({ destination: "rear", paymentCardIds: ["", "visible"] });
    expect(live[1]).toMatchObject({ attackerId: "visible", target: { kind: "character", cardId: "" } });
    expect(playerEventsV2(events, 0, state)[0]).toMatchObject({ cardId: "private-a", paymentCardIds: ["", "visible"] });
    expect(JSON.stringify(playerEventsV2(events, 0, state))).not.toContain("private-b");
    const archived = publicReplayEventsV2(events);
    expect(JSON.stringify(archived)).not.toMatch(/private-|visible/);
    expect(archived.map(e => e.type)).toEqual(events.map(e => e.type));
  });

  it("a covered card is visible only to the current base controller", () => {
    const state = {
      cards: { borrowed: { owner: 1 } },
      players: [{ baseCovered: ["borrowed"] }, { baseCovered: [] }],
    } as unknown as GameStateV2;
    const events: GameEventV2[] = [{ type: "CARDS_COVERED", cardIds: ["borrowed"] }];
    expect(playerEventsV2(events, 0, state)).toEqual(events);
    expect(playerEventsV2(events, 1, state)).toEqual([{ type: "CARDS_COVERED", cardIds: [""] }]);
    expect(publicReplayEventsV2(events)).toEqual([]);
  });

  it("only the answering seat sees trigger order or skipped options, including nested IDs", () => {
    const state = {
      players: [0, 1].map(() => ({ hand: [], baseCovered: [], deck: [], rushDeck: [] })),
    } as unknown as GameStateV2;
    const ids = ["trigger:7:1:2:0", "trigger:7:1:2:1"];
    const privateEvents: GameEventV2[] = [
      { type: "TRIGGER_ORDER_REQUESTED", actor: 0, effectInstanceIds: ids },
      { type: "TRIGGERS_ORDERED", actor: 0, effectInstanceIds: [...ids].reverse() },
      { type: "OPTIONAL_EFFECT_REQUESTED", actor: 0, effectInstanceId: ids[0] },
      { type: "OPTIONAL_EFFECT_CHOSEN", actor: 0, effectInstanceId: ids[0], resolved: false },
    ];
    const presented: GameEventV2 = {
      type: "EFFECT_PRESENTED", actor: 0, sourceCardId: "visible", definitionId: "print",
      effectId: "play", effectLabel: "Play", activation: "trigger",
    };
    const events: GameEventV2[] = [
      ...privateEvents,
      { type: "EFFECT_QUEUED", actor: 0, sourceCardId: "visible", effectId: "play" },
      presented,
      { type: "EFFECT_RESOLVED", effectInstanceId: ids[1] },
      { type: "END_TRIGGERS_PROCESSED", actor: 0 },
    ];
    const before = structuredClone(events);
    expect(playerEventsV2(events, 0, state)).toEqual([...privateEvents, presented]);
    expect(playerEventsV2(events, 1, state)).toEqual([presented]);
    const { sourceCardId, ...publicPresentation } = presented;
    expect(publicReplayEventsV2(events)).toEqual([publicPresentation]);
    expect(events).toEqual(before);
  });

  it("301.22.d and 304 reveal faces without a cross-zone handle, even when the source is also revealed", () => {
    const state = {
      players: [0, 1].map(seat => ({ hand: seat ? ["hidden-hand"] : [], baseCovered: seat ? ["hidden-cover"] : [],
        deck: seat ? ["hidden-top"] : [], rushDeck: [] })),
    } as unknown as GameStateV2;
    const sourceCardId = "hidden-hand";
    const events: GameEventV2[] = [
      { type: "EFFECT_TARGETS_SELECTED", actor: 1, sourceCardId, effectId: "play", targetCardIds: ["hidden-cover"] },
      { type: "CARDS_REVEALED", presentationOnly: true, cards: [{ instanceId: sourceCardId, definitionId: "hand-print" }] },
      { type: "EFFECT_PRESENTED", actor: 1, sourceCardId, definitionId: "hand-print", effectId: "play", effectLabel: "Play", activation: "action" },
      { type: "CARDS_REVEALED", cards: [{ instanceId: "hidden-cover", definitionId: "covered-print" }] },
      { type: "CARDS_REVEALED", sourceCardId, fromHandCardIds: ["hidden-hand"], handCounts: [0, 1], cards: [
        { instanceId: "hidden-hand", definitionId: "hand-print" }, { instanceId: "hidden-top", definitionId: "deck-print" },
      ] },
      { type: "TURN_CARDS_DRAWN", actor: 1, count: 1, sourceCardId },
    ];
    const before = structuredClone(events);
    for (const batch of [playerEventsV2(events, 0, state), publicReplayEventsV2(events)]) {
      expect(JSON.stringify(batch)).not.toMatch(/hidden-|instanceId|sourceCardId/);
      expect(batch.filter(e => e.type === "CARDS_REVEALED")).toEqual([
        { type: "CARDS_REVEALED", presentationOnly: true, cards: [{ definitionId: "hand-print" }] },
        { type: "CARDS_REVEALED", cards: [{ definitionId: "covered-print" }] },
        { type: "CARDS_REVEALED", cards: [{ definitionId: "hand-print" }, { definitionId: "deck-print" }] },
      ]);
      expect(batch).toContainEqual(expect.objectContaining({ type: "EFFECT_PRESENTED", definitionId: "hand-print" }));
    }
    expect(playerEventsV2(events, 1, state)).toContainEqual(events[2]);
    expect(events).toEqual(before);
  });

  it("a formerly visible source returning to hand cannot be followed through a detach or grant key", () => {
    const state = {
      players: [0, 1].map(seat => ({ hand: seat ? ["private-source"] : [], baseCovered: [], deck: [], rushDeck: [] })),
    } as unknown as GameStateV2;
    const sourceCardId = "private-source";
    const grantId = "promo:" + sourceCardId + ":combo:host";
    const events: GameEventV2[] = [
      { type: "EFFECT_PRESENTED", sourceCardId, definitionId: "print", actor: 1, effectLabel: "Combo", effectId: "combo", activation: "trigger" },
      { type: "KEYWORD_GRANTED", keyword: "combo", grantId, sourceCardId, targetCardId: "host" },
      { type: "CARD_EFFECTS_COPIED", grantId, sourceCardId, targetCardId: "host", copiedFromCardId: sourceCardId, copiedCardNo: "SD01-001" },
      { type: "CARD_DETACHED", cardId: sourceCardId, destination: "hand" },
      { type: "KEYWORD_REMOVED", keyword: "combo", grantId },
    ];
    const before = structuredClone(events);
    const other = playerEventsV2(events, 0, state);
    expect(JSON.stringify(other)).not.toContain(sourceCardId);
    expect(other).toHaveLength(events.length);
    expect(other[1]).toMatchObject({ keyword: "combo", targetCardId: "host" });
    expect(playerEventsV2(events, 1, state)).toContainEqual(events[3]);
    expect(events).toEqual(before);
  });

  it("keeps private targets, deck order and covered identities out of other seats' events", () => {
    const state = {
      cards: { hidden: { owner: 1 }, ownCard: { owner: 0 } },
      players: [{ hand: ["ownCard"] }, { hand: ["hidden"] }].map(player =>
        ({ ...player, baseCovered: [], deck: [], rushDeck: [] })),
    } as unknown as GameStateV2;
    const events: GameEventV2[] = [
      { type: "BASE_DEPLOYED", actor: 1, cardId: "hidden", drawnCount: 1 },
      { type: "SUMMON_PAYMENT_REQUESTED", actor: 1, cardId: "hidden", requiredLevel: 4, summonKind: "action" },
      { type: "SUMMON_DESTINATION_REQUESTED", actor: 1, cardId: "hidden", choices: ["base"], summonKind: "action" },
      { type: "SUMMON_PAYMENT_CANCELLED", actor: 1, cardId: "hidden" },
      { type: "DECK_CARDS_REORDERED", actor: 1, topCardIds: ["hidden"], bottomCardIds: ["secret"] },
      { type: "CARD_MOVED_TO_DECK_TOP", actor: 1, cardId: "hidden" },
      { type: "CARD_MOVED_TO_DECK_BOTTOM", actor: 1, cardId: "hidden" },
      { type: "EFFECT_TARGETS_SELECTED", actor: 1, sourceCardId: "source", effectId: "test", targetCardIds: ["hidden"] },
      { type: "CARDS_PLACED_IN_BASE", actor: 1, face: "down", cardIds: ["hidden"] },
      { type: "CARDS_COVERED", cardIds: ["hidden"] },
      { type: "CARDS_RETURNED_TO_HAND", cardIds: ["hidden", "ownCard"] },
      { type: "CARDS_PLACED_IN_BASE", actor: 1, face: "up", cardIds: ["revealed"] },
      { type: "EFFECT_TARGETS_REQUESTED", actor: 1, sourceCardId: "hidden", effectId: "unpaid", min: 1, max: 1 },
      { type: "EFFECT_TARGETS_CANCELLED", actor: 1, sourceCardId: "hidden", effectId: "unpaid" },
    ];
    const before = structuredClone(events);
    const publicDeployment = { type: "BASE_DEPLOYED", actor: 1, drawnCount: 1 };
    expect(publicReplayEventsV2(events)).toEqual([publicDeployment]);
    const opponent = playerEventsV2(events, 0, state);
    expect(opponent[0]).toEqual(publicDeployment);
    expect(JSON.stringify(opponent)).not.toMatch(/hidden|secret/);
    expect(opponent).toContainEqual({ type: "CARDS_RETURNED_TO_HAND", cardIds: ["", "ownCard"] });
    expect(opponent).toContainEqual(events[11]);
    const own = playerEventsV2(events, 1, state);
    expect(own.slice(0, 7)).toEqual(events.slice(0, 7));
    expect(own[7]).toMatchObject({ targetCardIds: [] });
    expect(own.slice(11)).toEqual(events.slice(11));
    expect(JSON.stringify(own)).not.toContain("ownCard");
    expect(events).toEqual(before);
  });

  it("keeps public, player, referee and administrator capabilities explicit", () => {
    expect(RECEIVER_PERMISSION_MATRIX_V2.public.hiddenInformation).toBe(false);
    expect(RECEIVER_PERMISSION_MATRIX_V2.player.hiddenInformation).toBe("own");
    expect(RECEIVER_PERMISSION_MATRIX_V2.referee.hiddenInformation).toBe("authorized");
    expect(RECEIVER_PERMISSION_MATRIX_V2.admin.administration).toBe(true);
  });

  it("allows configured referees and denies participant observer bypass", () => {
    const policy = new ReceiverAccessPolicyV2(new Set(["ref-1"]));
    expect(policy.liveObserverViewpoint({ userId: "ref-1", authenticated: true, participantUserIds: ["p0", "p1"], matchMode: "private" })).toBe("referee");
    expect(policy.liveObserverViewpoint({ userId: "p0", authenticated: true, participantUserIds: ["p0", "p1"], matchMode: "casual" })).toBeNull();
    expect(policy.liveObserverViewpoint({ userId: "ref-1", authenticated: true, participantUserIds: ["ref-1", "p1"], matchMode: "private" })).toBeNull();
    expect(policy.liveObserverViewpoint({ userId: "ref-1", authenticated: false, participantUserIds: ["p0", "p1"], matchMode: "casual" })).toBeNull();
  });
});
