import { randomBytes } from "node:crypto";
import { WebSocket } from "ws";
import { equippedAvatarId, PROTOCOL_VERSION_V2 as protocolVersion, type ClientMessageV2, type ServerMessageV2, type RoomSettingsV2, type DeckSelection } from "@hero-rush/protocol";
import type { ClientSession } from "../types.js";
import type { DeckValidationResultV2, ValidatedDeckV2 } from "./deckValidationV2.js";

type Member = ValidatedDeckV2 & { session: ClientSession; name: string; ready: boolean; expiry?: ReturnType<typeof setTimeout> };
type Room = { code: string; epoch: number; settings: RoomSettingsV2; host: Member; guest?: Member };
type Intent = Extract<ClientMessageV2,{ type:"PRIVATE_ROOM_CREATE_V2"|"PRIVATE_ROOM_JOIN_V2"|"PRIVATE_ROOM_ACTION_V2" }>;
const online = (m: Member) => !m.expiry && m.session.ws.readyState === WebSocket.OPEN;

export class FriendRooms {
  private rooms = new Map<string, Room>();
  private seats = new Map<ClientSession, Room>();
  get size() { return this.rooms.size; }
  constructor(
    private send: (ws: WebSocket, message: ServerMessageV2) => void,
    private validate: (selection: DeckSelection,session:ClientSession) => DeckValidationResultV2,
    private enter: (s: ClientSession) => void,
    private start: (a: Member, b: Member, settings:RoomSettingsV2, code:string) => void,
    private spectating: () => boolean,
    private occupied: (code:string) => boolean,
    private grace: number,
  ) {}
  private code() {
    let key: string;
    do key = randomBytes(3).toString("hex").toUpperCase(); while (this.rooms.has(key) || this.occupied(key));
    return key;
  }

  handle(session: ClientSession, input: Intent) {
    const {requestId} = input;
    const deny = (code = "ROOM_NOT_FOUND", message = "房间不可用") =>
      this.send(session.ws, {type:"ERROR_V2",protocolVersion,requestId,code,message});
    const current = this.seats.get(session);
    if (input.type !== "PRIVATE_ROOM_ACTION_V2") {
      if (current) return deny("ROOM_CHANGED");
      const deck = this.validate(input.deckSelection,session);
      if ("error" in deck) return deny("INVALID_DECK",deck.error);
      const member = {...deck, session, ready:false, name:session.displayName ?? "Player"};
      if (input.type === "PRIVATE_ROOM_CREATE_V2") {
        this.enter(session);
        const room = { code:this.code(), epoch:0, host:member, settings:{opening:"choice",spectators:false} } as Room;
        this.rooms.set(room.code,room);
        this.seats.set(session,room);
        return this.broadcast(room,session,requestId);
      }
      const room = this.rooms.get(input.roomCode);
      if (!room || room.guest || !online(room.host)) return deny();
      if (room.host.session.userId === session.userId) return deny("SELF_MATCH");
      this.enter(session);
      room.guest = member;
      this.seats.set(session,room);
      this.reset(room);
      return this.broadcast(room,session,requestId);
    }
    const {action, roomCode} = input;
    if (action.kind === "resume") {
      const room = this.rooms.get(roomCode);
      const seat = [room?.host,room?.guest].find(p=>p?.session.userId === session.userId);
      if (!room || !seat || current || !session.userId) return deny();
      this.enter(session);
      clearTimeout(seat.expiry);
      delete seat.expiry;
      const previous = seat.session;
      this.seats.delete(previous);
      if (previous.ws.readyState === WebSocket.OPEN) previous.ws.close(4001);
      seat.session = session;
      this.seats.set(session,room);
      this.reset(room);
      return this.broadcast(room,session,requestId);
    }
    if (!current || current.code !== roomCode) return deny();
    const room = current;
    const host = room.host.session === session;
    const seat = host ? room.host : room.guest!;
    // A ready toggle never invalidates a simultaneous toggle from the other seat.
    // Deck, rule and membership changes invalidate every earlier confirmation.
    if (room.epoch !== input.epoch) return this.broadcast(room,session,requestId);
    if (action.kind === "deck") {
      const deck = this.validate(action.deckSelection,session);
      if ("error" in deck) return deny("INVALID_DECK",deck.error);
      Object.assign(seat,deck,{deckArt:deck.deckArt,wardrobeKey:deck.wardrobeKey});
      this.reset(room);
    } else if (action.kind === "ready") {
      if (!room.guest || !online(room.host) || !online(room.guest)) return deny("ROOM_CHANGED");
      seat.ready = action.ready;
      if (room.host.ready && room.guest.ready) {
        this.forget(room);
        return this.start(room.host,room.guest,room.settings,room.code);
      }
    } else if (!host) return deny("ROOM_OWNER");
    else if (action.kind === "settings") {
      if (action.settings.spectators && !this.spectating()) return deny("OBSERVE_DENIED");
      room.settings = action.settings;
      this.reset(room);
    } else if (room.guest) {
      this.drop(room.guest,"removed");
      delete room.guest;
      const next = this.code();
      this.rooms.delete(room.code);
      room.code = next;
      this.rooms.set(room.code,room);
      this.reset(room);
    }
    this.broadcast(room,session,requestId);
  }

  private reset(room:Room) {
    room.epoch++;
    room.host.ready = false;
    if (room.guest) room.guest.ready = false;
  }
  refreshLook(session:ClientSession){
    const room=this.seats.get(session);
    if(room)this.broadcast(room);
  }
  private broadcast(room:Room, actor?:ClientSession, requestId?:string) {
    const summary = (p:Member) => ({name:p.name,avatar:p.session.userId?equippedAvatarId(p.session.userId,p.session.wardrobe?.equipped.avatar):undefined,ready:p.ready,connected:online(p)});
    for (const seat of [0,1] as const) {
      const member = seat ? room.guest : room.host;
      if (member && online(member)) this.send(member.session.ws, {type:"PRIVATE_ROOM_STATE_V2",protocolVersion,
        requestId:actor === member.session ? requestId : undefined,room:{roomCode:room.code, epoch:room.epoch,seat,
          ownDeck:{deck:member.deck,rushDeck:member.rushDeck},
          settings:room.settings,watchingEnabled:this.spectating(),members:[summary(room.host),room.guest ? summary(room.guest):null]}});
    }
  }
  private drop(p:Member, reason?:"closed"|"removed"|"left") {
    clearTimeout(p.expiry);
    this.seats.delete(p.session);
    if (reason && online(p)) this.send(p.session.ws,{type:"PRIVATE_ROOM_STATE_V2",protocolVersion,room:null,reason});
  }
  private forget(room:Room) {
    this.rooms.delete(room.code);
    this.drop(room.host);
    if (room.guest) this.drop(room.guest);
  }
  leave(session:ClientSession, disconnected=false) {
    const room = this.seats.get(session);
    if (!room) return;
    const host = room.host.session === session;
    if (disconnected) {
      const member = host ? room.host : room.guest!;
      if (member.expiry) return;
      member.expiry = setTimeout(()=>this.leave(session),this.grace);
      member.expiry.unref();
      this.reset(room);
      return this.broadcast(room);
    }
    if (host) {
      this.drop(room.host,"left");
      if (room.guest) this.drop(room.guest,"closed");
      this.rooms.delete(room.code);
    } else {
      this.drop(room.guest!,"left");
      delete room.guest;
      this.reset(room);
      this.broadcast(room);
    }
  }
  dispose() { for (const room of this.rooms.values()) this.forget(room); }
}
