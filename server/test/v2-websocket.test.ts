import {RewardService} from "../src/rewards/service.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { readFile } from "node:fs/promises";
import { PROTOCOL_VERSION_V2, ServerMessageV2Schema } from "@hero-rush/protocol";
import { createGameServer } from "../src/index.js";
import { loadCardCatalog } from "../src/catalog.js";
import { InMemoryMatchStoreV2 } from "../src/store/matchStoreV2.js";

type Message = Record<string, any> & { type: string };

async function confirmRoom(host:V2Client,guest:V2Client) {
  const [left,right] = await Promise.all([host,guest].map(c=>c.waitFor("PRIVATE_ROOM_STATE_V2")));
  expect(left.room.members).toEqual(right.room.members);
  expect(left.room.members.map((m:{ready:boolean})=>m.ready)).toEqual([false,false]);
  const {epoch,roomCode}=left.room;
  for(const c of [host,guest]) c.send({type:"PRIVATE_ROOM_ACTION_V2",protocolVersion:2,
    roomCode,epoch,requestId:"confirm",action:{kind:"ready",ready:true}});
}

async function chooseSecond(players: readonly V2Client[], opening: readonly Message[]) {
  const chooser = opening[0].state.flow.actor;
  for (const [seat, message] of opening.entries()) {
    expect(message.state.flow.kind).toBe("SETUP_ORDER");
    expect(message.state.availableActions).toEqual(seat === chooser ? ["CHOOSE_ORDER"] : []);
    for (const player of message.state.players) expect(player).toMatchObject({ hand: [], handCount: 0, deckCount: 50 });
  }
  const command = { type:"GAME_COMMAND_V2", protocolVersion:PROTOCOL_VERSION_V2,
    requestId:"coin", matchId:opening[0].matchId, commandId:"choose", expectedRevision:0,
    command:{type:"CHOOSE_ORDER",order:"second"} };
  players[1-chooser].send(command);
  await players[1-chooser].waitFor("COMMAND_REJECTED_V2");
  players[chooser].send(command);
  const updates = await Promise.all(players.map(player => player.waitFor("STATE_UPDATED_V2")));
  for (const [seat, message] of updates.entries()) {
    expect(message.state.firstPlayer).toBe(1-chooser);
    expect(message.state.players[seat].hand).toHaveLength(6);
    expect(message.state.players[1-seat].hand).toEqual([]);
  }
  return updates;
}

class V2Client {
  readonly ws: WebSocket;
  private readonly buffered: Message[] = [];
  private readonly waiters: Array<{
    type: string;
    resolve: (message: Message) => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }> = [];

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.on("message", (raw) => {
      const message = JSON.parse(raw.toString()) as Message;
      ServerMessageV2Schema.parse(message);
      const index = this.waiters.findIndex((waiter) => waiter.type === message.type);
      if (index >= 0) {
        const waiter = this.waiters.splice(index, 1)[0];
        clearTimeout(waiter.timer);
        waiter.resolve(message);
      } else {
        this.buffered.push(message);
      }
    });
  }

  static async connect(url: string): Promise<V2Client> {
    const ws = new WebSocket(url);
    await new Promise<void>((resolve, reject) => {
      ws.once("open", () => resolve());
      ws.once("error", reject);
    });
    return new V2Client(ws);
  }

  send(message: object): void {
    this.ws.send(JSON.stringify(message));
  }

  waitFor(type: string, timeoutMs = 3000): Promise<Message> {
    const index = this.buffered.findIndex((message) => message.type === type);
    if (index >= 0) return Promise.resolve(this.buffered.splice(index, 1)[0]);
    return new Promise<Message>((resolve, reject) => {
      const timer = setTimeout(() => {
        const waiterIndex = this.waiters.findIndex((waiter) => waiter.timer === timer);
        if (waiterIndex >= 0) this.waiters.splice(waiterIndex, 1);
        reject(new Error(`等待 ${type} 超时`));
      }, timeoutMs);
      this.waiters.push({ type, resolve, reject, timer });
    });
  }

  close(): void {
    this.ws.close();
  }
}

it("单端口预览区分页面、API 和两条对战连接，重复启动不改端口", async () => {
  const options = {
    host: "127.0.0.1", enableBattleV2: true, storeV2: new InMemoryMatchStoreV2(),
    webHandler: (_request, response) => { response.end("local preview"); },
  } satisfies NonNullable<Parameters<typeof createGameServer>[0]>;
  const server = await createGameServer({ ...options, port: 0 });
  const origin = `127.0.0.1:${server.port}`;
  try {
    expect(await (await fetch(`http://${origin}/battle`)).text()).toBe("local preview");
    const health = await fetch(`http://${origin}/api/health`);
    expect(await health.json()).toMatchObject({ service: "hero-rush-authoritative-server", battleV2Enabled: true });
    expect((await fetch(`http://${origin}/api/replays`)).status).toBe(401);
    await expect(createGameServer({ ...options, port: server.port })).rejects.toMatchObject({ code: "EADDRINUSE" });
    const clients = await Promise.all([0, 1].map(() => V2Client.connect(`ws://${origin}/ws/`)));
    await Promise.all(clients.map(async (client, timestamp) => {
      client.send({ type: "PING_V2", protocolVersion: PROTOCOL_VERSION_V2, timestamp });
      expect(await client.waitFor("PONG_V2")).toMatchObject({ timestamp });
    }));
  } finally {
    await server.close();
  }
});

