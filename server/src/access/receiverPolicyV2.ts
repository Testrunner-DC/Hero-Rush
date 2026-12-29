import type { MatchFactV2 } from "../facts/matchFactsV2.js";
import type { ReplayViewerV2 } from "../replay/ReplayServiceV2.js";

export type ReceiverRoleV2 = "public" | "player" | "referee" | "admin";

export const RECEIVER_PERMISSION_MATRIX_V2 = {
  public: { live: false, hiddenInformation: false, replay: false, administration: false },
  player: { live: true, hiddenInformation: "own", replay: "own", administration: false },
  referee: { live: "authorized", hiddenInformation: "authorized", replay: "authorized", administration: false },
  admin: { live: "audit", hiddenInformation: "audit", replay: "audit", administration: true },
} as const;

export class ReceiverAccessPolicyV2 {
  private readonly refereeUserIds: ReadonlySet<string>;

  constructor(refereeUserIds = parseList(process.env.BATTLE_REFEREE_USER_IDS)) {
    this.refereeUserIds = refereeUserIds;
  }

  replayViewer(userId: string, fact?: MatchFactV2): ReplayViewerV2 | null {
    if (this.refereeUserIds.has(userId)) return { kind: "referee" };
    if (!fact || fact.players.some((player) => player.userId === userId)) return { kind: "player", userId };
    return null;
  }

  isReferee(userId: string): boolean {
    return this.refereeUserIds.has(userId);
  }

  get publicEnabled() { return process.env.BATTLE_PUBLIC_SPECTATING === "true"; }

  liveObserverViewpoint(input: {
    userId: string;
    authenticated: boolean;
    participantUserIds: readonly string[];
    invited?: boolean;
    matchMode: "casual" | "ranked" | "private";
  }): "public" | "referee" | null {
    if (!input.authenticated || input.participantUserIds.includes(input.userId)) return null;
    if (this.refereeUserIds.has(input.userId)) return "referee";
    return this.publicEnabled && (input.matchMode !== "private" || input.invited) ? "public" : null;
  }
}

function parseList(value: string | undefined): ReadonlySet<string> {
  return new Set((value ?? "").split(",").map((item) => item.trim()).filter(Boolean));
}
