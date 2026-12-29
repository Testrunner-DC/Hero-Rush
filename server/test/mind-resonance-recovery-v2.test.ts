import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  rebuildGameV2, type BattleViewV2, type CardDatabase, type ObserverBattleViewV2, type PlayerIndex,
} from "@hero-rush/game-core";
import {
  PROTOCOL_VERSION_V2, ServerMessageV2Schema, type GameCommandEnvelopeV2Message,
  type GameCommandV2Message, type ServerMessageV2,
} from "@hero-rush/protocol";
import { MatchRoomV2 } from "../src/game/MatchRoomV2.js";
import { validateDeckSelectionV2 } from "../src/matchmaking/deckValidationV2.js";
import type { ConnectionBindingV2, ConnectionPortV2 } from "../src/ports/connectionPortV2.js";
import { GameCoreKernelPortV2 } from "../src/ports/kernelPortV2.js";
import { recoverMatchV2 } from "../src/recovery/recoverMatchV2.js";
import { ReplayServiceV2 } from "../src/replay/ReplayServiceV2.js";
import { InMemoryMatchStoreV2 } from "../src/store/matchStoreV2.js";
import type { MatchParticipant } from "../src/types.js";

class Messages implements ConnectionPortV2 {
  readonly latest = new Map<string, ServerMessageV2>();
  isOpen() { return true; }
  close() {}
  send(binding: ConnectionBindingV2, message: ServerMessageV2) {
    const parsed = ServerMessageV2Schema.parse(JSON.parse(JSON.stringify(message)));
    // A resume can immediately be followed by a peer connectivity notice.
    if (parsed.type !== "OPPONENT_CONNECTION_V2" && parsed.type !== "SPECTATORS_V2") this.latest.set(binding.connectionId, parsed);
  }
  view(id: string, type: string) {
    const message = this.latest.get(id);
    expect(message?.type).toBe(type);
    if (!message || !("state" in message)) throw new Error("未收到投影视图");
    return message.state as BattleViewV2 | ObserverBattleViewV2;
  }
}

function participants(catalog: CardDatabase, set = "SD02", card = "EB01-007-PR"): [MatchParticipant, MatchParticipant] {
  const deck: string[] = JSON.parse(readFileSync(new URL(`../../public/precon_${set.toLowerCase()}.json`, import.meta.url), "utf8")).cards;
  deck.splice(0, 3, card, card, card);
  const selection = validateDeckSelectionV2({ deck, rushDeck: Array(9).fill(set + "-019-U") }, catalog, true);
  if ("error" in selection) throw new Error(selection.error);
  const participant = (seat: PlayerIndex): MatchParticipant => ({
    ...selection, name: `Player ${seat}`, userId: `user-${seat}`, connection: { connectionId: `p${seat}`, generation: 1 },
  });
  return [participant(0), participant(1)];
}

function envelope(room: MatchRoomV2, commandId: string, command: GameCommandV2Message): GameCommandEnvelopeV2Message {
  return {
    protocolVersion: PROTOCOL_VERSION_V2, matchId: room.id, expectedRevision: room.currentRevision,
    requestId: `request-${commandId}`, commandId, command,
  };
}

async function submit(room: MatchRoomV2, actor: PlayerIndex, message: GameCommandEnvelopeV2Message) {
  room.enqueueCommand(actor, room.players[actor].connection!, message);
  await room.whenIdle();
}

