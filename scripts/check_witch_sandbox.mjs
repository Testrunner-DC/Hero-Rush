// Independent end-to-end command check using the compiled sandbox and actual catalog.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PROTOCOL_VERSION_V2, ServerMessageV2Schema, SandboxCommandPayloadV2Schema } from "@hero-rush/protocol";
import { loadCardCatalog } from "../server/dist/catalog.js";
import { SandboxRoomV2 } from "../server/dist/game/SandboxRoomV2.js";

const catalog = await loadCardCatalog();
const deck = JSON.parse(readFileSync(new URL("../public/precon_sd03.json", import.meta.url))).cards;
const player = { deck, rushDeck: Array(9).fill(catalog.cards.find(c => c.card_type === 2).id), name: "gm" };
for (const witch of ["SD03-018","BP01-085"]) {
  for (const scenario of ["fresh","moved","blocked","full"]) {
    let reply, n = 0;
    const ws = { readyState: 1, send(data) { reply = ServerMessageV2Schema.parse(JSON.parse(data)); } };
    const room = new SandboxRoomV2({ ownerUserId: "test", seed: "witch", catalog, ws, players: [player,player], openingOrder: "first" });
    room.sendCreated("open");
    async function command(payload) {
      const revision = reply.revision;
      reply = null;
      room.enqueue({ type: "SANDBOX_COMMAND_V2", requestId: String(++n), matchId: room.id, commandId: "review" + n,
        expectedRevision: revision, protocolVersion: PROTOCOL_VERSION_V2, payload: SandboxCommandPayloadV2Schema.parse(payload) });
      await room.whenIdle();
      assert.ok(reply.state, reply.message);
    }
    const gm = edit => command({ kind: "GM", edit: { actor: 0, ...edit } });
    const place = (zone, no, summon = false, count = 1) => gm({ op: "place", zone, summon,
      source: { definition: catalog.cards.find(c => c.card_no === no).id, count } });
    const answer = (...cardIds) => command({ kind: "GAME", actor: 0, command: {
      type: "ANSWER_DECISION", decisionId: reply.state.pendingDecision.id, cardIds,
    } });
    const side = () => reply.state.players[0];
    await command({ kind: "FINISH_MULLIGAN" });
    await gm({ op: "jump", turn: 5, phase: "ACTION" });
    await place("baseCards", witch);
    await place("retreat","SD01-008");
    const cost = side().retreat[0].instanceId;
    if (scenario === "moved") {
      await place("baseCards","SD03-006");
      await command({ kind: "GAME", actor: 0, command: { type: "MOVE_BATTLE_BASE",
        cardId: side().baseCards[1].instanceId, from: "base", destination: "flankLeft" } });
    } else await place("flankLeft","SD03-006",scenario === "fresh");
    const hawk = side().field.flankLeft[0].instanceId;
    if (scenario === "full") await place("baseCovered","SD01-007",false,5);
    if (scenario === "blocked") await gm({ op: "movement", card: hawk, blocked: true });
    await gm({ op: "jump", turn: 5, phase: "END_TRIGGER" });
    await answer("resolve");
    assert.ok(reply.state.pendingDecision.choices.includes(cost));
    assert.ok(!reply.state.pendingDecision.choices.includes(hawk));
    await answer(cost);
    assert.equal(side().void[0].instanceId, cost);
    const legal = scenario === "fresh" || scenario === "moved";
    assert.equal(reply.state.pendingDecision.choices.includes(hawk), legal, witch + " " + scenario);
    if (legal) {
      await answer(hawk, "zone:base");
      assert.ok(side().baseCards.some(c => c.instanceId === hawk));
    }
  }
  console.log(witch, "passed: cost first, newly summoned, moved, movement forbidden and full base");
}
