import { describe, expect, it } from "vitest";
import type { GameEventV2, GameStateV2 } from "@hero-rush/game-core";
import { playerEventsV2, publicReplayEventsV2 } from "../src/facts/matchFactsV2.js";
import { RECEIVER_PERMISSION_MATRIX_V2, ReceiverAccessPolicyV2 } from "../src/access/receiverPolicyV2.js";

describe("P11 receiver access policy", () => {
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
    expect(publicReplayEventsV2(events)).toEqual([presented]);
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
