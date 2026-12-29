import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import type { BattleViewV2, CardDatabase, ObserverBattleViewV2, PlayerIndex } from "@hero-rush/game-core";
import {
  PROTOCOL_VERSION_V2, ServerMessageV2Schema, type GameCommandV2Message, type ServerMessageV2,
} from "@hero-rush/protocol";
import { MatchRoomV2 } from "../src/game/MatchRoomV2.js";
import { validateDeckSelectionV2 } from "../src/matchmaking/deckValidationV2.js";
import { InMemoryMatchStoreV2 } from "../src/store/matchStoreV2.js";
import type { MatchParticipant } from "../src/types.js";

const catalog: CardDatabase = JSON.parse(readFileSync(new URL("../../public/cards.json", import.meta.url), "utf8"));

function participant(seat: PlayerIndex): MatchParticipant {
  const precon: string[] = JSON.parse(readFileSync(new URL("../../public/precon_sd02.json", import.meta.url), "utf8")).cards;
  const deck = precon.map(id => id === "SD02-007-R" ? "SD03-007-R" : id);
  const selection = validateDeckSelectionV2({ deck, rushDeck: Array(9).fill("SD02-019-U") }, catalog, true);
  if ("error" in selection) throw new Error(selection.error);
  const name = "p" + seat;
  return { ...selection, name, userId: name, connection: { connectionId: name, generation: 1 } };
}

