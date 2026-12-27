// Locations use the public command batch and the visible event within it.
// Never serialize player names, raw events, deck selections or access tokens.
export interface ReplayLocation {
  match: string;
  step: number;
  event: number;
}

const validId = /^[a-zA-Z0-9_-]{1,160}$/;
const validNumber = /^(0|[1-9]\d{0,8})$/;

export function replayLocation(hash: string): ReplayLocation | null {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const match = params.get("match") ?? "";
  const step = params.get("step") ?? "0";
  const event = params.get("event") ?? (step === "0" ? "0" : "1");
  if (!validId.test(match) || !validNumber.test(step) || !validNumber.test(event)
    || (step === "0") !== (event === "0")) return null;
  return { match, step: Number(step), event: Number(event) };
}

export function replayPath({ match, step, event }: ReplayLocation) {
  if (!validId.test(match)) return "/replays";
  return "/replays#match=" + match + "&step=" + step + "&event=" + event;
}

export function positionForLocation(rows: readonly { step: number; event: number }[], target?: ReplayLocation | null) {
  if (!target || target.step === 0) return 0;
  const index = rows.findIndex(row => row.step === target.step && row.event === target.event);
  return index < 0 ? null : index + 1;
}
