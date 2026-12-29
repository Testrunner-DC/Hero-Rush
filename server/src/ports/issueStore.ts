import type { Issue, IssueFilter, IssueProgress, ManagedIssue } from "@hero-rush/protocol";

export class IssueArchiveUnavailable extends Error {}

export interface ReplayRead {
  matchId: string;
  role: "referee" | "admin";
  viewer: string;
  readAt: string;
  copy?: { issueId: string; step: number; event: number };
}

export interface IssueStore {
  submit(reporter: string, requestId: string, issue: Issue): Promise<Issue>;
  search(filter: IssueFilter, reporter?: string): Promise<ManagedIssue[]>;
  find(ids: string[]): Promise<ManagedIssue[]>;
  update(id: string, previous: number, progress: IssueProgress): Promise<boolean>;
  recordRead(read: ReplayRead): Promise<void>;
}
