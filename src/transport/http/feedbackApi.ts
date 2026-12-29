import type { FeedbackContext, FeedbackInput, GeneralFeedbackInput, MyIssue } from "@hero-rush/protocol";
import { battleV2HttpOrigin } from "./battleV2Http";

export async function feedbackRequest(matchId: string, auth: string, input?: FeedbackInput) {
  const response = await fetch(battleV2HttpOrigin() + "/api/feedback/" + encodeURIComponent(matchId), {
    method: input ? "POST" : "GET", redirect: "error", cache: "no-store",
    headers: { Authorization: auth, "Content-Type": "application/json" },
    body: input ? JSON.stringify(input) : undefined,
  });
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}

export function feedbackOptions(matchId: string, auth: string): Promise<FeedbackContext> {
  return feedbackRequest(matchId, auth);
}

export function sendFeedback(matchId: string, auth: string, input: FeedbackInput): Promise<{ id: string }> {
  return feedbackRequest(matchId, auth, input);
}

export async function openGuestFeedback(): Promise<{ resumeToken: string }> {
  const response = await fetch(battleV2HttpOrigin() + "/api/feedback/guest", {
    method: "POST", redirect: "error", cache: "no-store",
  });
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}

export async function sendGeneralFeedback(auth: string, input: GeneralFeedbackInput): Promise<{ id: string }> {
  const response = await fetch(battleV2HttpOrigin() + "/api/feedback", {
    method: "POST", redirect: "error", cache: "no-store",
    headers: { Authorization: auth, "Content-Type": "application/json" }, body: JSON.stringify(input),
  });
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}

export async function myIssues(auth: string, offset: number): Promise<MyIssue[]> {
  const response = await fetch(battleV2HttpOrigin() + "/api/my-issues?offset=" + offset, {
    headers: { Authorization: auth }, redirect: "error", cache: "no-store",
  });
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}
