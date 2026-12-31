import { describe, expect, it } from "vitest";
import { applyAtomicOperationsV2, effectiveValueV2 } from "../index";
import { effectiveKeywordsV2 } from "../effects/keywords";
import { attackBlockedV2, movementBlockedV2 } from "../battleTargetRules";
import { fixture } from "./expansionFixture";

describe("301.25.k · attached AUTO sources follow the host's zone and controller", () => {
  it("a foreign attached BP01-006 checks its controller's hand until its host is covered", () => {
    const { state, own, foe, putPrinted, stat } = fixture();
    const host = putPrinted(own.baseCards, "SD03-014");
    const source = putPrinted(state.attachments[host] = [], "BP01-006", foe);
    putPrinted(foe.hand, "SD03-014", foe);
    expect([stat(source, "power"), stat(source, "range")]).toEqual([6000, 2]);
    putPrinted(own.hand, "SD03-014");
    expect([stat(source, "power"), stat(source, "range")]).toEqual([500, 4]);
    const next = applyAtomicOperationsV2(state, [{ kind: "COVER", cardId: host }]).state;
    expect(next.players[state.cards[source].owner].retreat).toContain(source);
    expect(effectiveValueV2(next, source, "range")).toBe(2);
  });

  it("BP01-055 retains self range, not the host's character-only enemy debuff or front bonus", () => {
    const { state, own, foe, putPrinted, stat } = fixture();
    const host = putPrinted(own.field.vanguard, "SD03-014");
    const source = putPrinted(state.attachments[host] = [], "BP01-055");
    putPrinted(own.baseCards, "SD06-013");
    putPrinted(foe.field.vanguard, "SD04-001", foe);
    putPrinted(foe.field.rear, "BP01-107", foe);
    expect([stat(host, "range"), stat(host, "power")]).toEqual([3, 1000]);
    expect([stat(source, "range"), stat(source, "power")]).toEqual([3, 1000]);
    state.usage.suppressedCardIds = [source];
    expect(stat(source, "range")).toBe(1);
  });

  it("BP02-046 gains AIR STRIKE on entering battle as an attachment, not as its host", () => {
    const { state, own, putPrinted } = fixture();
    const host = putPrinted(own.baseCards, "BP02-047");
    const source = putPrinted(state.attachments[host] = [], "BP02-046");
    putPrinted(own.retreat, "SD02-013");
    expect(effectiveKeywordsV2(state, source)).not.toContain("airRaid");
    const moved = applyAtomicOperationsV2(state, [{ kind: "MOVE_BATTLE_BASE", cardId: host, destination: "rear" }]).state;
    expect(effectiveKeywordsV2(moved, source)).toContain("airRaid");
    expect(effectiveKeywordsV2(moved, host)).not.toContain("airRaid");
  });

  it("SD06-013 switches from granting FRONT range to granting Black Order COUNTER when its host leaves BASE", () => {
    const { state, own, foe, putPrinted, stat } = fixture();
    const front = putPrinted(foe.field.vanguard, "SD03-014", foe);
    const host = putPrinted(foe.baseCards, "SD03-014", foe);
    const candidate = putPrinted(foe.hand, "SD06-002", foe);
    const otherHand = putPrinted(own.hand, "SD06-002");
    putPrinted(state.attachments[host] = [], "SD06-013");

    expect(stat(front, "range")).toBe(3);
    expect(effectiveKeywordsV2(state, candidate)).not.toContain("counter");
    const moved = applyAtomicOperationsV2(state, [{ kind: "MOVE_BATTLE_BASE", cardId: host, destination: "rear" }]).state;
    expect(moved.players[state.cards[host].owner].field.rear).toEqual([host]);
    expect(effectiveValueV2(moved, front, "range")).toBe(2);
    expect(effectiveKeywordsV2(moved, otherHand)).not.toContain("counter");
    expect(effectiveKeywordsV2(moved, candidate)).toContain("counter");
  });

  it("BP02-037 counts each WING source once and independently grants the BACK bonus to both wings", () => {
    const { state, own, putPrinted, stat } = fixture();
    const front = putPrinted(own.field.vanguard, "SD03-014");
    const left = putPrinted(own.field.flankLeft, "BP02-037");
    const right = putPrinted(own.field.flankRight, "SD03-014");
    const rear = putPrinted(own.field.rear, "SD03-014");
    const wingSource = putPrinted(state.attachments[right] = [], "BP02-037");
    putPrinted(state.attachments[rear] = [], "BP02-037");
    const values = () => [front, left, right, rear].map(id => stat(id, "power"));
    expect(values()).toEqual([3500, 2000, 2000, 1500]);
    state.usage.suppressedCardIds = [wingSource];
    expect(values()).toEqual([2500, 2000, 2000, 1500]);
  });

  it("BP02-044 suppresses its attached BP02-037 without removing a separate WING grant", () => {
    const { state, own, putPrinted, stat } = fixture();
    const front = putPrinted(own.field.vanguard, "SD03-014");
    const host = putPrinted(own.field.flankLeft, "BP02-044");
    putPrinted(own.field.flankRight, "BP02-037");
    putPrinted(state.attachments[host] = [], "BP02-037");
    expect(stat(front, "power")).toBe(2500);
    expect(stat(host, "power")).toBe(5500);
    state.usage.suppressedCardIds = [host];
    expect(stat(host, "power")).toBe(4500);
    expect(stat(front, "power")).toBe(3500);
  });

  it("BP02-010 and BP02-054 affect a Human BACK and FRONT independently without occupying slots", () => {
    const { state, own, foe, putPrinted, stat } = fixture();
    const rear = putPrinted(own.field.rear, "SD03-014");
    const host = putPrinted(foe.field.vanguard, "SD03-014", foe);
    putPrinted(state.attachments[host] = [], "BP02-010", foe);
    putPrinted(state.attachments[host], "BP02-054", foe);
    const front = putPrinted(own.field.vanguard, "BP01-062");
    expect([stat(rear, "level"), stat(rear, "power"), stat(front, "range")]).toEqual([0, 4000, 0]);
  });

  it("BP02-083 checks each source level, not the level or owner of its host", () => {
    const { state, own, foe, putPrinted, stat } = fixture();
    const front = putPrinted(own.field.vanguard, "BP01-062");
    const host = putPrinted(foe.field.rear, "SD03-014", foe);
    putPrinted(state.attachments[host] = [], "BP01-082");
    putPrinted(state.attachments[host], "SD02-003", foe);
    const shield = putPrinted(state.attachments[front] = [], "BP02-083");
    putPrinted(state.attachments[front], "SD02-005");
    putPrinted(state.attachments[front], "SD02-005");
    expect(stat(front, "power")).toBe(500);
    state.usage.suppressedCardIds = [shield];
    expect(stat(front, "power")).toBe(0);
  });

  it("BP02-019 counts only characters and the same number of actual copies in BATTLE", () => {
    const { state, own, putPrinted, stat } = fixture();
    const front = putPrinted(own.field.vanguard, "BP02-019");
    const wing = putPrinted(own.field.flankLeft, "SD03-014");
    const source = putPrinted(state.attachments[wing] = [], "BP02-019");
    const base = putPrinted(own.baseCards, "SD03-014");
    putPrinted(state.attachments[base] = [], "BP02-019");
    expect([stat(front, "range"), stat(source, "range")]).toEqual([4, 0]);
    state.usage.suppressedCardIds = [source];
    expect(stat(front, "range")).toBe(2);
  });

  it("PB02-005 grants AIR STRIKE only from BACK and only to the GOTG character, not attachments", () => {
    const { state, own, putPrinted } = fixture();
    const front = putPrinted(own.field.vanguard, "PB02-010");
    const rear = putPrinted(own.field.rear, "SD03-014");
    const inactive = putPrinted(state.attachments[front] = [], "PB02-005");
    expect(effectiveKeywordsV2(state, front)).not.toContain("airRaid");
    putPrinted(state.attachments[rear] = [], "PB02-005");
    expect(effectiveKeywordsV2(state, front)).toContain("airRaid");
    expect(effectiveKeywordsV2(state, inactive)).not.toContain("airRaid");
  });

  it("SD02-001 boosts Lv1 Machine characters but not Lv1 Machine attachments", () => {
    const { state, own, putPrinted, stat } = fixture();
    const host = putPrinted(own.field.vanguard, "SD02-005");
    const attached = putPrinted(state.attachments[host] = [], "SD02-005");
    putPrinted(state.attachments[host], "SD02-001");
    putPrinted(own.baseCovered, "SD03-014");
    for (const no of ["SD02-006", "SD02-007", "SD02-008"]) {
      for (let i = 0; i < 3; i++) putPrinted(own.retreat, no);
    }
    expect(stat(host, "power")).toBe(state.cards[host].power + 1000);
    expect(stat(attached, "power")).toBe(state.cards[attached].power);
  });

  it("BP02-098 sets enemy FRONT range to zero and reduces its own power, never the host's", () => {
    const { state, own, foe, putPrinted, stat } = fixture();
    const rear = putPrinted(own.field.rear, "SD03-014");
    const front = putPrinted(foe.field.vanguard, "SD03-014", foe);
    const source = putPrinted(state.attachments[rear] = [], "BP02-098");
    const values = () => [stat(source, "power"), stat(rear, "power"), stat(front, "range")];
    expect(values()).toEqual([1000, 1500, 0]);
    own.baseCards.push(own.field.rear.pop()!);
    expect(values()).toEqual([2500, 1500, 2]);
  });

  it("SP01-013 mitigates once per active source and per Lv6 character, excluding Lv6 attachments", () => {
    const { state, own, foe, putPrinted, stat } = fixture();
    const front = putPrinted(own.field.vanguard, "SD02-003");
    const rear = putPrinted(own.field.rear, "SP01-013");
    const extra = putPrinted(state.attachments[rear] = [], "SP01-013");
    putPrinted(state.attachments[rear], "SD02-003");
    const source = putPrinted(foe.field.rear, "SD03-014", foe);
    state.modifiers.push({ id: "loss", sourceCardId: source, targetCardId: front, type: "power", value: -1500, duration: "turn" });
    expect(stat(front, "power")).toBe(5500);
    state.usage.suppressedCardIds = [extra];
    expect(stat(front, "power")).toBe(5000);
    putPrinted(state.attachments[front] = [], "SP01-050");
    expect(stat(front, "power")).toBe(4500);
  });

  it("PB02-007 in BATTLE is immobile but only a separate GOTG character locks the enemy BACK", () => {
    const { state, own, foe, putPrinted } = fixture();
    const host = putPrinted(own.field.flankLeft, "SD03-014");
    const rear = putPrinted(foe.field.rear, "SD03-014", foe);
    const lord = putPrinted(state.attachments[host] = [], "PB02-007");
    putPrinted(state.attachments[host], "PB02-010");
    const locks = () => [movementBlockedV2(state, lord), movementBlockedV2(state, rear), attackBlockedV2(state, rear)];
    expect(locks()).toEqual([true, false, false]);
    putPrinted(own.field.flankRight, "PB02-005");
    expect(locks()).toEqual([true, true, true]);
    state.usage.suppressedCardIds = [lord];
    expect(locks()).toEqual([false, false, false]);
    state.usage.suppressedCardIds = [];
    own.baseCards.push(own.field.flankLeft.pop()!);
    expect(locks()).toEqual([false, false, false]);
  });
});
