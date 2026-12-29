import { describe, expect, it } from "vitest";
import { applyAtomicOperationsV2, hashStateV2, projectBattleViewV2, validateStateInvariantsV2 } from "../index";
import { cardControllerV2 } from "../control";
import { answer, fixture, play } from "./expansionFixture";

describe("1.04 区域、身份、离场和替换", () => {
  it.each([false, true])("BP02-076 从手牌替换结附卡，不新建角色进场标记，继承已有标记 %s", entered => {
    const { state, actor, own, put, putPrinted } = fixture();
    const incoming = putPrinted(own.hand, "BP02-076");
    const host = put(own.baseCards, "host");
    const outgoing = putPrinted(state.attachments[host] = [], "BP02-083");
    if (entered) state.usage.enteredThisTurn.push(outgoing);
    const choice = play(state, { type: "ACTIVATE_EFFECT", sourceCardId: incoming, effectId: "rend-the-mind" });
    const swapped = answer(choice, outgoing);
    expect(swapped.attachments[host]).toEqual([incoming]);
    expect(swapped.players[actor].hand).toEqual([outgoing]);
    // 301.18.b/f: transfer existing state. The hand card entered as an attachment,
    // not as a character (2026-08-30 ruling, cases 1 and 2).
    expect(swapped.usage.enteredThisTurn).toEqual(entered ? [incoming] : []);
    const { state: detached } = applyAtomicOperationsV2(swapped, [{ kind: "DETACH", cardId: incoming, destination: "base" }]);
    expect(detached.players[actor].baseCards).toContain(incoming);
    const view = projectBattleViewV2(detached, actor, hashStateV2(detached));
    expect(view.legalActions.some(a => a.type === "MOVE_BATTLE_BASE" && a.cardId === incoming)).toBe(!entered);
    expect(validateStateInvariantsV2(detached)).toEqual([]);
  });

  it("替换正面角色仍产生进场限制", () => {
    const { state, own, put, putPrinted } = fixture();
    const incoming = putPrinted(own.hand, "BP02-076");
    const outgoing = put(own.baseCards, "毁灭机器人");
    const { state: swapped, events } = applyAtomicOperationsV2(state, [{ kind: "SWAP_POSITIONS", cardIds: [incoming, outgoing] }]);
    expect(swapped.usage.enteredThisTurn).toEqual([incoming]);
    expect(events).toContainEqual(expect.objectContaining({ type: "CHARACTER_PLACED", cardId: incoming }));
  });

  it.each(["MOVE_TO_DECK_TOP", "MOVE_TO_DECK_BOTTOM"] as const)("301.3、301.25 %s 异主结附按各自拥有者和原顺序随宿主离场", kind => {
    const { state, actor, own, foe, put } = fixture();
    const other = actor === 0 ? 1 : 0;
    const host = put(own.field.rear, "borrowed", foe);
    const first = put(state.attachments[host] = [], "first", foe);
    const local = put(state.attachments[host], "local");
    const last = put(state.attachments[host], "last", foe);
    expect(cardControllerV2(state, first)).toBe(actor);
    state.usage.enteredThisTurn = [first];
    state.usage.movedCardIds = [host];
    const { state: done, events } = applyAtomicOperationsV2(state, [{ kind, cardId: host }]);
    const top = kind === "MOVE_TO_DECK_TOP";
    expect(done.players[other].deck).toEqual(top ? [last, first, host, ...foe.deck] : [...foe.deck, host, first, last]);
    expect(done.players[actor].deck).toEqual(top ? [local, ...own.deck] : [...own.deck, local]);
    expect(events.flatMap(e => e.type === "CARD_MOVED_TO_DECK_TOP" || e.type === "CARD_MOVED_TO_DECK_BOTTOM" ? [e.cardId] : [])).toEqual([host, first, local, last]);
    expect(done.attachments).toEqual({});
    expect(done.usage.enteredThisTurn).toEqual([]);
    expect(done.usage.movedCardIds).toEqual([]);
    expect(validateStateInvariantsV2(done)).toEqual([]);
  });

  it("301.21、301.22 展示盖卡不改变身份，直接放置与结附不能绕过翻开", () => {
    const { state, actor, own, put } = fixture();
    const cardId = put(own.baseCovered, "covered");
    const hostCardId = put(own.field.vanguard, "host");
    const { state: shown } = applyAtomicOperationsV2(state, [{ kind: "REVEAL", cardIds: [cardId] }]);
    expect(shown.players[actor].baseCovered).toEqual([cardId]);
    const view = projectBattleViewV2(shown, actor === 0 ? 1 : 0, hashStateV2(shown));
    expect(view.players[actor].baseCovered).toEqual([]);
    for (const op of [
      { kind: "PLACE_FIELD", cardId, destination: "rear" },
      { kind: "MOVE_TO_BASE", cardId, face: "up" },
      { kind: "ATTACH", cardId, hostCardId },
    ] as const) {
      const blocked = applyAtomicOperationsV2(shown, [op]);
      expect.soft(blocked.trace[0].succeeded, op.kind).toBe(false);
      expect.soft(blocked.state.players[actor].baseCovered, op.kind).toEqual([cardId]);
    }
  });

  it("301.25–26 结附卡不能通过普通放置同时占用两个区域", () => {
    const { state, own, put } = fixture();
    const host = put(own.field.vanguard, "host");
    const cardId = put(state.attachments[host] = [], "attached");
    for (const op of [
      { kind: "PLACE_FIELD", cardId, destination: "rear" },
      { kind: "MOVE_TO_BASE", cardId, face: "up" },
    ] as const) {
      const blocked = applyAtomicOperationsV2(state, [op]);
      expect.soft(blocked.trace[0].succeeded, op.kind).toBe(false);
      expect.soft(validateStateInvariantsV2(blocked.state), op.kind).toEqual([]);
    }
  });
});
