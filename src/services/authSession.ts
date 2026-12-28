import type { Session as SupabaseSession } from '@supabase/supabase-js';
import type { AuthState, AuthUser, Session } from '../types/user';
import { observeClient } from '../transport/supabase/access';
import { getPublicAccountLabel } from '../utils/authIdentifier';
import { getProfile } from './userService';
import { getSession } from './authService';

/** Convert supabase Session to our lightweight Session */
function toSession(s: SupabaseSession): Session {
  return {
    access_token: s.access_token,
    expires_at: s.expires_at ?? undefined,
    user: { id: s.user.id, email: s.user.email },
  };
}

/** Build AuthUser from Supabase session + users table row */
function buildUser(
  session: SupabaseSession,
  profile: { nickname: string; avatar_url: string | null; bio: string; created_at: string } | null
): AuthUser {
  return {
    id: session.user.id,
    email: session.user.email || '',
    username: getPublicAccountLabel(session.user.email, session.user.user_metadata?.username),
    nickname: profile?.nickname || (session.user.user_metadata?.nickname as string) || '玩家',
    avatar_url: profile?.avatar_url || null,
    bio: profile?.bio || '',
    created_at: profile?.created_at || new Date().toISOString(),
  };
}

const signedOut: AuthState = { user: null, session: null, isLoading: false, isAuthenticated: false };

// Each observer owns its requests. A late profile must never restore an old
// account after a switch, logout or unmount.
export function watchAuthSession(publish: (state: AuthState) => void, onFailure: () => void = () => publish(signedOut)) {
  let active = true;
  let revision = 0;
  let accountId: string | undefined;

  async function accept(session: SupabaseSession | null) {
    if (!active) return;
    const request = ++revision;
    if (!session) {
      accountId = undefined;
      publish(signedOut);
      return;
    }
    if (accountId !== session.user.id) {
      accountId = session.user.id;
      publish({ ...signedOut, isLoading: true });
    }
    // Let the auth callback return before starting a second Supabase request.
    await Promise.resolve();
    if (!active || request !== revision) return;
    const profile = await getProfile(session.user.id).catch(() => null);
    if (active && request === revision) {
      publish({ user: buildUser(session, profile), session: toSession(session), isLoading: false, isAuthenticated: true });
    }
  }

  async function refresh() {
    const request = revision;
    const session = await getSession().catch(() => null);
    if (active && request === revision) await accept(session);
  }

  let unsubscribe: (() => void) | undefined;
  const detach = observeClient(client => {
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => {
      void accept(session);
    });
    unsubscribe = () => subscription.unsubscribe();
    if (!revision) void refresh();
  }, () => publish(signedOut), onFailure);
  return {
    refresh,
    dispose() {
      active = false;
      detach();
      unsubscribe?.();
    },
  };
}