describe("V2 WebSocket M1 端到端", () => {
  let server: Awaited<ReturnType<typeof createGameServer>>;
  let storeV2: InMemoryMatchStoreV2;
  const clients: V2Client[] = [];
  const resumeTokenSecret = "v2-websocket-restart-secret-at-least-32-bytes";

  beforeEach(async () => {
    process.env.ALLOW_GUESTS = "true";
    storeV2 = new InMemoryMatchStoreV2();
    server = await createGameServer({
      trialArt:[],
      port: 0,
      host: "127.0.0.1",
      storeV2,
      enableBattleV2: true,
      disconnectGraceMs: 1000,
      resumeTokenSecret,
      identityVerifier: { async verify(token, id) {
        return {userId: token ?? "guest:"+id, authenticated: !!token, displayName:token};
      } },
    });
  });

  afterEach(async () => {
    clients.forEach((client) => client.close());
    await server.close();
  });

  it("在接入边界拒绝旧客户端协议版本", async () => {
    const client = await V2Client.connect(`ws://127.0.0.1:${server.port}`);
    clients.push(client);
    client.send({ type: "HELLO_V2", protocolVersion: 1 });

    const error = await client.waitFor("ERROR_V2");
    expect(error.code).toBe("INVALID_MESSAGE");
  });

  it("服务进程重启后仍可验证恢复令牌中的稳定身份", async () => {
    const first = await V2Client.connect(`ws://127.0.0.1:${server.port}`);
    clients.push(first);
    first.send({ type: "HELLO_V2", protocolVersion: PROTOCOL_VERSION_V2 });
    const beforeRestart = await first.waitFor("READY_V2");
    await server.close();

    server = await createGameServer({
      port: 0,
      host: "127.0.0.1",
      storeV2,
      enableBattleV2: true,
      disconnectGraceMs: 1000,
      resumeTokenSecret,
      identityVerifier: { async verify(token, id) {
        return {userId: token ?? "guest:"+id, authenticated: !!token, displayName:token};
      } },
    });
    const second = await V2Client.connect(`ws://127.0.0.1:${server.port}`);
    clients.push(second);
    second.send({
      type: "HELLO_V2",
      protocolVersion: PROTOCOL_VERSION_V2,
      resumeToken: beforeRestart.resumeToken,
    });
    const afterRestart = await second.waitFor("READY_V2");
    expect(afterRestart.userId).toBe(beforeRestart.userId);
    expect(afterRestart.authenticated).toBe(beforeRestart.authenticated);
  });

  it("进程重启后恢复活动对局，并保持已接受命令幂等", async () => {
    const catalog = await loadCardCatalog();
    const precon0 = JSON.parse(await readFile(new URL("../../public/precon_sd01.json", import.meta.url), "utf8"));
    const precon1 = JSON.parse(await readFile(new URL("../../public/precon_sd02.json", import.meta.url), "utf8"));
    const rush0 = catalog.cards.find((card) => card.card_type === 2 && card.card_no.startsWith("SD01"))!;
    const rush1 = catalog.cards.find((card) => card.card_type === 2 && card.card_no.startsWith("SD02"))!;
    const connectPair = async () => {
      const url = `ws://127.0.0.1:${server.port}`;
      const pair = [await V2Client.connect(url), await V2Client.connect(url)] as const;
      clients.push(...pair);
      return pair;
    };
    const players = await connectPair();
    players[0].send({ type: "HELLO_V2", protocolVersion: PROTOCOL_VERSION_V2, accessToken:"seat-0" });
    players[1].send({ type: "HELLO_V2", protocolVersion: PROTOCOL_VERSION_V2, accessToken:"seat-1" });
    const ready = [await players[0].waitFor("READY_V2"), await players[1].waitFor("READY_V2")] as const;
    for (const [seat, player] of players.entries()) {
      player.send({
        type: "QUEUE_JOIN_V2",
        protocolVersion: PROTOCOL_VERSION_V2,
        requestId: `restart-queue-${seat}`,
        mode: "casual",

        deckSelection: seat === 0
          ? { deck: precon0.cards, rushDeck: Array(9).fill(rush0.id) }
          : { deck: precon1.cards, rushDeck: Array(9).fill(rush1.id) },
      });
      if (seat === 0) await player.waitFor("QUEUE_STATUS_V2");
    }
    const opening = [await players[0].waitFor("MATCH_FOUND_V2"), await players[1].waitFor("MATCH_FOUND_V2")] as const;
    const found = await chooseSecond(players, opening);
    const firstSeat = found[0].state.firstPlayer as 0 | 1;
    const secondSeat = (firstSeat === 0 ? 1 : 0) as 0 | 1;
    const acceptedCommand = {
      type: "GAME_COMMAND_V2",
      protocolVersion: PROTOCOL_VERSION_V2,
      requestId: "before-restart-request",
      matchId: found[0].matchId,
      commandId: "before-restart-command",
      expectedRevision: 1,
      command: { type: "SUBMIT_MULLIGAN", cardIds: [] },
    } as const;
    players[firstSeat].send(acceptedCommand);
    await players[0].waitFor("STATE_UPDATED_V2");
    await players[1].waitFor("STATE_UPDATED_V2");
    expect(storeV2.events.get(found[0].matchId)).toHaveLength(2);

    await server.close();
    server = await createGameServer({
      port: 0,
      host: "127.0.0.1",
      storeV2,
      enableBattleV2: true,
      disconnectGraceMs: 1000,
      resumeTokenSecret,
      identityVerifier: { async verify(token, id) {
        return {userId: token ?? "guest:"+id, authenticated: !!token, displayName:token};
      } },
    });
    const recoveredPlayers = await connectPair();
    for (const [seat, player] of recoveredPlayers.entries()) {
      player.send({
        type: "HELLO_V2",
        protocolVersion: PROTOCOL_VERSION_V2,
        accessToken: ready[seat].userId,
      });
      await player.waitFor("READY_V2");
      player.send({
        type: "RESUME_MATCH_V2",
        protocolVersion: PROTOCOL_VERSION_V2,
        requestId: `restart-resume-${seat}`,
        matchId: found[0].matchId,
        lastRevision: 2,
      });
    }
    const resumed = [
      await recoveredPlayers[0].waitFor("RESUME_OK_V2"),
      await recoveredPlayers[1].waitFor("RESUME_OK_V2"),
    ] as const;
    expect(resumed[0].revision).toBe(2);
    expect(resumed[1].revision).toBe(2);
    expect(resumed[0].stateHash).toBe(resumed[1].stateHash);

    recoveredPlayers[firstSeat].send({ ...acceptedCommand, requestId: "duplicate-after-restart" });
    expect((await recoveredPlayers[firstSeat].waitFor("COMMAND_ACCEPTED_V2")).revision).toBe(2);
    expect(storeV2.events.get(found[0].matchId)).toHaveLength(2);

    recoveredPlayers[secondSeat].send({
      type: "GAME_COMMAND_V2",
      protocolVersion: PROTOCOL_VERSION_V2,
      requestId: "continue-after-restart",
      matchId: found[0].matchId,
      commandId: "continue-after-restart-command",
      expectedRevision: 2,
      command: { type: "SUBMIT_MULLIGAN", cardIds: [] },
    });
    const continued = await recoveredPlayers[secondSeat].waitFor("STATE_UPDATED_V2");
    expect(continued.revision).toBe(4);
    expect(storeV2.events.get(found[0].matchId)).toHaveLength(3);
  });

  it("requires accounts and keeps private tables out of listings even when invited",async()=>{
    const previous=process.env.BATTLE_PUBLIC_SPECTATING;
    const protocolVersion=PROTOCOL_VERSION_V2;
    const connect=async(accessToken?:string)=>{
      const client=await V2Client.connect("ws://127.0.0.1:"+server.port);
      clients.push(client);
      client.send({type:"HELLO_V2",protocolVersion,accessToken});
      await client.waitFor("READY_V2");
      return client;
    };
    try {
      process.env.BATTLE_PUBLIC_SPECTATING="true";
      const outfits=new RewardService(storeV2,await loadCardCatalog(),undefined,undefined,[],true);
      const faces:string[]=[];
      for(const name of ["Alpha","Viewer"]){
        const wallet=await outfits.sync(name);
        const face=wallet.shop!.catalog.filter(p=>p.tier==="standard")[faces.length];
        const purchase=await outfits.sync(name,undefined,0,{action:"buy",id:face.id,version:wallet.version,price:80,requestId:"order-"+name});
        await outfits.sync(name,undefined,0,{action:"equip",id:face.id,version:purchase.version,slot:"avatar"});
        faces.push(face.id);
      }
      const [a,b,c,guest,twin]=await Promise.all(["Alpha","Bravo","Viewer",undefined,"Alpha"].map(connect));
      const cards=JSON.parse(await readFile(new URL("../../public/precon_sd01.json",import.meta.url),"utf8")).cards;
      const rush=(await loadCardCatalog()).cards.find(card=>card.card_type===2 && card.card_no.startsWith("SD01"))!;
      const base={protocolVersion,requestId:"request"};
      const create={...base,type:"PRIVATE_ROOM_CREATE_V2",deckSelection:{deck:cards,rushDeck:Array(9).fill(rush.id)}};
      const list={...base,type:"LIVE_TABLES_REQUEST_V2",offset:0};
      for(const input of [create,{...create,type:"QUEUE_JOIN_V2",mode:"casual"},list]){
        guest.send(input);
        expect((await guest.waitFor("ERROR_V2")).code).toBe("AUTH_REQUIRED");
      }
      a.send({...create,playerName:"Spoof"});
      expect((await a.waitFor("ERROR_V2")).code).toBe("INVALID_MESSAGE");
      a.send(create);
      const {room:{roomCode}}=await a.waitFor("PRIVATE_ROOM_STATE_V2");
      const join={...create,type:"PRIVATE_ROOM_JOIN_V2",roomCode};
      twin.send(join);
      expect((await twin.waitFor("ERROR_V2")).code).toBe("SELF_MATCH");
      b.send(join);
      const both=async()=>Promise.all([a,b].map(p=>p.waitFor("PRIVATE_ROOM_STATE_V2")));
      const [{room}]=await both();
      expect(room.members.map((m:any)=>m.name)).toEqual(["Alpha","Bravo"]);
      expect(room.members[0].avatar).toEqual(faces[0]);
      const action={...base,type:"PRIVATE_ROOM_ACTION_V2",roomCode,epoch:room.epoch};
      const settings={...action,action:{kind:"settings",settings:{opening:"choice",spectators:true}}};
      b.send(settings);
      expect((await b.waitFor("ERROR_V2")).code).toBe("ROOM_OWNER");
      a.send(settings);
      const [updated]=await both();
      const ready={...action,action:{kind:"ready",ready:true}};
      b.send(ready);
      expect((await b.waitFor("PRIVATE_ROOM_STATE_V2")).room.members[1].ready).toBe(false);
      for(const client of [a,b])client.send({...ready,epoch:updated.room.epoch});
      const {matchId}=await a.waitFor("MATCH_FOUND_V2");
      expect((await b.waitFor("MATCH_FOUND_V2")).matchId).toBe(matchId);
      c.send(list);
      expect((await c.waitFor("LIVE_TABLES_V2")).tables).toEqual([]);
      const watch={...base,type:"OBSERVE_MATCH_V2",matchId:roomCode};
      c.send({...watch,viewpoint:"referee"});
      expect((await c.waitFor("ERROR_V2")).code).toBe("INVALID_MESSAGE");
      for(const [client,id] of [[c,matchId],[twin,roomCode]] as const){
        client.send({...watch,matchId:id});
        expect((await client.waitFor("ERROR_V2")).code).toBe("OBSERVE_DENIED");
      }
      c.send(watch);
      const observed=await c.waitFor("OBSERVE_OK_V2");
      expect(observed).toMatchObject({matchId,viewpoint:"public"});
      expect(observed.state.players.find((p:any)=>p.name==="Alpha").appearance.avatar).toBe(faces[0]);
      const roster=async (receivers:V2Client[],names:string[])=>{
        for (const receiver of receivers) expect(await receiver.waitFor("SPECTATORS_V2")).toEqual({
          type:"SPECTATORS_V2", protocolVersion, matchId, names, ...(names.length&&{avatars:[faces[1]]}),
        });
      };
      await roster([a,b,c],["Viewer"]);
      const duplicate = await connect("Viewer");
      duplicate.send(watch);
      await duplicate.waitFor("OBSERVE_OK_V2");
      await roster([a,b,c,duplicate],["Viewer"]);
      const leave={...base,type:"OBSERVE_LEAVE_V2",matchId};
      duplicate.send(leave);
      await roster([a,b,c],["Viewer"]);
      c.send(leave);
      await roster([a,b],[]);
      expect(server.coordinatorV2.getStats().activeMatches).toBe(1);
    } finally {
      if(previous===undefined) delete process.env.BATTLE_PUBLIC_SPECTATING;
      else process.env.BATTLE_PUBLIC_SPECTATING=previous;
    }
  });

  async function finishedRoom(mode: "private" | "casual" = "private") {
    const protocolVersion = PROTOCOL_VERSION_V2;
    const catalog = await loadCardCatalog();
    async function selection(series: string) {
      const starter = JSON.parse(await readFile(new URL("../../public/precon_" + series.toLowerCase() + ".json", import.meta.url), "utf8"));
      const rush = catalog.cards.find(card => card.card_type === 2 && card.card_no.startsWith(series))!;
      return { deck: starter.cards, rushDeck: Array(9).fill(rush.id) };
    }
    async function connect() {
      const client = await V2Client.connect("ws://127.0.0.1:" + server.port);
      clients.push(client);
      client.send({ type: "HELLO_V2", protocolVersion, accessToken:"user-"+clients.length });
      await client.waitFor("READY_V2");
      return client;
    }
    const a = await connect();
    const b = await connect();
    const payload = { protocolVersion, deckSelection: await selection("SD01") };
    if (mode === "private") {
      a.send({ ...payload, type: "PRIVATE_ROOM_CREATE_V2", requestId: "create" });
      const { room:{ roomCode } } = await a.waitFor("PRIVATE_ROOM_STATE_V2");
      b.send({ ...payload, type: "PRIVATE_ROOM_JOIN_V2", roomCode, requestId: "join" });
      await confirmRoom(a,b);
    } else {
      a.send({ ...payload, type: "QUEUE_JOIN_V2", mode, requestId: "queue-a" });
      await a.waitFor("QUEUE_STATUS_V2");
      b.send({ ...payload, type: "QUEUE_JOIN_V2", mode, requestId: "queue-b" });
    }
    const { matchId } = await a.waitFor("MATCH_FOUND_V2");
    await b.waitFor("MATCH_FOUND_V2");
    a.send({ type: "SURRENDER_V2", protocolVersion, matchId, requestId: "end" });
    await Promise.all([a, b].map(client => client.waitFor("MATCH_ENDED_V2")));
    expect(server.coordinatorV2.getStats().activeMatches).toBe(0);
    const ready = { type: "REMATCH_V2", protocolVersion, matchId, requestId: "again", action: "ready" };
    return { a, b, ready, selection, connect, payload, matchId };
  }

  it("切换账号与退出登录后，旧恢复令牌不能恢复上个账号的排位身份", async () => {
    await server.close();
    server = await createGameServer({ port: 0, host: "127.0.0.1", storeV2, enableBattleV2: true,
      identityVerifier: { async verify(token?: string) {
        return { userId: token ? "account-" + token : "guest:local", authenticated: Boolean(token), displayName:token==="one"?"Alice":"Bob" };
      } } });
    const ready = async (accessToken?: string, resumeToken?: string) => {
      const client = await V2Client.connect("ws://127.0.0.1:" + server.port);
      clients.push(client);
      client.send({ type: "HELLO_V2", protocolVersion: PROTOCOL_VERSION_V2, accessToken, resumeToken });
      return client.waitFor("READY_V2");
    };
    const first = await ready("one");
    expect(await ready("two", first.resumeToken)).toMatchObject({ authenticated: true, userId: "account-two" });
    expect(await ready(undefined, first.resumeToken)).toMatchObject({ authenticated: false, userId: "guest:local" });
    expect(await ready("one", first.resumeToken)).toMatchObject({ authenticated: true, userId: "account-one" });
  });

  it("排位仅限登录账号，排除重复排队，终局结算和重启重建一致", async () => {
    await server.close();
    const options = { port: 0, host: "127.0.0.1", storeV2, enableBattleV2: true,
      identityVerifier: { async verify(token?: string) {
        return { userId: token ? "account-" + token : "guest:local", authenticated: Boolean(token), displayName:token==="one"?"Alice":"Bob" };
      } } };
    server = await createGameServer(options);
    const standings = (token?: string) => fetch("http://127.0.0.1:" + server.port + "/api/ranked",
      { headers: token ? { Authorization: "Bearer " + token } : {} });
    expect((await standings()).status).toBe(401);
    const catalog = await loadCardCatalog();
    const starter = JSON.parse(await readFile(new URL("../../public/precon_sd01.json", import.meta.url), "utf8"));
    const rush = catalog.cards.find(card => card.card_type === 2 && card.card_no.startsWith("SD01"))!;
    const protocolVersion = PROTOCOL_VERSION_V2;
    const join = async (accessToken: string | undefined, playerName: string) => {
      const client = await V2Client.connect("ws://127.0.0.1:" + server.port);
      clients.push(client);
      client.send({ type: "HELLO_V2", protocolVersion, accessToken });
      await client.waitFor("READY_V2");
      client.send({ type: "QUEUE_JOIN_V2", protocolVersion, mode: "ranked", requestId: "join-" + playerName,
        deckSelection: { deck: starter.cards, rushDeck: Array(9).fill(rush.id) } });
      return client;
    };
    const guest = await join(undefined, "Guest");
    expect((await guest.waitFor("ERROR_V2")).code).toBe("AUTH_REQUIRED");
    const {defaultSeason,seasonBounds}=await import("../src/matchmaking/seasonPlan.js");
    const bounds=seasonBounds(new Date());
    const setLimits=(cardNo:string,maxCopies:number)=>{
      const rules={...defaultSeason,restrictions:[{cardNo,maxCopies,reason:"fixture"}]};
      server.coordinatorV2.rankings.configure({versions:{[bounds.season]:{automatic:false,rules,startsAt:bounds.start,endsAt:bounds.end}},draft:null});
    };
    setLimits("SD01-001",0);
    expect((await (await join("blocked","Blocked")).waitFor("ERROR_V2")).code).toBe("SEASON_RESTRICTED");
    setLimits("SD01-002",1);
    expect((await (await join("limited","Limited")).waitFor("ERROR_V2")).code).toBe("SEASON_RESTRICTED");
    setLimits("SD01-002",2);
    const waiting=await join("changed","Changed");
    await waiting.waitFor("QUEUE_STATUS_V2");
    await server.coordinatorV2.editCurrentSeason(async()=>setLimits("SD01-001",0));
    expect((await waiting.waitFor("ERROR_V2")).code).toBe("SEASON_RESTRICTED");
    server.coordinatorV2.rankings.configure({versions:{},draft:null});
    const a = await join("one", "Alice");
    expect((await a.waitFor("QUEUE_STATUS_V2")).mode).toBe("ranked");
    const twin = await join("one", "Twin");
    expect((await twin.waitFor("ERROR_V2")).code).toBe("RANKED_ACTIVE");
    const b = await join("two", "Bob");
    const { matchId } = await a.waitFor("MATCH_FOUND_V2");
    await b.waitFor("MATCH_FOUND_V2");
    a.send({ type: "SURRENDER_V2", matchId, protocolVersion, requestId: "concede" });
    await b.waitFor("MATCH_ENDED_V2");
    const board = await (await standings("two")).json();
    expect(board.me).toMatchObject({ rank: 1, points: 1516, wins: 1, delta: 16 });
    expect(board.leaders[1]).toMatchObject({ name: "Alice", losses: 1, points: 1484 });
    expect(board.environment).toMatchObject({
      matches: 1, totalAppearances: 2, classifiedAppearances: 2,
      rows: [{ appearances: 2, decided: 2, playRate: 1, winRate: null }],
    });
    expect(storeV2.facts.get(matchId)?.players.map(player => player.rankedDeck))
      .toEqual(Array(2).fill({ version: 1, id: "iron-man-armor", colors: [1] }));
    expect(JSON.stringify(board)).not.toMatch(/account-|userId|deck|matchId/);
    clients.forEach(c => c.close());
    await server.close();
    server = await createGameServer(options);
    expect(await (await standings("two")).json()).toEqual(board);
  });

  it("私人房只接受两名原玩家各一次确认，换牌后开独立新局，旧消息无法再开局", async () => {
    const { a, b, ready, selection, connect, matchId } = await finishedRoom();
    const status = "REMATCH_STATUS_V2";
    for (const client of [a, b]) expect((await client.waitFor(status)).status).toBe("available");
    const outsider = await connect();
    outsider.send(ready);
    expect((await outsider.waitFor(status)).status).toBe("closed");
    const changed = await selection("SD02");
    const invalid = { ...changed, deck: Array(50).fill("unknown") };
    a.send({ ...ready, deckSelection: invalid });
    expect((await a.waitFor("ERROR_V2")).code).toBe("INVALID_DECK");
    a.send({ ...ready, deckSelection: changed });
    expect((await a.waitFor(status)).status).toBe("waiting");
    expect(await b.waitFor(status)).toEqual({ type: status, protocolVersion: 2, matchId, status: "invited" });
    a.send(ready);
    expect((await a.waitFor(status)).status).toBe("waiting");
    expect(storeV2.matches.size).toBe(1);
    b.send(ready);
    const next = await Promise.all([a, b].map(client => client.waitFor("MATCH_FOUND_V2")));
    expect(next[0].matchId).not.toBe(matchId);
    expect(next[0].state.players[1].hand).toEqual([]);
    expect(next[1].state.players[0].hand).toEqual([]);
    expect(next[1]).toMatchObject({ matchId: next[0].matchId, previousMatchId: matchId, revision: 0 });
    const record = storeV2.matches.get(next[0].matchId)!;
    expect(record.seed).not.toBe(storeV2.matches.get(matchId)!.seed);
    expect(record.players[0].mainDeck).toEqual(changed.deck);
    expect(record.players[1]).toEqual(storeV2.matches.get(matchId)!.players[1]);
    a.send(ready);
    a.send({ type: "PING_V2", protocolVersion: PROTOCOL_VERSION_V2 });
    await a.waitFor("PONG_V2");
    expect(storeV2.matches.size).toBe(2);
    expect(storeV2.finished.size).toBe(1);
    expect(server.coordinatorV2.getStats().activeMatches).toBe(1);
  });

  it("再战创建失败时释放席位，保留上一局结果，允许双方重新开房", async () => {
    const { a, b, ready, payload } = await finishedRoom();
    const create = storeV2.createMatch.bind(storeV2);
    storeV2.createMatch = async () => { throw new Error("simulated unavailable store"); };
    a.send(ready);
    b.send(ready);
    for (const client of [a, b]) expect((await client.waitFor("ERROR_V2")).code).toBe("PERSISTENCE_FAILED");
    expect(storeV2.finished.size).toBe(1);
    expect(server.coordinatorV2.getStats().activeMatches).toBe(0);
    storeV2.createMatch = create;
    a.send({ ...payload, type: "PRIVATE_ROOM_CREATE_V2", requestId: "fresh-room" });
    expect((await a.waitFor("PRIVATE_ROOM_STATE_V2")).room.roomCode).toHaveLength(6);
  });

  it.each(["leave", "disconnect", "queue"])("私人房再战因 %s 关闭，迟到的确认不会开局", async reason => {
    const { a, b, ready, payload } = await finishedRoom();
    const status = "REMATCH_STATUS_V2";
    await b.waitFor(status);
    a.send(ready);
    expect((await b.waitFor(status)).status).toBe("invited");
    if (reason === "leave") a.send({ ...ready, action: "leave" });
    if (reason === "disconnect") a.close();
    if (reason === "queue") a.send({ ...payload, type: "QUEUE_JOIN_V2", mode: "casual", requestId: "requeue" });
    expect((await b.waitFor(status)).status).toBe("closed");
    b.send(ready);
    expect((await b.waitFor(status)).status).toBe("closed");
    expect(storeV2.matches.size).toBe(1);
  });

  it("不向休闲匹配开放再战", async () => {
    const { a, ready } = await finishedRoom("casual");
    a.send(ready);
    expect((await a.waitFor("REMATCH_STATUS_V2")).status).toBe("closed");
  });

  it("私人房入场和重连均清除旧排队，重发指令只返回本席最新视图", async () => {
    const catalog = await loadCardCatalog();
    const precon = JSON.parse(await readFile(new URL("../../public/precon_sd01.json", import.meta.url), "utf8"));
    const rush = catalog.cards.find(card => card.card_type === 2 && card.card_no.startsWith("SD01"))!;
    const payload = {
      protocolVersion: PROTOCOL_VERSION_V2,

      deckSelection: { deck: precon.cards, rushDeck: Array(9).fill(rush.id) },
    };
    const connect = async (account?: string) => {
      const client = await V2Client.connect(`ws://127.0.0.1:${server.port}`);
      clients.push(client);
      client.send({ type: "HELLO_V2", protocolVersion: PROTOCOL_VERSION_V2, accessToken:account ?? 'seat-'+clients.length });
      return { client, ready: await client.waitFor("READY_V2") };
    };
    const host = await connect();
    const guest = await connect();
    host.client.send({ ...payload, type: "PRIVATE_ROOM_CREATE_V2", requestId: "create" });
    const { room:{ roomCode } } = await host.client.waitFor("PRIVATE_ROOM_STATE_V2");
    guest.client.send({ ...payload, type: "QUEUE_JOIN_V2", mode: "casual", requestId: "queue-before-join" });
    await guest.client.waitFor("QUEUE_STATUS_V2");
    guest.client.send({ ...payload, type: "PRIVATE_ROOM_JOIN_V2", roomCode, requestId: "join" });
    await confirmRoom(host.client,guest.client);
    const seats = [host, guest] as const;
    const opening = await Promise.all(seats.map(({ client }) => client.waitFor("MATCH_FOUND_V2")));
    const found = await chooseSecond(seats.map(seat => seat.client), opening);
    const matchId = found[0].matchId;
    const actor = found[0].state.firstPlayer as 0 | 1;
    const opponent = actor === 0 ? 1 : 0;
    expect(server.coordinatorV2.getStats()).toMatchObject({ activeMatches: 1, queuedPlayers: 0, privateRooms: 0 });

    const accepted = {
      type: "GAME_COMMAND_V2", protocolVersion: PROTOCOL_VERSION_V2, matchId,
      commandId: "mulligan-once", requestId: "first", expectedRevision: 1,
      command: { type: "SUBMIT_MULLIGAN", cardIds: [found[actor].state.players[actor].hand[0].instanceId] },
    };
    seats[actor].client.send(accepted);
    await Promise.all(seats.map(({ client }) => client.waitFor("STATE_UPDATED_V2")));
    seats[actor].client.close();
    const peer = seats[opponent].client;
    expect((await peer.waitFor("OPPONENT_CONNECTION_V2")).connected).toBe(false);
    peer.send({ ...accepted, commandId: "second-mulligan", requestId: "second", expectedRevision: 2, command: { type: "SUBMIT_MULLIGAN", cardIds: [] } });
    const latest = await peer.waitFor("STATE_UPDATED_V2");

    const { client } = await connect(seats[actor].ready.userId);
    client.send({ ...payload, type: "QUEUE_JOIN_V2", mode: "casual", requestId: "queue-before-resume" });
    await client.waitFor("QUEUE_STATUS_V2");
    client.send({ type: "RESUME_MATCH_V2", protocolVersion: PROTOCOL_VERSION_V2, matchId, lastRevision: 1, requestId: "resume" });
    const resumed = await client.waitFor("RESUME_OK_V2");
    expect(resumed).toMatchObject({ seat: actor, stateHash: latest.stateHash, revision: latest.revision });
    expect(resumed.state.players[opponent].hand).toEqual([]);
    expect(server.coordinatorV2.getStats()).toMatchObject({ activeMatches: 1, queuedPlayers: 0, privateRooms: 0 });
    client.send({ ...accepted, requestId: "retry" });
    const duplicate = await client.waitFor("COMMAND_ACCEPTED_V2");
    expect(duplicate).toMatchObject({ requestId: "retry", revision: latest.revision, stateHash: latest.stateHash, events: [] });
    expect(duplicate.state).toEqual(resumed.state);
    client.send({ ...accepted, requestId: "changed", command: { type: "SUBMIT_MULLIGAN", cardIds: [] } });
    expect((await client.waitFor("COMMAND_REJECTED_V2")).code).toBe("COMMAND_ID_CONFLICT");
    expect(storeV2.events.get(matchId)).toHaveLength(3);

    const waiting = (await connect()).client;
    waiting.send({ ...payload, type: "PRIVATE_ROOM_CREATE_V2", requestId: "other-room" });
    const other = await waiting.waitFor("PRIVATE_ROOM_STATE_V2");
    client.send({ ...payload, type: "PRIVATE_ROOM_CREATE_V2", requestId: "busy-create" });
    expect((await client.waitFor("ERROR_V2")).code).toBe("ALREADY_IN_MATCH");
    client.send({ ...payload, type: "PRIVATE_ROOM_JOIN_V2", roomCode: other.room.roomCode, requestId: "busy-join" });
    expect((await client.waitFor("ERROR_V2")).code).toBe("ALREADY_IN_MATCH");
    expect(server.coordinatorV2.getStats()).toMatchObject({ activeMatches: 1, queuedPlayers: 0, privateRooms: 1 });
    client.send({ type: "SURRENDER_V2", protocolVersion: PROTOCOL_VERSION_V2, matchId, requestId: "done" });
    expect((await peer.waitFor("MATCH_ENDED_V2")).winner).toBe(opponent);
  });

  it("完成匹配、双方调度、私有视图、重连和自动进入 ACTION", async () => {
    const catalog = await loadCardCatalog();
    const precon0 = JSON.parse(await readFile(new URL("../../public/precon_sd01.json", import.meta.url), "utf8"));
    const precon1 = JSON.parse(await readFile(new URL("../../public/precon_sd02.json", import.meta.url), "utf8"));
    const rush0 = catalog.cards.find((card) => card.card_type === 2 && card.card_no.startsWith("SD01"))!;
    const rush1 = catalog.cards.find((card) => card.card_type === 2 && card.card_no.startsWith("SD02"))!;
    const url = `ws://127.0.0.1:${server.port}`;
    const players = [await V2Client.connect(url), await V2Client.connect(url)] as const;
    clients.push(...players);

    players[0].send({ type: "HELLO_V2", protocolVersion: PROTOCOL_VERSION_V2, accessToken:"seat-0" });
    players[1].send({ type: "HELLO_V2", protocolVersion: PROTOCOL_VERSION_V2, accessToken:"seat-1" });
    const ready = [await players[0].waitFor("READY_V2"), await players[1].waitFor("READY_V2")] as const;

    players[0].send({
      type: "QUEUE_JOIN_V2",
      protocolVersion: PROTOCOL_VERSION_V2,
      requestId: "queue-0",
      mode: "casual",

      deckSelection: { deck: precon0.cards, rushDeck: Array(9).fill(rush0.id) },
    });
    await players[0].waitFor("QUEUE_STATUS_V2");
    players[1].send({
      type: "QUEUE_JOIN_V2",
      protocolVersion: PROTOCOL_VERSION_V2,
      requestId: "queue-1",
      mode: "casual",

      deckSelection: { deck: precon1.cards, rushDeck: Array(9).fill(rush1.id) },
    });

    const opening = [await players[0].waitFor("MATCH_FOUND_V2"), await players[1].waitFor("MATCH_FOUND_V2")] as const;
    const found = await chooseSecond(players, opening);
    expect(found[0].matchId).toBe(found[1].matchId);
    expect(found[0].state.players[1].hand).toEqual([]);
    expect(found[1].state.players[0].hand).toEqual([]);
    const firstSeat = found[0].state.firstPlayer as 0 | 1;
    const secondSeat = (firstSeat === 0 ? 1 : 0) as 0 | 1;
    expect(found[firstSeat].state.pendingDecision.actor).toBe(firstSeat);
    expect(found[secondSeat].state.pendingDecision).toBeNull();

    players[secondSeat].send({
      type: "GAME_COMMAND_V2",
      protocolVersion: PROTOCOL_VERSION_V2,
      requestId: "wrong-turn",
      matchId: found[0].matchId,
      commandId: "wrong-turn-command",
      expectedRevision: 1,
      command: { type: "SUBMIT_MULLIGAN", cardIds: [] },
    });
    expect((await players[secondSeat].waitFor("COMMAND_REJECTED_V2")).code).toBe("NOT_DECISION_ACTOR");

    const selected = found[firstSeat].state.players[firstSeat].hand.slice(0, 2).map((card: any) => card.instanceId);
    players[firstSeat].send({
      type: "GAME_COMMAND_V2",
      protocolVersion: PROTOCOL_VERSION_V2,
      requestId: "first-mulligan",
      matchId: found[0].matchId,
      commandId: "first-mulligan-command",
      expectedRevision: 1,
      command: { type: "SUBMIT_MULLIGAN", cardIds: selected },
    });
    const firstUpdates = [
      await players[0].waitFor("STATE_UPDATED_V2"),
      await players[1].waitFor("STATE_UPDATED_V2"),
    ] as const;
    expect(firstUpdates[0].revision).toBe(2);
    expect(firstUpdates[secondSeat].state.pendingDecision.actor).toBe(secondSeat);
    expect(storeV2.events.get(found[0].matchId)).toHaveLength(2);

    players[secondSeat].close();
    await players[firstSeat].waitFor("OPPONENT_CONNECTION_V2");
    const resumed = await V2Client.connect(url);
    clients.push(resumed);
    resumed.send({
      type: "HELLO_V2",
      protocolVersion: PROTOCOL_VERSION_V2,
      accessToken: ready[secondSeat].userId,
    });
    await resumed.waitFor("READY_V2");
    resumed.send({
      type: "RESUME_MATCH_V2",
      protocolVersion: PROTOCOL_VERSION_V2,
      requestId: "resume-second",
      matchId: found[0].matchId,
      lastRevision: 2,
    });
    const resumeOk = await resumed.waitFor("RESUME_OK_V2");
    expect(resumeOk.seat).toBe(secondSeat);
    expect(resumeOk.revision).toBe(2);
    expect(resumeOk.state.pendingDecision.actor).toBe(secondSeat);
    await players[firstSeat].waitFor("OPPONENT_CONNECTION_V2");

    resumed.send({
      type: "GAME_COMMAND_V2",
      protocolVersion: PROTOCOL_VERSION_V2,
      requestId: "second-mulligan",
      matchId: found[0].matchId,
      commandId: "second-mulligan-command",
      expectedRevision: 2,
      command: { type: "SUBMIT_MULLIGAN", cardIds: [] },
    });
    const finalFirst = await players[firstSeat].waitFor("STATE_UPDATED_V2");
    const finalSecond = await resumed.waitFor("STATE_UPDATED_V2");
    expect(finalFirst.revision).toBe(4);
    expect(finalSecond.revision).toBe(4);
    expect(finalFirst.state.status).toBe("playing");
    expect(finalFirst.state.flow).toEqual({ kind: "ACTION", actor: firstSeat });
    expect(storeV2.events.get(found[0].matchId)).toHaveLength(3);

    resumed.send({
      type: "SURRENDER_V2",
      protocolVersion: PROTOCOL_VERSION_V2,
      requestId: "surrender",
      matchId: found[0].matchId,
    });
    expect((await resumed.waitFor("MATCH_ENDED_V2")).winner).toBe(firstSeat);
    expect((await players[firstSeat].waitFor("MATCH_ENDED_V2")).winner).toBe(firstSeat);
    expect(storeV2.finished.has(found[0].matchId)).toBe(true);
  });

  it("由服务端建立全公开沙盒并权威执行规则命令与 GM 原子", async () => {
    const catalog = await loadCardCatalog();
    const precon0 = JSON.parse(await readFile(new URL("../../public/precon_sd01.json", import.meta.url), "utf8"));
    const precon1 = JSON.parse(await readFile(new URL("../../public/precon_sd02.json", import.meta.url), "utf8"));
    const rush0 = catalog.cards.find((card) => card.card_type === 2 && card.card_no.startsWith("SD01"))!;
    const rush1 = catalog.cards.find((card) => card.card_type === 2 && card.card_no.startsWith("SD02"))!;
    const client = await V2Client.connect(`ws://127.0.0.1:${server.port}`);
    clients.push(client);
    client.send({ type: "HELLO_V2", protocolVersion: PROTOCOL_VERSION_V2, accessToken:"practice" });
    const sandboxReady = await client.waitFor("READY_V2");

    client.send({
      type: "SANDBOX_CREATE_V2",
      protocolVersion: PROTOCOL_VERSION_V2,
      requestId: "sandbox-create",
      seed: "server-authoritative-sandbox",
      players: [
        { name: "玩家一", deckSelection: { deck: precon0.cards, rushDeck: Array(9).fill(rush0.id) } },
        { name: "玩家二", deckSelection: { deck: precon1.cards, rushDeck: Array(9).fill(rush1.id) } },
      ],
    });
    const created = await client.waitFor("SANDBOX_CREATED_V2");
    expect(created.revision).toBe(0);
    expect(created.state.players[0].hand).toHaveLength(6);
    expect(created.state.players[1].hand).toHaveLength(6);
    expect(created.invariantIssues).toEqual([]);

    client.send({
      type: "SANDBOX_COMMAND_V2",
      protocolVersion: PROTOCOL_VERSION_V2,
      requestId: "sandbox-mulligan-request",
      matchId: created.matchId,
      commandId: "sandbox-mulligan-command",
      expectedRevision: created.revision,
      payload: { kind: "FINISH_MULLIGAN" },
    });
    const action = await client.waitFor("COMMAND_ACCEPTED_V2");
    expect(action.state.flow.kind).toBe("ACTION");
    expect(action.revision).toBeGreaterThan(created.revision);
    const handBefore = action.state.players[0].handCount;

    client.send({
      type: "SANDBOX_COMMAND_V2",
      protocolVersion: PROTOCOL_VERSION_V2,
      requestId: "sandbox-draw-request",
      matchId: created.matchId,
      commandId: "sandbox-draw-command",
      expectedRevision: action.revision,
      payload: { kind: "ATOMIC", operations: [{ kind: "DRAW", actor: 0, count: 1 }] },
    });
    const drawn = await client.waitFor("COMMAND_ACCEPTED_V2");
    expect(drawn.revision).toBe(action.revision + 1);
    expect(drawn.state.players[0].handCount).toBe(handBefore + 1);
    expect(drawn.trace).toHaveLength(1);
    expect(drawn.invariantIssues).toEqual([]);

    client.close();
    const resumedSandbox = await V2Client.connect(`ws://127.0.0.1:${server.port}`);
    clients.push(resumedSandbox);
    resumedSandbox.send({
      type: "HELLO_V2",
      protocolVersion: PROTOCOL_VERSION_V2,
      accessToken: sandboxReady.userId,
    });
    await resumedSandbox.waitFor("READY_V2");
    resumedSandbox.send({
      type: "SANDBOX_RESUME_V2",
      protocolVersion: PROTOCOL_VERSION_V2,
      requestId: "sandbox-resume",
      matchId: created.matchId,
      lastRevision: drawn.revision,
    });
    const recovered = await resumedSandbox.waitFor("SANDBOX_CREATED_V2");
    expect(recovered.recovered).toBe(true);
    expect(recovered.revision).toBe(drawn.revision);
    expect(recovered.state.players[0].handCount).toBe(drawn.state.players[0].handCount);
    expect(recovered.journal).toHaveLength(2);

    resumedSandbox.send({
      type: "SANDBOX_COMMAND_V2",
      protocolVersion: PROTOCOL_VERSION_V2,
      requestId: "sandbox-stale-request",
      matchId: created.matchId,
      commandId: "sandbox-stale-command",
      expectedRevision: action.revision,
      payload: { kind: "ATOMIC", operations: [{ kind: "DRAW", actor: 0, count: 1 }] },
    });
    expect((await resumedSandbox.waitFor("COMMAND_REJECTED_V2")).code).toBe("REVISION_MISMATCH");

    resumedSandbox.send({
      type: "SANDBOX_CLOSE_V2",
      protocolVersion: PROTOCOL_VERSION_V2,
      requestId: "sandbox-close",
      matchId: created.matchId,
    });
    resumedSandbox.send({
      type: "SANDBOX_RESUME_V2",
      protocolVersion: PROTOCOL_VERSION_V2,
      requestId: "resume-after-close",
      matchId: created.matchId,
      lastRevision: drawn.revision,
    });
    const closed = await resumedSandbox.waitFor("ERROR_V2");
    expect(closed.code).toBe("SANDBOX_RESUME_DENIED");
  });
});
