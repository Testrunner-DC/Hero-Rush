import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import WebSocket from "ws";
import { GameCommandV2Schema, PROTOCOL_VERSION_V2, SandboxCommandPayloadV2Schema, ServerMessageV2Schema,
  type GmEdit, type SandboxCommandPayloadV2Message } from "@hero-rush/protocol";
import { loadCardCatalog } from "../src/catalog.js";
import { SandboxRoomV2 } from "../src/game/SandboxRoomV2.js";
import { puzzles,solved } from "../../src/battle-v2/puzzles";

const catalog = await loadCardCatalog();
const card = (no: string) => catalog.cards.find(c => c.card_no === no)!.id;
type Place = Extract<GmEdit, { op: "place" }>;
async function practice(seed = "gm", opponent?: "easy") {
  const deck = JSON.parse(readFileSync(new URL("../../public/precon_sd01.json", import.meta.url), "utf8")).cards;
  const p = { deck, rushDeck: Array(9).fill(catalog.cards.find(c => c.card_type === 2)!.id), name: "test" };
  let reply: any, current: any, n = 0;
  const ws = { readyState: WebSocket.OPEN, send(raw: string) {
    reply = ServerMessageV2Schema.parse(JSON.parse(raw));
    if (reply.state) current = reply;
  } } as unknown as WebSocket;
  const room = new SandboxRoomV2({ ownerUserId: "gm", seed, catalog, ws, players: [p,p], openingOrder: "first", opponent });
  room.sendCreated("open");
  async function play(payload: SandboxCommandPayloadV2Message, error?: string) {
    reply = null;
    room.enqueue({ type: "SANDBOX_COMMAND_V2", requestId: String(++n), matchId: room.id, commandId: "cmd" + n,
      expectedRevision: current.revision, protocolVersion: PROTOCOL_VERSION_V2, payload: SandboxCommandPayloadV2Schema.parse(payload) });
    await room.whenIdle();
    if (error) expect(reply).toMatchObject({ code: error, stateHash: current.stateHash });
    else expect(reply?.state, reply?.message).toBeDefined();
    return reply;
  }
  const gm = (edit: GmEdit, error?: string) => play({ kind: "GM", edit }, error);
  const place = (zone: Place["zone"], no = "SD01-007", count = 1, summon = false, error?: string) =>
    gm({ op: "place", zone, actor: 0, source: { definition: card(no), count }, summon }, error);
  const answer = (...cardIds: string[]) => play({ kind: "GAME", actor: current.state.pendingDecision.actor,
    command: { type: "ANSWER_DECISION", decisionId: current.state.pendingDecision.id, cardIds } });
  if (!opponent && !seed.startsWith("lesson:")) await play({ kind: "FINISH_MULLIGAN" });
  return { gm, place, play, answer, get now() { return current; }, get p() { return current.state.players[0]; } };
}