it("304.1.h 战基移动触发抽弃，检查点恢复后先盖放再处理对手的降战力", async () => {
  const catalog: CardDatabase = JSON.parse(readFileSync(new URL("../../public/cards.json", import.meta.url), "utf8"));
  const players = participants(catalog, "SD04", "SP01-054-R");
  const connections = new Messages();
  const persistence = new InMemoryMatchStoreV2();
  const options = { id: "run-and-search-recovery", mode: "private" as const, catalog, players, persistence, connections };
  // The twentieth command moves the face-up SD04-018 summoned on the previous friendly turn.
  const room = new MatchRoomV2({ ...options, seed: "nested-169" });
  await room.sendInitial();
  const opponent = room.snapshot.firstPlayer;
  const actor = opponent === 0 ? 1 : 0;
  const observer = { connectionId: "public", generation: 1 };
  const handCard = (seat: PlayerIndex, no: string) => {
    const state = room.snapshot;
    const id = state.players[seat].hand.find(id => state.cards[id].cardNo === no);
    if (!id) throw new Error(`手牌缺少 ${no}`);
    return id;
  };
  const play = async (seat: PlayerIndex, command: GameCommandV2Message) => {
    const message = envelope(room, `step-${room.currentRevision}`, command);
    await submit(room, seat, message);
    expect(connections.latest.get(`p${seat}`)).toMatchObject({ type: "STATE_UPDATED_V2", acceptedCommandId: message.commandId });
    return message;
  };
  await play(opponent, { type: "SUBMIT_MULLIGAN", cardIds: [] });
  await play(actor, { type: "SUBMIT_MULLIGAN", cardIds: [] });
  const lash = handCard(opponent, "SP01-054");
  await play(opponent, { type: "SUMMON_CHARACTER", cardId: lash, destination: "rear" });
  await play(opponent, { type: "END_ACTION_PHASE" });
  await play(actor, { type: "PASS_PRIORITY" });
  await play(opponent, { type: "PASS_PRIORITY" });
  const source = handCard(actor, "SD04-018");
  const rear = handCard(actor, "SD04-004");
  const flankLeft = handCard(actor, "SD04-005");
  await play(actor, { type: "SUMMON_CHARACTER", cardId: rear, destination: "rear" });
  await play(actor, { type: "SUMMON_CHARACTER", cardId: flankLeft, destination: "flankLeft" });
  await play(actor, { type: "SUMMON_CHARACTER", cardId: source, destination: "base" });
  await play(actor, { type: "END_ACTION_PHASE" });
  await play(actor, { type: "SUBMIT_BATTLE_LAYOUT", layout: { vanguard:null, flankLeft, flankRight:null, rear } });
  await play(actor, { type: "PASS_ATTACK_OPPORTUNITY", attackerId: flankLeft });
  await play(opponent, { type: "PASS_PRIORITY" });
  await play(actor, { type: "PASS_PRIORITY" });
  await play(opponent, { type: "END_ACTION_PHASE" });
  await play(opponent, { type: "SUBMIT_BATTLE_LAYOUT", layout: { vanguard:null, flankLeft:null, flankRight:null, rear:lash } });
  await play(opponent, { type: "PASS_ATTACK_OPPORTUNITY", attackerId: lash });
  await play(actor, { type: "PASS_PRIORITY" });
  await play(opponent, { type: "PASS_PRIORITY" });
  expect(room.snapshot.players[actor].baseCards).toEqual([source]);
  room.observe(observer, "public", "watch");
  const before = room.snapshot.players[actor];
  const [drawn, ...covers] = before.deck.slice(0, 3);
  const move = await play(actor, { type: "MOVE_BATTLE_BASE", cardId: source, from: "base", destination: "vanguard" });
  const pending = room.snapshot;
  const choices = [...before.hand, drawn];
  expect(pending.cards[drawn].cardNo).toBe("SD04-008");
  expect(pending.decision).toMatchObject({
    kind: "EFFECT_TARGETS", actor, choices,
    continuation: {
      kind: "RESUME_TRIGGER_EFFECT_TARGETS",
      effect: { effectId: "run-and-search-discard", sourceCardId: source },
      remainingEffects: [{ effectId: "spider-nemesis-lash-move", sourceCardId: lash }],
    },
  });
  const own = connections.view(`p${actor}`, "STATE_UPDATED_V2");
  expect(own.pendingDecision).toMatchObject({ actor, choices });
  expect(own.decisionCards.map(card => card.instanceId)).toEqual(choices);
  expect(JSON.stringify(own.pendingDecision)).not.toMatch(/remainingEffects|afterOrder|triggerEvent|operations|spider-nemesis-lash-move/);

  function expectPrivate(id: string, type: string) {
    const view = connections.view(id, type);
    expect(view.pendingDecision).toBeNull();
    expect(view.decisionCards).toEqual([]);
    expect(view.players[actor].hand).toEqual([]);
    expect(view.players[actor].field.vanguard[0]).toMatchObject({ instanceId: source, power: 2500, effectivePower: 2500 });
    const payload = JSON.stringify(connections.latest.get(id));
    expect(payload).not.toMatch(/remainingEffects|afterOrder|run-and-search-discard|spider-nemesis-lash-move/);
    for (const cardId of [...choices, ...covers]) expect(payload).not.toContain(cardId);
  }
  expectPrivate(`p${opponent}`, "STATE_UPDATED_V2");
  expectPrivate("public", "OBSERVED_STATE_UPDATED_V2");
  room.disconnect(actor, players[actor].connection!);
  await room.prepareForShutdown();
  const [record] = await persistence.loadRecoverableMatches();
  expect(record.checkpoints.at(-1)?.state.decision).toEqual(pending.decision);
  const kernel = new GameCoreKernelPortV2();
  const recovery = recoverMatchV2(JSON.parse(JSON.stringify(record)), catalog, kernel);
  expect(recovery.state).toEqual(pending);
  const restarted = new MatchRoomV2({ ...options, recovery });
  await restarted.resume(opponent, { connectionId: "peer", generation: 2 }, "resume-peer");
  await restarted.resume(actor, { connectionId: "owner", generation: 2 }, "resume-owner");
  restarted.observe(observer, "public", "watch-again");
  expectPrivate("peer", "RESUME_OK_V2");
  expectPrivate("public", "OBSERVE_OK_V2");
  expect(connections.view("owner", "RESUME_OK_V2")).toEqual(own);
  await submit(restarted, actor, { ...move, requestId: "retry-move" });
  expect(connections.latest.get("owner")).toMatchObject({ type: "COMMAND_ACCEPTED_V2", events: [], state: own });
  const answer = envelope(restarted, "discard-drawn", {
    type: "ANSWER_DECISION", decisionId: own.pendingDecision!.id, cardIds: [drawn],
  });
  await submit(restarted, actor, answer);
  const resolved = restarted.snapshot;
  expect(resolved.decision).toBeNull();
  expect(resolved.players[actor].hand).toEqual(before.hand);
  expect(resolved.players[actor].retreat).toEqual([drawn]);
  expect(resolved.players[actor].baseCovered).toEqual(covers);
  expect(resolved.players[actor].deck).toEqual(before.deck.slice(3));
  const events = persistence.events.get(room.id)!.at(-1)!.events;
  expect(events.flatMap(event => event.type === "EFFECT_PRESENTED" ? [event.effectId] : [])).toEqual([
    "run-and-search-discard", "strategic-retreat-zemo", "spider-nemesis-lash-move",
  ]);
  for (const [id, type] of [["peer", "STATE_UPDATED_V2"], ["public", "OBSERVED_STATE_UPDATED_V2"]]) {
    const view = connections.view(id, type);
    expect(view.players[actor].field.vanguard[0]).toMatchObject({ instanceId: source, power: 2500, effectivePower: 1500 });
    expect(view.players[actor]).toMatchObject({ hand: [], baseCovered: [], baseCoveredCount: 2 });
    const payload = JSON.stringify(connections.latest.get(id));
    for (const cardId of [...before.hand, ...covers]) expect(payload).not.toContain(cardId);
  }
  expect(restarted.journalSnapshot).toHaveLength(21);
  expect(rebuildGameV2(restarted.replayInput, restarted.journalSnapshot)).toEqual(resolved);
  const [updated] = await persistence.loadRecoverableMatches();
  expect(recoverMatchV2(updated, catalog, kernel).state).toEqual(resolved);
  await restarted.prepareForShutdown();
});

