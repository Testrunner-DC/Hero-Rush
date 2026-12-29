import type { OnlineSessionStateV2, startOnlineSessionV2 } from "../battle-v2/onlineBattleV2Session";

type Session = ReturnType<typeof startOnlineSessionV2>;
type Entry = {account?:string; api:Session; state:OnlineSessionStateV2};
let current:Entry | undefined;
let attached = false;
const subscribers = new Set<()=>void>();
function notify() { subscribers.forEach(fn=>fn()); }
export function subscribe(fn:()=>void) { subscribers.add(fn); return ()=>{subscribers.delete(fn);}; }
export function onlineEntry() { return current; }
export function closeOnline() {
  const previous=current;
  current=undefined;
  previous?.api.close();
  if (previous) notify();
}

// Loaded by the lobby only. Navigation may unmount the page, but cannot
// create a second owner for a waiting seat or a pending match.
export function attachOnline(account:string|undefined, initial:OnlineSessionStateV2,
  start:(publish:(next:OnlineSessionStateV2)=>void)=>Session) {
  attached=true;
  if (current?.account !== account) closeOnline();
  if (!current) {
    const api=start(state=>{
      if (current?.api !== api) return;
      current={api,account,state};
      notify();
      if (!attached && !state.submitting && !state.queueMode && !state.room && ["connected","error","replaced"].includes(state.status)) closeOnline();
    });
    current={api,account,state:initial};
    notify();
  }
  return () => {
    attached=false;
    const s=current?.state;
    if (s && !s.submitting && !s.room && !s.queueMode && s.status !== "inGame" && s.status !== "reconnecting") closeOnline();
  };
}

export function guestFeedbackIdentity() {
  try {return current?.api.feedbackToken() ?? sessionStorage.getItem("hero-rush:v2:resume-token") ?? undefined;}
  catch {return undefined;}
}
