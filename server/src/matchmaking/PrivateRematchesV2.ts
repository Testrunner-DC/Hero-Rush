import { WebSocket } from "ws";
import { PROTOCOL_VERSION_V2, type ClientMessageV2, type DeckSelection, type ServerMessageV2 } from "@hero-rush/protocol";
import type { ClientSession, MatchParticipant } from "../types.js";
import type { DeckValidationResultV2, ValidatedDeckV2 } from "./deckValidationV2.js";

type Player = ValidatedDeckV2 & { session: ClientSession; name: string };
type Offer = {
  matchId: string;
  players: [Player, Player];
  accepted?: ClientSession;
  timer: ReturnType<typeof setTimeout>;
};
type Request = Extract<ClientMessageV2, { type: "REMATCH_V2" }>;
const protocolVersion = PROTOCOL_VERSION_V2;

// A finished room can be discarded immediately. Keep only its two deck
// selections and socket bindings, never the board or the command journal.
export class PrivateRematchesV2 {
  private readonly bySession = new Map<ClientSession, Offer>();

  constructor(
    private readonly send: (ws: WebSocket, message: ServerMessageV2) => void,
    private readonly validate: (selection: DeckSelection,session:ClientSession) => DeckValidationResultV2,
    private readonly start: (first: Player, second: Player, previousMatchId: string) => void,
  ) {}

  offer(matchId: string, participants: [MatchParticipant, MatchParticipant], sessions: Set<ClientSession>) {
    const players: Player[] = [];
    for (const participant of participants) {
      const session = [...sessions].find(candidate => candidate.connectionId === participant.connection?.connectionId
        && candidate.matchGeneration === participant.connection.generation && candidate.userId === participant.userId
        && candidate.matchId === matchId && candidate.ws.readyState === WebSocket.OPEN);
      if (!session) return;
      players.push({ session, deckArt:participant.deckArt,wardrobeKey:participant.wardrobeKey, name: participant.name, deck: participant.deck, rushDeck: participant.rushDeck });
    }
    const timer = setTimeout(() => this.clear(offer, true), 120_000);
    timer.unref();
    const offer: Offer = { matchId, players: [players[0], players[1]], timer };
    for (const player of players) this.bySession.set(player.session, offer);
    this.notify(offer);
  }

  handle(session: ClientSession, message: Request) {
    const { matchId, requestId } = message;
    const offer = this.bySession.get(session);
    if (!offer || offer.matchId !== matchId) {
      this.send(session.ws, { type: "REMATCH_STATUS_V2", protocolVersion, matchId, status: "closed" });
      return;
    }
    if (message.action === "leave" || offer.players.some(p => p.session.matchId || p.session.ws.readyState !== WebSocket.OPEN)) {
      return this.clear(offer, true);
    }
    if (offer.accepted === session) return this.notify(offer);
    const player = offer.players[0].session === session ? offer.players[0] : offer.players[1];
    const deck = this.validate(message.deckSelection ?? { deck: player.deck, rushDeck: player.rushDeck },session);
    if ("error" in deck) {
      this.send(session.ws, { type: "ERROR_V2", protocolVersion, requestId, code: "INVALID_DECK", message: deck.error });
      return;
    }
    if(message.deckSelection){player.wardrobeKey=deck.wardrobeKey;player.deckArt=deck.deckArt;}
    player.deck = deck.deck;
    player.rushDeck = deck.rushDeck;
    if (!offer.accepted) {
      offer.accepted = session;
      return this.notify(offer);
    }
    this.clear(offer, false);
    this.start(offer.players[0], offer.players[1], matchId);
  }

  leave(session: ClientSession) {
    const offer = this.bySession.get(session);
    if (offer) this.clear(offer, true);
  }

  dispose() {
    for (const offer of this.bySession.values()) this.clear(offer, false);
  }

  private notify(offer: Offer) {
    for (const { session } of offer.players) {
      const status = !offer.accepted ? "available" : offer.accepted === session ? "waiting" : "invited";
      this.send(session.ws, { type: "REMATCH_STATUS_V2", protocolVersion, matchId: offer.matchId, status });
    }
  }

  private clear(offer: Offer, notify: boolean) {
    clearTimeout(offer.timer);
    for (const { session } of offer.players) {
      this.bySession.delete(session);
      if (notify) this.send(session.ws, { type: "REMATCH_STATUS_V2", protocolVersion, matchId: offer.matchId, status: "closed" });
    }
  }
}