it("EB01-007 混选在检查点恢复后仍按费用提示落点，私有候选不外泄，重试只提交一次", async () => {
  const catalog: CardDatabase = JSON.parse(readFileSync(new URL("../../public/cards.json", import.meta.url), "utf8"));
  const connections = new Messages();
  const persistence = new InMemoryMatchStoreV2();
  const players = participants(catalog);
  const options = { id: "mind-resonance-recovery", mode: "private" as const, catalog, players, persistence, connections };
  // This seed gives the second player two Visions and two Thors without manipulating game state.
  const room = new MatchRoomV2({ ...options, seed: "private-choice-26" });
  await room.sendInitial();
  const opponent = room.snapshot.firstPlayer;
  const actor = opponent === 0 ? 1 : 0;
  const play = async (seat: PlayerIndex, command: GameCommandV2Message) => {
    const message = envelope(room, `step-${room.currentRevision}`, command);
    await submit(room, seat, message);
    expect(connections.latest.get(`p${seat}`)).toMatchObject({ type: "STATE_UPDATED_V2", acceptedCommandId: message.commandId });
    return message;
  };
  await play(opponent, { type: "SUBMIT_MULLIGAN", cardIds: [] });
  await play(actor, { type: "SUBMIT_MULLIGAN", cardIds: [] });
  await play(opponent, { type: "END_ACTION_PHASE" });
  await play(actor, { type: "PASS_PRIORITY" });
  await play(opponent, { type: "PASS_PRIORITY" });

  const start = room.snapshot;
  const hand = (no: string) => start.players[actor].hand.filter(id => start.cards[id].cardNo === no);
  const [source, rear] = hand("EB01-007");
  const [base, replacement] = hand("SD02-012");
  const [covered] = hand("SD02-016");
  await play(actor, { type: "SUMMON_CHARACTER", cardId: source, destination: "vanguard" });
  await play(actor, { type: "SUMMON_CHARACTER", cardId: base, destination: "base" });
  await play(actor, { type: "SUMMON_CHARACTER", cardId: rear, destination: "rear" });
  const observer = { connectionId: "public", generation: 1 };
  room.observe(observer, "public", "watch");
  const drawn = room.snapshot.players[actor].deck[0];
  const deploy = await play(actor, { type: "DEPLOY_BASE", cardId: covered });
  const deployed = { type: "BASE_DEPLOYED", actor, drawnCount: 1 };
  const privateEvent = { ...deployed, cardId: covered };
  expect(connections.latest.get(`p${actor}`)).toHaveProperty("events", [privateEvent]);
  expect(persistence.events.get(room.id)?.at(-1)?.events).toEqual([privateEvent]);
  expect(room.snapshot.players[actor].hand).toContain(drawn);
  for (const [id, type] of [[`p${opponent}`, "STATE_UPDATED_V2"], ["public", "OBSERVED_STATE_UPDATED_V2"]]) {
    const view = connections.view(id, type);
    expect(view.players[actor]).toMatchObject({ hand: [], baseCovered: [], baseCoveredCount: 1 });
    const message = connections.latest.get(id);
    expect.soft(message, id).toHaveProperty("events", [deployed]);
    const payload = JSON.stringify(message);
    expect.soft(payload.includes(covered), id).toBe(false);
    expect.soft(payload.includes(drawn), id).toBe(false);
  }

  await play(actor, { type: "ACTIVATE_EFFECT", sourceCardId: source, effectId: "mind-resonance" });
  const pending = room.snapshot;
  const own = connections.view(`p${actor}`, "STATE_UPDATED_V2");
  expect(own.pendingDecision).toMatchObject({ kind: "EFFECT_TARGETS", actor, min: 1, max: 3, choiceKind: "mixed" });
  expect(own.players[opponent].hand).toEqual([]);
  expect(own.players[actor].baseCovered.map(card => card.instanceId)).toEqual([covered]);
  expect(own.decisionCards.map(card => card.instanceId)).toContain(replacement);
  const destinations = (id: string) => own.decisionCards.find(card => card.instanceId === id)?.destinationChoices;
  expect(destinations(base)).toEqual(["zone:flankLeft", "zone:flankRight"]);
  expect(destinations(rear)).toEqual(["zone:flankLeft", "zone:flankRight", "zone:rear"]);

  function expectHidden(connectionId: string, type: string) {
    const view = connections.view(connectionId, type);
    expect(view.pendingDecision).toBeNull();
    expect(view.decisionCards).toEqual([]);
    expect(view.players[actor]).toMatchObject({ hand: [], baseCovered: [], baseCoveredCount: 1 });
    const message = JSON.stringify(connections.latest.get(connectionId));
    for (const id of [...pending.players[actor].hand, covered]) expect(message).not.toContain(id);
    if (view.viewer === "public") {
      expect(view.players[opponent].hand).toEqual([]);
      expect(view.legalActions).toEqual([]);
    }
  }
  expectHidden(`p${opponent}`, "STATE_UPDATED_V2");
  expectHidden("public", "OBSERVED_STATE_UPDATED_V2");

  const decisionId = own.pendingDecision!.id;
  const answer = (id: string, destination: string) => envelope(room, id, {
    type: "ANSWER_DECISION", decisionId, cardIds: [base, replacement, destination],
  });
  // A field character could vacate rear, but paying with a BASE card cannot.
  const invalid = answer("wrong-zone", "zone:rear");
  await submit(room, actor, invalid);
  expect(connections.latest.get(`p${actor}`)).toMatchObject({ type: "COMMAND_REJECTED_V2", code: "INVALID_TARGET" });
  expect(room.snapshot).toEqual(pending);
  const valid = answer("place", "zone:flankLeft");
  room.disconnect(actor, players[actor].connection!);
  await room.prepareForShutdown();
  const [record] = await persistence.loadRecoverableMatches();
  expect(record.checkpoints.at(-1)?.state.decision).toEqual(pending.decision);
  const recovery = recoverMatchV2(record, catalog, new GameCoreKernelPortV2());
  const restarted = new MatchRoomV2({ ...options, recovery });
  await restarted.resume(opponent, { connectionId: "other", generation: 2 }, "reconnect-other");
  expectHidden("other", "RESUME_OK_V2");
  await restarted.resume(actor, { connectionId: "owner", generation: 2 }, "reconnect-owner");
  const resumed = connections.view("owner", "RESUME_OK_V2");
  expect(resumed.pendingDecision).toEqual(own.pendingDecision);
  expect(resumed.decisionCards).toEqual(own.decisionCards);
  expect(resumed.stateHash).toEqual(own.stateHash);
  restarted.observe(observer, "public", "watch-again");
  expectHidden("public", "OBSERVE_OK_V2");

  // A delayed retry of the prior deployment must neither replay its private event nor replace the pending choice.
  await submit(restarted, actor, { ...deploy, requestId: "retry-deploy" });
  expect(connections.latest.get("owner")).toMatchObject({
    type: "COMMAND_ACCEPTED_V2", commandId: deploy.commandId, events: [],
    state: { stateHash: own.stateHash, pendingDecision: own.pendingDecision },
  });
  expectHidden("other", "RESUME_OK_V2");
  expectHidden("public", "OBSERVE_OK_V2");
  expect(restarted.snapshot).toEqual(pending);
  await submit(restarted, actor, { ...invalid, requestId: "retry-invalid" });
  expect(connections.latest.get("owner")).toMatchObject({ type: "COMMAND_REJECTED_V2", code: "INVALID_TARGET" });
  expect(restarted.snapshot).toEqual(pending);
  await submit(restarted, actor, valid);
  const resolved = restarted.snapshot;
  expect(resolved.decision).toBeNull();
  expect(resolved.players[actor].retreat).toEqual([base]);
  expect(resolved.players[actor].field.flankLeft).toEqual([replacement]);
  expect(resolved.players[actor].baseCovered).toEqual([covered]);
  expect(resolved.usage.effectUseKeysThisTurn).toContain(`${source}:mind-resonance`);
  for (const [id, type] of [["other", "STATE_UPDATED_V2"], ["public", "OBSERVED_STATE_UPDATED_V2"]]) {
    const view = connections.view(id, type);
    expect(view.players[actor].field.flankLeft[0].instanceId).toBe(replacement);
    expect(view.players[actor].hand).toEqual([]);
    for (const hidden of [...resolved.players[actor].hand, covered]) expect(JSON.stringify(connections.latest.get(id))).not.toContain(hidden);
  }
  await submit(restarted, actor, { ...valid, requestId: "retry-accepted" });
  expect(connections.latest.get("owner")).toMatchObject({ type: "COMMAND_ACCEPTED_V2", commandId: "place", events: [] });
  expect(restarted.snapshot).toEqual(resolved);
  expect(restarted.journalSnapshot.filter(entry => entry.commandId === "place")).toHaveLength(1);
  expect(persistence.commandResults.get(room.id)?.filter(entry => entry.commandId === "wrong-zone")).toHaveLength(1);
  expect(rebuildGameV2(restarted.replayInput, restarted.journalSnapshot)).toEqual(resolved);
  await restarted.prepareForShutdown();
});