it.each([
  { seed: "cards-0", cardNo: "SD02-001", valueType: "power", delta: 1000, stat: "effectivePower" },
  { seed: "cards-9", cardNo: "SD02-002", valueType: "range", delta: 1, stat: "effectiveRange" },
] as const)("SD03-007 连盖三张牌时，$cardNo 的 $valueType 变化不会暴露牌库顶实体", async ({
  seed, cardNo, valueType, delta, stat,
}) => {
  const latest = new Map<string, ServerMessageV2>();
  const persistence = new InMemoryMatchStoreV2();
  const room = new MatchRoomV2({
    id: "covered-source", mode: "casual", seed, catalog, persistence, players: [participant(0), participant(1)],
    connections: {
      isOpen: () => true,
      close() {},
      send({ connectionId }, message) {
        latest.set(connectionId, ServerMessageV2Schema.parse(JSON.parse(JSON.stringify(message))));
      },
    },
  });
  await room.sendInitial();
  const opponent = room.snapshot.firstPlayer;
  const actor = opponent === 0 ? 1 : 0;
  const play = async (seat: PlayerIndex, command: GameCommandV2Message) => {
    const commandId = "step-" + room.currentRevision;
    room.enqueueCommand(seat, room.players[seat].connection!, {
      protocolVersion: PROTOCOL_VERSION_V2, matchId: room.id, expectedRevision: room.currentRevision,
      commandId, requestId: "request-" + commandId, command,
    });
    await room.whenIdle();
    expect(latest.get("p" + seat)).toMatchObject({ type: "STATE_UPDATED_V2", acceptedCommandId: commandId });
  };

  // Both seeds give the second player two Lv3 characters, a Lv6 beneficiary and Ant-Man.
  await play(opponent, { type: "SUBMIT_MULLIGAN", cardIds: [] });
  await play(actor, { type: "SUBMIT_MULLIGAN", cardIds: [] });
  await play(opponent, { type: "END_ACTION_PHASE" });
  await play(actor, { type: "PASS_PRIORITY" });
  await play(opponent, { type: "PASS_PRIORITY" });
  const start = room.snapshot;
  const hand = start.players[actor].hand;
  const payment = hand.filter(id => start.cards[id].level === 3).slice(0, 2);
  const targetCardId = hand.find(id => start.cards[id].cardNo === cardNo)!;
  const siphon = hand.find(id => start.cards[id].cardNo === "SD03-007")!;
  const answer = (cardIds: string[]) => play(actor, { type: "ANSWER_DECISION", decisionId: room.snapshot.decision!.id, cardIds });
  await play(actor, { type: "SUMMON_CHARACTER", cardId: siphon, destination: "base" });
  for (const seat of [actor, opponent] as const) {
    await play(seat, { type: "END_ACTION_PHASE" });
    await play(seat, { type: "SUBMIT_BATTLE_LAYOUT", layout: {vanguard:null,flankLeft:null,flankRight:null,rear:null} });
    await play(seat === actor ? opponent : actor, { type: "PASS_PRIORITY" });
    await play(seat, { type: "PASS_PRIORITY" });
    const discard = room.snapshot.decision;
    if (discard) {
      expect(discard).toMatchObject({ kind: "DISCARD_TO_LIMIT", actor: opponent });
      expect(room.snapshot.players[opponent].hand).toHaveLength(10);
      await play(opponent, { type:"ANSWER_DECISION", decisionId:discard.id, cardIds:[room.snapshot.players[opponent].hand[0]] });
    }
  }
  expect(room.snapshot.players[actor].baseCards).toEqual([siphon]);
  for (const cardId of payment) await play(actor, { type: "SUMMON_CHARACTER", cardId, destination: "base" });
  await play(actor, { type: "SUMMON_CHARACTER", cardId: targetCardId });
  await answer(payment);
  await answer(["zone:vanguard"]);
  await play(actor, { type: "MOVE_BATTLE_BASE", cardId: siphon, from: "base", destination: "rear" });
  expect(room.snapshot.decision).toMatchObject({ kind: "OPTIONAL_EFFECT", actor });
  const ownPrompt = latest.get("p" + actor);
  const peerPrompt = latest.get("p" + opponent);
  if (ownPrompt?.type !== "STATE_UPDATED_V2" || peerPrompt?.type !== "STATE_UPDATED_V2") throw new Error("未收到移动事件");
  expect(ownPrompt.events).toContainEqual(expect.objectContaining({ type: "OPTIONAL_EFFECT_REQUESTED" }));
  expect(JSON.stringify(peerPrompt)).not.toMatch(/OPTIONAL_EFFECT_REQUESTED|effectInstanceId|remainingEffects/);
  room.observe({ connectionId: "public", generation: 1 }, "public", "observe");
  const covered = room.snapshot.players[actor].deck.slice(0, 3);
  await answer(["resolve"]);
  expect(room.snapshot.players[actor].baseCovered).toEqual(covered);
  const change = { type: "CARD_VALUE_CHANGED", targetCardId, valueType, delta };
  // 301.40.c: only the first cover creates the bonus. Further covers scale it.
  const publicChanges = covered.map((_, i) => i === 0 ? change : { ...change, adjustmentOnly: true });
  const fullChanges = covered.map((sourceCardId, i) => ({ ...publicChanges[i], sourceCardId }));
  expect(persistence.events.get(room.id)?.at(-1)?.events).toEqual(expect.arrayContaining(fullChanges));
  expect(latest.get("p" + actor)).toMatchObject({ events: expect.arrayContaining(fullChanges) });

  const other = latest.get("p" + opponent);
  if (other?.type !== "STATE_UPDATED_V2") throw new Error("对手没有收到对局更新");
  const updates = other.events.filter(event => (event as { type: string }).type === change.type);
  expect(JSON.stringify(other)).not.toMatch(/OPTIONAL_EFFECT_CHOSEN|effectInstanceId|remainingEffects/);
  expect(other.events).toContainEqual(expect.objectContaining({ type: "EFFECT_PRESENTED", effectId: "quantum-siphon" }));
  expect.soft(updates).toEqual(publicChanges);
  const observer = latest.get("public");
  if (observer?.type !== "OBSERVED_STATE_UPDATED_V2") throw new Error("观战者没有收到对局更新");
  const initial = start.cards[targetCardId][valueType];
  for (const message of [other, observer]) {
    expect(message.revision).toBe(room.currentRevision);
    const view = message.state as BattleViewV2 | ObserverBattleViewV2;
    expect(view.players[actor]).toMatchObject({ baseCovered: [], baseCoveredCount: 3 });
    expect(view.players[actor].field.vanguard[0]).toMatchObject({ instanceId: targetCardId, [stat]: initial + 3 * delta });
    const payload = JSON.stringify(message);
    expect.soft(covered.filter(id => payload.includes(id)), message.type).toEqual([]);
  }
  await room.prepareForShutdown();
});
