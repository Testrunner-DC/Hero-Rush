import { previewSession } from "../transport/supabase/config";
import { loadClient, sessionClient } from '../transport/supabase/access';
import { resolveAuthIdentifier, resolveRegistration } from '../utils/authIdentifier';

export const enterPreview = import.meta.env.DEV && previewSession
  ? (player: "preview" | "rival") => signIn(player, "preview-only")
  : undefined;

export function isPreviewOwner(user?: {email?:string}|null) {
  return Boolean(enterPreview && user?.email==="preview@users.hero-rush.local");
}

export async function signUp(identifier: string, password: string, nickname: string) {
  let identity, client;
  try {
    identity = resolveRegistration(identifier);
    client = await loadClient();
  } catch (error) {
    return { data: null, error: error as Error };
  }
  const { data, error } = await client.auth.signUp({
    email: identity.email,
    password,
    options: { data: { nickname, username: identity.username } }
  });
  return { data, error };
}

export async function signIn(identifier: string, password: string) {
  let identity, client;
  try {
    identity = resolveAuthIdentifier(identifier);
    client = await loadClient();
  } catch (error) {
    return { data: null, error: error as Error };
  }
  const { data, error } = await client.auth.signInWithPassword({ email: identity.email, password });
  return { data, error };
}

/** Sign out the current user */
export async function signOut() {
  const client = await loadClient();
  const { error } = await client.auth.signOut();
  return { error };
}

/** Get the current session (or null if not logged in) */
export async function getSession() {
  const client = await sessionClient();
  if (!client) return null;
  const { data: { session } } = await client.auth.getSession();
  return session;
}

/** Always resolve the current session when a socket (re)connects. */
export async function getAccessToken(): Promise<string | undefined> {
  return (await getSession())?.access_token;
}
