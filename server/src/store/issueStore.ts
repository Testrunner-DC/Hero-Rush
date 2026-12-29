import { IssueArchiveUnavailable } from "../ports/issueStore.js";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Issue, IssueFilter, IssueProgress, ManagedIssue } from "@hero-rush/protocol";
import type { IssueStore, ReplayRead } from "../ports/issueStore.js";

export class MemoryIssues implements IssueStore {
  private readonly items = new Map<string, { reporter: string; ticket: ManagedIssue }>();
  readonly reads: ReplayRead[] = [];

  async submit(reporter: string, requestId: string, issue: Issue) {
    const key = JSON.stringify([reporter, requestId]);
    const existing = this.items.get(key);
    if (existing) return existing.ticket;
    if (this.items.size >= 10000) throw new Error("Local issue capacity reached");
    this.items.set(key, { reporter, ticket: { ...issue, progress: { version: 0, status: "open" } } });
    return issue;
  }

  async search(filter: IssueFilter, reporter?: string) {
    const { offset = 0, matchId, cardNo, category, status, id } = filter;
    return [...this.items.values()].reverse().filter(row => !reporter || row.reporter === reporter)
      .map(row => row.ticket).filter(t => (!matchId || ("matchId" in t && matchId === t.matchId)) && (!id || id === t.id)
        && (!status || t.progress.status === status) && (!cardNo || ("cardNo" in t && cardNo === t.cardNo))
        && (!category || ("category" in t && category === t.category))).slice(offset, offset + 50);
  }

  async find(ids: string[]) {
    const wanted = new Set(ids);
    return [...this.items.values()].filter(row => wanted.has(row.ticket.id)).map(row => row.ticket);
  }

  async update(id: string, previous: number, progress: IssueProgress) {
    const rows = [...this.items.values()];
    const current = rows.find(row => row.ticket.id === id);
    if (!current || current.ticket.progress.version !== previous) return false;
    if (progress.mergedInto && (progress.mergedInto === id
      || !rows.some(row => row.ticket.id === progress.mergedInto && !row.ticket.progress.mergedInto)
      || rows.some(row => row.ticket.progress.mergedInto === id))) return false;
    current.ticket = { ...current.ticket, progress };
    return true;
  }

  async recordRead(read: ReplayRead) {
    if (this.reads.length >= 10000) throw new Error("Local audit capacity reached");
    this.reads.push(read);
  }
}

export class SupabaseIssues implements IssueStore {
  constructor(private readonly client: SupabaseClient) {}

  async submit(reporter: string, requestId: string, issue: Issue): Promise<Issue> {
    const { error } = await this.client.from("match_issues_v2").insert({
      id: issue.id, reporter, request_id: requestId, issue,
    });
    if (!error) return issue;
    if (error.message.includes("REPLAY_HOLD_ARCHIVE_UNAVAILABLE")) throw new IssueArchiveUnavailable();
    if (error.code !== "23505") throw error;
    const result = await this.client.from("match_issues_v2").select("issue")
      .eq("reporter", reporter).eq("request_id", requestId).single();
    if (result.error) throw result.error;
    return result.data.issue;
  }

  async search({ offset = 0, matchId, cardNo, category, status, id }: IssueFilter, reporter?: string): Promise<ManagedIssue[]> {
    let query = this.client.from("match_issues_v2").select("issue, progress");
    if (reporter) query = query.eq("reporter", reporter);
    if (id) query = query.eq("id", id);
    if (matchId) query = query.eq("issue->>matchId", matchId);
    if (cardNo) query = query.eq("issue->>cardNo", cardNo);
    if (category) query = query.eq("issue->>category", category);
    if (status) query = query.eq("progress->>status", status);
    const { data, error } = await query.order("created_at", { ascending: false }).order("id").range(offset, offset + 49);
    if (error) throw error;
    return data.map(row => ({ ...row.issue, progress: row.progress }));
  }

  async find(ids: string[]): Promise<ManagedIssue[]> {
    if (!ids.length) return [];
    const { data, error } = await this.client.from("match_issues_v2").select("issue, progress").in("id", ids);
    if (error) throw error;
    return data.map(row => ({ ...row.issue, progress: row.progress }));
  }

  async update(id: string, previous: number, progress: IssueProgress) {
    const { data, error } = await this.client.from("match_issues_v2").update({ progress })
      .eq("id", id).eq("progress->>version", String(previous)).select("id");
    if (error?.message.includes("REPLAY_HOLD_ARCHIVE_UNAVAILABLE")) throw new IssueArchiveUnavailable();
    if (error?.message.includes("INVALID_ISSUE_MERGE")) return false;
    if (error) throw error;
    return data.length === 1;
  }

  async recordRead({ matchId, role, viewer, readAt, copy }: ReplayRead) {
    const { error } = await this.client.from("replay_reads_v2").insert({ match_id: matchId, role, viewer, read_at: readAt, copy });
    if (error) throw error;
  }
}
