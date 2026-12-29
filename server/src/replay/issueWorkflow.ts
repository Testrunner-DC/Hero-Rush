import { feedbackCategories, issueStates, type IssueFilter, type IssueProgress, type MyIssue, type ManagedIssue } from "@hero-rush/protocol";
import type { IssueStore } from "../ports/issueStore.js";
import { FeedbackError, archiveFilter } from "./feedback.js";

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

export function issueFilter(params: URLSearchParams): IssueFilter {
  const { matchId } = archiveFilter(params);
  const status = params.get("status") || undefined;
  const id = params.get("id")?.trim().toLowerCase() || undefined;
  const cardNo = params.get("cardNo")?.trim().toUpperCase() || undefined;
  const offset = Number(params.get("offset") || 0);
  const category = feedbackCategories.find(value => params.get("category") === value);
  if ((id && !uuid.test(id)) || (status && !issueStates.some(s => s === status))
    || (params.has("category") && !category) || (cardNo && cardNo.length > 40) || !Number.isSafeInteger(offset) || offset < 0 || offset > 1000000)
    throw new FeedbackError(400);
  return { matchId, id, cardNo, category, status: status as IssueFilter["status"], offset };
}

export async function myIssues(store: IssueStore, reporter: string, { id, offset }: IssueFilter): Promise<MyIssue[]> {
  const tickets = await store.search({ id, offset }, reporter);
  const parents = await store.find([...new Set(tickets.flatMap(t => t.progress.mergedInto ? [t.progress.mergedInto] : []))]);
  return tickets.map(ticket => {
    const { id, createdAt, progress } = ticket;
    const resolved = parents.find(parent => parent.id === progress.mergedInto)?.progress ?? progress;
    // No other reporter's text, identity, issue ID, commit or staff notes.
    const context = "matchId" in ticket
      ? { matchId: ticket.matchId, turn: ticket.turn, step: ticket.step, event: ticket.event, cardNo: ticket.cardNo }
      : { category: ticket.category, page: ticket.page };
    return { id, ...context, createdAt, merged: !!progress.mergedInto,
      status: resolved.status, result: resolved.status === "closed" ? resolved.result : undefined };
  });
}

export async function issueById(store: IssueStore, id: string) {
  if (!uuid.test(id)) throw new FeedbackError(400);
  const [ticket] = await store.find([id.toLowerCase()]);
  if (!ticket) throw new FeedbackError(404);
  return ticket;
}

export async function changeIssue(store: IssueStore, id: string, actor: string,
  body: Record<string, unknown>): Promise<ManagedIssue> {
  const ticket = await issueById(store, id);
  const current = ticket.progress;
  if (!body || typeof body.value !== "string" || !body.value.trim() || body.value.length > 500
    || !Number.isSafeInteger(body.version)) throw new FeedbackError(400);
  if (current.version !== body.version) throw new FeedbackError(409);
  const value = body.value.trim();
  const next: IssueProgress = { ...current, version: current.version + 1, updatedBy: actor, updatedAt: new Date().toISOString() };
  const active = current.status !== "closed" && current.status !== "merged";
  if (body.action === "assign" && active && value.length <= 64) {
    next.assignee = value;
    if (current.status === "open") next.status = "assigned";
  } else if (body.action === "fix" && current.status === "assigned" && /^[0-9a-f]{7,40}$/i.test(value)) {
    next.status = "retest";
    next.commit = value.toLowerCase();
    delete next.result;
  } else if ((body.action === "pass" || body.action === "fail") && current.status === "retest") {
    next.status = body.action === "pass" ? "closed" : "assigned";
    next.result = value;
  } else if (body.action === "reopen" && !active) {
    next.status = current.assignee ? "assigned" : "open";
    next.result = value;
    delete next.mergedInto;
    delete next.commit;
  } else if (body.action === "merge" && active) {
    const parent = await issueById(store, value);
    if (parent.id === id || parent.progress.mergedInto) throw new FeedbackError(409);
    next.status = "merged";
    next.mergedInto = parent.id;
    delete next.result;
  } else throw new FeedbackError(400);
  if (!await store.update(id, current.version, next)) throw new FeedbackError(409);
  return { ...ticket, progress: next };
}
