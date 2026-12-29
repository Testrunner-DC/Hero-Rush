import { randomUUID } from "node:crypto";
import { feedbackCategories, feedbackPages, type ArchiveFilter, type FeedbackContext, type GeneralIssue, type MatchIssue } from "@hero-rush/protocol";
import type { IssueStore } from "../ports/issueStore.js";

export class FeedbackError extends Error {
  constructor(readonly status: number) { super("Invalid feedback request"); }
}

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const clean = (value: unknown) => typeof value === "string" ? value.trim() : "";

export async function submitGeneralFeedback(store: IssueStore, userId: string, body: Record<string, unknown>) {
  if (!body || typeof body !== "object" || Object.keys(body).some(key => !["requestId", "category", "page", "description"].includes(key))) {
    throw new FeedbackError(400);
  }
  const category = feedbackCategories.find(value => body.category === value);
  const page = feedbackPages.find(value => body.page === value);
  const description = clean(body.description);
  const requestId = clean(body.requestId).toLowerCase();
  if (!category || !page || !description || description.length > 1600 || !uuid.test(requestId)) {
    throw new FeedbackError(400);
  }
  const issue: GeneralIssue = { id: randomUUID(), createdAt: new Date().toISOString(), category, page, description };
  const saved = await store.submit(userId, requestId, issue);
  if (!("category" in saved) || saved.category !== category || saved.description !== description || saved.page !== page) {
    throw new FeedbackError(409);
  }
  return { id: saved.id };
}

export function archiveFilter(params: URLSearchParams): ArchiveFilter {
  const get = (key: string) => params.get(key)?.trim() || undefined;
  const filter = {
    player: get("player"), matchId: get("matchId"), mode: get("mode"),
    engineVersion: get("engineVersion"), from: get("from"), to: get("to"),
  };
  const { matchId, mode, from, to } = filter;
  if (Object.values(filter).some(value => value && value.length > 160)
    || (matchId && !uuid.test(matchId)) || (mode && !["casual", "private", "ranked"].includes(mode))
    || [from, to].some(date => date && (!Number.isFinite(Date.parse(date)) || new Date(date).toISOString() !== date))
    || (from && to && from >= to)) throw new FeedbackError(400);
  return filter;
}

export async function submitFeedback(store: IssueStore, userId: string, context: FeedbackContext,
  body: Record<string, unknown>, cardNumbers: ReadonlySet<string>) {
  if (!body || typeof body !== "object" || Object.keys(body).some(key =>
    !["requestId", "step", "event", "expected", "actual", "cardNo"].includes(key))) throw new FeedbackError(400);
  const { points, ...versions } = context;
  const point = points.find(p => p.step === body.step && p.event === body.event);
  const expected = clean(body.expected);
  const actual = clean(body.actual);
  const cardNo = clean(body.cardNo).toUpperCase();
  const requestId = clean(body.requestId).toLowerCase();
  if (!point || !uuid.test(requestId) || !expected || !actual || expected.length > 800 || actual.length > 800
    || (cardNo && !cardNumbers.has(cardNo))) throw new FeedbackError(400);
  const issue: MatchIssue = { ...versions, ...point, cardNo, expected, actual,
    id: randomUUID(), createdAt: new Date().toISOString() };
  const saved = await store.submit(userId, requestId, issue);
  if (!("matchId" in saved) || saved.matchId !== issue.matchId || saved.step !== issue.step || saved.event !== issue.event
    || saved.expected !== expected || saved.actual !== actual || saved.cardNo !== cardNo) throw new FeedbackError(409);
  return { id: saved.id };
}
