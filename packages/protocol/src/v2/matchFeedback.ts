export interface ArchiveFilter {
  player?: string;
  matchId?: string;
  mode?: string;
  engineVersion?: string;
  from?: string;
  to?: string;
}

export interface FeedbackPoint {
  step: number;
  event: number;
  turn: number;
  type: string;
}

export interface FeedbackContext {
  matchId: string;
  engineVersion: string;
  rulesetVersion: string;
  cardDataVersion: string;
  points: FeedbackPoint[];
}

export interface FeedbackInput {
  requestId: string;
  step: number;
  event: number;
  cardNo: string;
  expected: string;
  actual: string;
}

export type MatchIssue = Omit<FeedbackContext, "points"> & FeedbackPoint & Omit<FeedbackInput, "requestId"> & {
  id: string;
  createdAt: string;
};

export const feedbackCategories = ["battle", "cards", "decks", "account", "interface", "other"] as const;
export type FeedbackCategory = typeof feedbackCategories[number];
export const feedbackPages = ["/", "/battle", "/search", "/builder", "/plaza", "/replays", "/profile", "/settings", "/chat", "/help", "/observe", "/other"] as const;
export type FeedbackPage = typeof feedbackPages[number];
export type GeneralFeedbackInput = {
  requestId: string;
  category: FeedbackCategory;
  page: FeedbackPage;
  description: string;
};
export type GeneralIssue = Omit<GeneralFeedbackInput, "requestId"> & { id: string; createdAt: string };
export type Issue = MatchIssue | GeneralIssue;

const visibleTypes = new Set([
  "ORDER_CHOSEN", "MULLIGAN_SUBMITTED", "BASE_DEPLOYED", "CHARACTER_SUMMONED", "CHARACTER_PLACED",
  "BATTLE_BASE_MOVED", "ACTION_PHASE_ENDED", "BATTLE_PHASE_STARTED", "BATTLE_LAYOUT_SUBMITTED",
  "ATTACK_DECLARED", "ATTACK_TARGET_REDIRECTED", "CHARACTER_BATTLE_RESOLVED", "BREACH_HIT", "BATTLE_PHASE_ENDED",
  "TURN_ENDED", "CARDS_REVEALED", "EFFECT_PRESENTED", "GAME_WON",
]);

export function printNumber(id: unknown): string {
  return typeof id === "string" ? /^([A-Z]+\d+-\d+(?:（[金银]）)?)-[A-Z0-9]+(?:-v\d+)?$/.exec(id)?.[1] ?? "" : "";
}


// The same public coordinates are used by live reports, links and review.
// Never copy an event object into a point, even when its type is public.
export function visitReplayPoints(
  batches: readonly (readonly { type?: unknown }[])[],
  visit: (point: FeedbackPoint, raw: Record<string, unknown>) => void,
) {
  let turn = 1;
  for (const [index, batch] of batches.entries()) {
    let visible = 0;
    for (const raw of batch) {
      const type = raw?.type;
      if (typeof type !== "string" || !visibleTypes.has(type)) continue;
      const data = raw as Record<string, unknown>;
      if (type === "CARDS_REVEALED" && (data.presentationOnly === true || !Array.isArray(data.cards)
        || !data.cards.some(card => printNumber(card?.definitionId)))) continue;
      visit({ step: index + 1, event: ++visible, turn, type }, data);
      if (type === "TURN_ENDED") turn++;
    }
  }
}

export function feedbackContext(
  { matchId, engineVersion, rulesetVersion, cardDataVersion }: Omit<FeedbackContext, "points">,
  batches: Parameters<typeof visitReplayPoints>[0],
): FeedbackContext {
  const points: FeedbackPoint[] = [{ step: 0, event: 0, turn: 1, type: "OPENING" }];
  visitReplayPoints(batches, point => points.push(point));
  return { matchId, engineVersion, rulesetVersion, cardDataVersion, points };
}

export const issueStates = ["open", "assigned", "retest", "closed", "merged"] as const;
export type IssueState = typeof issueStates[number];
export interface IssueProgress {
  version: number;
  status: IssueState;
  assignee?: string;
  commit?: string;
  mergedInto?: string;
  result?: string;
  updatedAt?: string;
  updatedBy?: string;
}
export type ManagedIssue = Issue & { progress: IssueProgress };
export type MyIssue = (Pick<MatchIssue, "id" | "cardNo" | "matchId" | "turn" | "step" | "event" | "createdAt">
  | Omit<GeneralIssue, "description">)
  & { status: IssueState; result?: string; merged: boolean };
export type IssueAction = "assign" | "merge" | "fix" | "pass" | "fail" | "reopen";
export type IssueFilter = { matchId?: string; cardNo?: string; category?: FeedbackCategory; status?: IssueState; id?: string; offset?: number };
export type IssueChange = { version: number; action: IssueAction; value: string };
