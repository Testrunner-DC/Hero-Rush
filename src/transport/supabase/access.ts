// Storage is a loading hint only. Only the SDK can read a session for a
// request, handle a callback or decide whether the player is authenticated.
import type { supabase } from "./client";
import { previewSession, sessionKey } from "./config";

type Client = typeof supabase;
type Listener = (client: Client) => void;

export function mayHaveSession(): boolean {
  if (!sessionKey || typeof window === "undefined") return false;
  const { search, hash } = window.location;
  if ([search, hash].some(text => /(?:^|[?#&])(?:access_token|code|error|error_description)=/.test(text))) return true;
  try { return (previewSession ? window.sessionStorage : window.localStorage).getItem(sessionKey) !== null; }
  catch { return true; } // The SDK may still have in-memory state.
}

let current: Client | undefined;
let loading: Promise<Client> | undefined;
const listeners = new Set<Listener>();

// A password login, cloud read and a reconnect can race. Subscribe before
// returning the client to any of those callers, even on a cold import.
export function loadClient(): Promise<Client> {
  if (!loading) {
    loading = import("./client").then(({ supabase }) => {
      current = supabase;
      for (const notify of listeners) notify(supabase);
      return supabase;
    }, error => {
      loading = undefined;
      throw error;
    });
  }
  return loading;
}

export function sessionClient() {
  return loading ?? (mayHaveSession() ? loadClient() : undefined);
}

export function observeClient(onReady: Listener, onGuest: () => void, onFailure: () => void) {
  listeners.add(onReady);
  const failed = () => { if (listeners.has(onReady)) onFailure(); };
  const wake = (event: StorageEvent) => {
    if (sessionKey && event.key === sessionKey && event.newValue !== null && !current) {
      void loadClient().catch(failed);
    }
  };
  if (typeof window !== "undefined") window.addEventListener("storage", wake);
  if (current) onReady(current);
  else {
    const pending = sessionClient();
    if (pending) void pending.catch(failed);
    else onGuest();
  }
  return () => {
    listeners.delete(onReady);
    if (typeof window !== "undefined") window.removeEventListener("storage", wake);
  };
}