describe("manual editor", () => {
  it.each(puzzles)("sets up and solves $id through legal commands", async puzzle=>{
    const g=await practice("lesson:"+puzzle.id);
    for(const step of puzzle.setup)await g.play(step);
    const game=(command:any)=>g.play({kind:"GAME",actor:g.now.state.viewer,command});
    const id=()=>g.p.hand[0].instanceId;
    const front=()=>g.p.field.vanguard[0].instanceId;
    const layout=(vanguard:string)=>game({type:"SUBMIT_BATTLE_LAYOUT",layout:{vanguard,rear:null,flankLeft:null,flankRight:null}});
    switch(puzzle.id){
      case "opening":await game({type:"SUBMIT_MULLIGAN",cardIds:[id()]});break;
      case "deploy":await game({type:"DEPLOY_BASE",cardId:id()});break;
      case "call":await game({type:"SUMMON_CHARACTER",cardId:id(),destination:"vanguard",paymentCardIds:[]});break;
      case "move":await game({type:"MOVE_BATTLE_BASE",cardId:g.p.baseCards[0].instanceId,from:"base",destination:"vanguard"});break;
      case "layout":await layout(g.p.field.flankLeft[0].instanceId);break;
      case "breach":case "response":{
        await layout(front());
        const a=g.now.state.legalActions.find((a:any)=>a.type==="DECLARE_ATTACK");
        await game({type:"DECLARE_ATTACK",attackerId:front(),target:a.targets[0]});
        await game({type:"PASS_PRIORITY"});
        if(puzzle.id==="breach"){await game({type:"PASS_PRIORITY"});expect(g.now.state.winner).toBe(0);break;}
      }
      case "attach":{
        const act=g.now.state.legalActions.find((a:any)=>a.type==="ACTIVATE_EFFECT");
        expect(act).toBeTruthy();
        await game({type:"ACTIVATE_EFFECT",sourceCardId:act.sourceCardId,effectId:act.effectIds[0]});
        if(g.now.state.pendingDecision)await g.answer(front());
        break;
      }
    }
    expect(solved(puzzle,g.now.events,g.p.field.vanguard[0]?.instanceId)).toBe(true);
    if (puzzle.event==="CARD_ATTACHED") {
      expect(solved(puzzle,g.now.events,"different-host")).toBe(false);
    }
  });
  it("does not grant lesson progress for a different seat or a different action",()=>{
    const topic=(id:typeof puzzles[number]["id"])=>puzzles.find(p=>p.id===id)!;
    expect(solved(topic("opening"),[{type:"MULLIGAN_SUBMITTED",actor:1,replacedCount:1}],undefined)).toBe(false);
    expect(solved(topic("opening"),[{type:"MULLIGAN_SUBMITTED",actor:0,replacedCount:0}],undefined)).toBe(false);
    expect(solved(topic("call"),[{type:"CHARACTER_SUMMONED",actor:0,cardId:"a",destination:"vanguard",
      paymentCardIds:[],summonKind:"turn_response"}],"a")).toBe(false);
    expect(solved(topic("move"),[{type:"BATTLE_BASE_MOVED",actor:0,cardId:"a",from:"base",destination:"vanguard",
      sourceCardId:"effect"}],"a")).toBe(false);
  });
  it("preserves a pending Scarlet Witch selection, both destinations, deck order and RNG across rooms", async () => {
    const g = await practice();
    await g.place("vanguard", "SD03-018");
    await g.place("baseCards");
    await g.place("retreat", "SD01-008", 2);
    const field = g.p.field.vanguard[0].instanceId, base = g.p.baseCards[0].instanceId, cost = g.p.retreat[1].instanceId;
    await g.gm({ op: "jump", actor: 0, turn: 3, phase: "END_TRIGGER" });
    expect(g.now.state.pendingDecision.kind).toBe("OPTIONAL_EFFECT");
    await g.answer("resolve");
    expect(g.now.state.pendingDecision.choices).toContain(cost);
    const file = (await g.play({ kind: "EXPORT_CASE" })).sandboxHistory.caseFile;
    const h = await practice("other");
    for (const bad of [file.slice(1), file.replace("practice-1","practice-0"), file.replace('"data":"','"data":"x')])
      await h.play({ kind: "IMPORT_CASE", file: bad }, "INVALID_CASE");
    await h.play({ kind: "IMPORT_CASE", file });
    expect(h.now.state.matchId).not.toBe(g.now.state.matchId);
    expect(h.now.sandboxHistory.opening.players[0].deck).toHaveLength(50);
    expect(h.now.sandboxHistory.opening.players[1].rushDeck).toHaveLength(9);
    expect(h.now.state.pendingDecision).toEqual(g.now.state.pendingDecision);
    expect(h.now.state.players).toEqual(g.now.state.players);
    await h.play({ kind: "HISTORY", direction: "undo" });
    expect(h.now.practiceSeed).toBe("other");
    await h.play({ kind: "HISTORY", direction: "redo" });
    expect(h.now.practiceSeed).toBe("gm");
    for (const game of [g,h]) {
      await game.answer(cost);
      expect(game.p.void[0].instanceId).toBe(cost);
      expect(game.now.state.pendingDecision.choices).toEqual(expect.arrayContaining([field, base, "zone:base", "zone:rear"]));
      await game.answer(base, "zone:rear");
      expect(game.p.field.rear[0].instanceId).toBe(base);
      await game.gm({ op: "shuffle", actor: 1 });
    }
    expect(h.now.sandboxHistory.decks).toEqual(g.now.sandboxHistory.decks);
  });
  it("places silently or resolves entry, never overwrites an occupied zone, handles attachments", async () => {
    const g = await practice();
    await g.place("baseCovered", "SD01-007", 2);
    await g.place("baseCards", "SD01-007", 5, false, "INVALID_GM_EDIT");
    await g.place("vanguard", "SD01-005");
    expect(g.now.events).toEqual([]);
    const host = g.p.field.vanguard[0].instanceId;
    await g.place("vanguard", "SD01-005", 1, true, "INVALID_GM_EDIT");
    await g.gm({ op: "place", actor: 0, host, zone: "attached", source: { definition: card("SD01-008"), count: 2 }, summon: false });
    expect(g.now.state.attachments[host]).toHaveLength(2);
    await g.gm({ op: "remove", actor: 0, card: host });
    expect(g.p.retreat).toHaveLength(2);
    await g.place("vanguard", "SD01-005", 1, true);
    expect(g.now.state.pendingDecision.kind).toBe("OPTIONAL_EFFECT");
    expect(g.now.state.actionUsage.summonsUsed).toBe(0);
    await g.answer("skip");
  });
  it("can edit both boards, attack, undo, reach nine and clear timeline", async () => {
    const g = await practice();
    await g.gm({ op: "actions", actor: 0, summons: 3, deployments: 1 }, "INVALID_GM_EDIT");
    await g.gm({ op: "jump", actor: 1, turn: 2, phase: "ACTION" });
    await g.gm({ op: "actions", actor: 1, summons: 1, deployments: 0 });
    expect(g.now.state.actionUsage.summonsUsed).toBe(2);
    await g.gm({ op: "place", actor: 1, zone: "vanguard", source: { definition: card("SD01-008"), count: 1 }, summon: false });
    const role = () => g.now.state.players[1].field.vanguard[0];
    const who = { actor: 1 as const, card: role().instanceId };
    await g.gm({ op: "values", ...who, power: 3800, level: 2, range: 3 });
    expect(role().power).toBe(3800);
    await g.gm({ op: "keyword", ...who, keyword: "combo", grant: true });
    expect(role().keywords).toContain("combo");
    await g.gm({ op: "movement", ...who, blocked: true });
    await g.gm({ op: "movement", ...who, blocked: false });
    await g.gm({ op: "attacks", ...who, remaining: 0 });
    expect(g.now.state.players[1].exhaustedCardIds).toContain(who.card);
    await g.gm({ op: "attacks", ...who, remaining: 2 });
    await g.gm({ op: "attack", ...who });
    expect(g.now.state.flow.kind).toBe("BATTLE_ATTACK");
    await g.play({ kind: "HISTORY", direction: "undo" });
    const rush = catalog.cards.find(c => c.card_type === 2 && c.card_no.startsWith("SD02"))!;
    await g.gm({ op: "rush", actor: 1, zone: "timeline", definition: rush.id, count: 3 });
    expect(g.now.state.players[1].timeline.map((c: any) => c.definitionId)).toEqual(Array(3).fill(rush.id));
    await g.gm({ op: "timeline", actor: 1, count: 8 });
    await g.gm({ op: "timeline", actor: 1, count: 9 });
    expect(g.now.state.winner).toBe(1);
    await g.play({ kind: "HISTORY", direction: "undo" });
    await g.gm({ op: "clear", actor: 1, zone: "timeline" });
    expect(g.now.state.players[1].rushDeckCount).toBe(9);
  });
  it("uses the selected deck ends, moves the same instance and rejects invalid edits without consuming history", async () => {
    const g = await practice();
    await g.place("top", "SD01-008", 2);
    await g.place("bottom", "SD01-009");
    const deck = g.now.sandboxHistory.decks[0];
    expect(deck.at(-1).definitionId).toBe(card("SD01-009"));
    await g.play({ kind: "ATOMIC", operations: [{ kind: "DRAW", actor: 0, count: 2 }] });
    expect(g.p.hand.slice(-2).map((c: any) => c.instanceId)).toEqual(deck.slice(0,2).map((c: any) => c.instanceId));
    const [a,b] = g.p.hand.slice(-2).map((c: any) => c.instanceId);
    await g.play({ kind: "ATOMIC", operations: [{ kind: "DISCARD", cardIds: [a,b] }] });
    await g.play({ kind: "ATOMIC", operations: [{ kind: "BANISH", cardIds: [a,b] }] });
    expect(g.p.void).toHaveLength(2);
    await g.gm({ op: "place", actor: 0, source: { card: a }, zone: "baseCovered", summon: false });
    expect(g.p.baseCovered[0].instanceId).toBe(a);
    await g.gm({ op: "place", actor: 0, source: { card: a }, zone: "attached", host: a, summon: false }, "INVALID_GM_EDIT");
    await g.play({ kind: "HISTORY", direction: "undo" });
    expect(g.p.void).toHaveLength(2);
    await g.gm({ op: "clear", actor: 0, zone: "void" });
    expect(g.p.void).toHaveLength(0);
  });
  it("does not grant practice opponents or online commands editor privileges", async () => {
    const g = await practice("bot","easy");
    expect(g.now.sandboxHistory.decks).toBeUndefined();
    await g.play({ kind: "EXPORT_CASE" }, "MANUAL_ONLY");
    await g.play({ kind: "IMPORT_CASE", file: "{}" }, "MANUAL_ONLY");
    await g.gm({ op: "shuffle", actor: 1 }, "MANUAL_ONLY");
    expect(GameCommandV2Schema.safeParse({ type: "GM", edit: { op: "shuffle", actor: 1 } }).success).toBe(false);
  });
});
