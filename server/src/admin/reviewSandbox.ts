import { randomUUID } from "node:crypto";
import type { CardDatabase } from "@hero-rush/game-core";
import type { ClientMessageV2 } from "@hero-rush/protocol";
import { SandboxRoomV2 } from "../game/SandboxRoomV2.js";
import type { ClientSession } from "../types.js";
import type { IssueStore } from "../ports/issueStore.js";
import { FeedbackError } from "../replay/feedback.js";
import { ReplayServiceV2 } from "../replay/ReplayServiceV2.js";
import { issueById } from "../replay/issueWorkflow.js";
import { AdminAuthService } from "./adminAuth.js";

type Grant = { authorization: string; connection: string; issueId: string; expires: number };

// A short-lived grant is bound to a single READY connection. Neither the
// ordinary sandbox owner nor the player's resume token can reclaim a review.
export class ReviewSandboxes {
  private grants = new Map<string, Grant>();
  private active = new WeakMap<ClientSession, { room: SandboxRoomV2; authorization: string }>();
  private opening = new WeakSet<ClientSession>();
  constructor(private readonly auth: AdminAuthService, private readonly issues: IssueStore,
    private readonly replay: ReplayServiceV2, private readonly catalog: CardDatabase) {}

  async issue(authorization: string, issueId: string, connection: unknown) {
    if (!this.auth.authorize(authorization) || typeof connection !== "string" || !/^[a-f0-9-]{36}$/.test(connection))
      throw new FeedbackError(403);
    if (!("matchId" in await issueById(this.issues, issueId))) throw new FeedbackError(400);
    const now = Date.now();
    for (const [id, grant] of this.grants) if (grant.expires <= now) this.grants.delete(id);
    if (this.grants.size >= 128) throw new FeedbackError(429);
    const grant = randomUUID();
    this.grants.set(grant, { authorization, connection, issueId, expires: now + 30_000 });
    return { grant };
  }

  async route(session: ClientSession, message: Exclude<ClientMessageV2, { type: "HELLO_V2" | "PING_V2" }>) {
    const active = this.active.get(session);
    if (active) {
      if (message.type === "SANDBOX_CLOSE_V2") {
        this.active.delete(session);
        session.ws.close();
      } else if (message.type === "SANDBOX_COMMAND_V2" && this.auth.authorize(active.authorization)) {
        active.room.enqueue(message);
      } else throw new FeedbackError(403);
      return;
    }
    if (message.type !== "SANDBOX_REVIEW_V2" || this.opening.has(session) || session.matchId
      || session.observedMatchId || !session.userId) throw new FeedbackError(403);
    const grant = this.grants.get(message.grant);
    if (!grant || grant.connection !== session.connectionId || grant.expires <= Date.now()) throw new FeedbackError(403);
    this.grants.delete(message.grant);
    this.opening.add(session);
    try {
      const admin = this.auth.authorize(grant.authorization);
      if (!admin) throw new FeedbackError(403);
      const ticket = await issueById(this.issues, grant.issueId);
      if (!("matchId" in ticket)) throw new FeedbackError(400);
      const { state, setup } = await this.replay.retryPosition(ticket);
      const player = (seat: 0 | 1) => ({ name: setup.players[seat].name,
        deck: [...setup.players[seat].mainDeck], rushDeck: [...setup.players[seat].rushDeck] });
      const room = new SandboxRoomV2({ catalog: this.catalog, ownerUserId: session.connectionId, ws: session.ws,
        seed: setup.seed, openingOrder: setup.openingOrder, players: [player(0),player(1)], reviewStart: state });
      await this.issues.recordRead({ matchId: ticket.matchId, role: "admin", viewer: admin.username,
        copy: { issueId: ticket.id, step: ticket.step, event: ticket.event }, readAt: new Date().toISOString() });
      if (!this.auth.authorize(grant.authorization) || session.ws.readyState !== 1) throw new FeedbackError(403);
      this.active.set(session, { room, authorization: grant.authorization });
      room.sendCreated(message.requestId);
    } finally { this.opening.delete(session); }
  }

  owns(session: ClientSession) { return this.opening.has(session) || this.active.has(session); }
}