it("BP01-112 在线随机撤退不向玩家发选卡请求，终局回放按席位保留部署隐私", async () => {
  const catalog: CardDatabase = JSON.parse(readFileSync(new URL("../../public/cards.json", import.meta.url), "utf8"));
  const players = participants(catalog, "SD04", "BP01-112-R");
  const connections = new Messages();
  const persistence = new InMemoryMatchStoreV2();
  const room = new MatchRoomV2({ id: "cover", mode: "casual", seed: "base3", players, catalog, connections, persistence });
  await room.sendInitial();
  const owner = room.snapshot.firstPlayer;
  const chooser = owner === 1 ? 0 : 1;
  room.observe({ connectionId: "public", generation: 1 }, "public", "watch-cover");
  const play = async (seat: PlayerIndex, command: GameCommandV2Message) => {
    const next = envelope(room, "play-" + room.currentRevision, command);
    await submit(room, seat, next);
    expect(connections.latest.get("p" + seat)).toMatchObject({ type: "STATE_UPDATED_V2", acceptedCommandId: next.commandId });
  };
  await play(owner, { type: "SUBMIT_MULLIGAN", cardIds: [] });
  await play(chooser, { type: "SUBMIT_MULLIGAN", cardIds: [] });
  const covered = room.snapshot.players[owner].hand[0];
  await play(owner, { type: "DEPLOY_BASE", cardId: covered });
  await play(owner, { type: "END_ACTION_PHASE" });
  await play(chooser, { type: "PASS_PRIORITY" });
  await play(owner, { type: "PASS_PRIORITY" });
  for (const recipient of ["p" + chooser, "public"]) {
    expect(JSON.stringify(connections.latest.get(recipient))).not.toContain(covered);
  }
  const start = room.snapshot;
  const source = start.players[chooser].hand.find(id => start.cards[id].cardNo === "BP01-112")!;
  await play(chooser, { type: "SUMMON_CHARACTER", cardId: source, destination: "vanguard" });
  const view = connections.view("p" + chooser, "STATE_UPDATED_V2");
  expect(view.pendingDecision).toBeNull();
  expect(view.decisionCards).toEqual([]);
  expect(room.snapshot.players[owner].baseCovered).toEqual([]);
  expect(room.snapshot.players[owner].retreat).toContain(covered);
  expect(rebuildGameV2(room.replayInput, room.journalSnapshot)).toEqual(room.snapshot);
  room.surrender(owner, room.players[owner].connection!);
  await room.whenIdle();
  const replay = new ReplayServiceV2(persistence, catalog);
  for (const viewer of [{ kind: "public" }, { kind: "player", userId: players[chooser].userId }, { kind: "referee" }] as const) {
    const doc = await replay.load(room.id, viewer);
    expect(doc.events.flat().find(event => event.type === "BASE_DEPLOYED")).toEqual({
      type: "BASE_DEPLOYED", actor: owner, drawnCount: 1, ...(viewer.kind === "referee" ? { cardId: covered } : {}),
    });
  }
});
