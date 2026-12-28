import { getAccessToken } from '../services/authService';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { watchAuthSession } from '../services/authSession';

const api = vi.hoisted(() => ({
  getSession: vi.fn(), onAuthStateChange: vi.fn(), unsubscribe: vi.fn(), getProfile: vi.fn(), createDeck: vi.fn(),
}));
vi.mock('../transport/supabase/access', () => ({
  observeClient: (ready: (client: unknown) => void) => { ready({ auth: api }); return () => {}; },
  sessionClient: () => ({ auth: api }),
}));
vi.mock('../services/userService', () => ({ getProfile: api.getProfile }));
vi.mock('../services/deckService', () => ({ createDeck: api.createDeck }));

const session = (id: string) => ({ user: { id, email: id + '@example.org' }, access_token: id });
const emit = (id?: string) => api.onAuthStateChange.mock.calls[0][0](id ? 'SIGNED_IN' : 'SIGNED_OUT', id ? session(id) : null);
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

beforeEach(() => {
  vi.resetAllMocks();
  api.getProfile.mockResolvedValue(null);
  api.getSession.mockResolvedValue({ data: { session: session('a') } });
  api.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: api.unsubscribe } } });
});
afterEach(() => vi.unstubAllGlobals());

it('restores and switches accounts without reading, publishing or removing local decks', async () => {
  const storage = { getItem: vi.fn(() => '[{"name":"private","main_deck":{}}]'), removeItem: vi.fn(), setItem: vi.fn() };
  vi.stubGlobal('localStorage', storage);
  const publish = vi.fn();
  const listener = watchAuthSession(publish);
  await vi.waitFor(() => expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ user: expect.objectContaining({ id: 'a' }) })));
  emit('b');
  expect(publish.mock.lastCall?.[0]).toMatchObject({ user: null, isAuthenticated: false, isLoading: true });
  await vi.waitFor(() => expect(publish.mock.lastCall?.[0].user?.id).toBe('b'));
  expect(api.createDeck).not.toHaveBeenCalled();
  for (const method of Object.values(storage)) expect(method).not.toHaveBeenCalled();
  listener.dispose();
  expect(api.unsubscribe).toHaveBeenCalledTimes(1);
});

it('ignores an initial read overtaken by auth events and profiles arriving out of order', async () => {
  const initial = deferred<unknown>(), slow = deferred<unknown>();
  api.getSession.mockReturnValueOnce(initial.promise);
  api.getProfile.mockReturnValueOnce(slow.promise).mockResolvedValueOnce({ nickname: 'current' });
  const publish = vi.fn();
  const listener = watchAuthSession(publish);
  emit('slow');
  await Promise.resolve();
  emit('current');
  await vi.waitFor(() => expect(publish.mock.lastCall?.[0].user?.nickname).toBe('current'));
  slow.resolve({ nickname: 'stale' });
  initial.resolve({ data: { session: session('stale') } });
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(api.getProfile).toHaveBeenCalledTimes(2);
  expect(publish.mock.lastCall?.[0].session.user.id).toBe('current');
  listener.dispose();
});

it.each(['logout', 'unmount'])('a pending refresh cannot restore a user after %s', async action => {
  const publish = vi.fn();
  const listener = watchAuthSession(publish);
  await vi.waitFor(() => expect(publish.mock.lastCall?.[0].user?.id).toBe('a'));
  const profile = deferred<unknown>();
  api.getProfile.mockReturnValueOnce(profile.promise);
  const refresh = listener.refresh();
  await vi.waitFor(() => expect(api.getProfile).toHaveBeenCalledTimes(2));
  if (action === 'logout') {
    emit();
    expect(publish.mock.lastCall?.[0]).toMatchObject({ isAuthenticated: false, user: null, session: null });
  } else listener.dispose();
  publish.mockClear();
  profile.resolve({ nickname: 'stale' });
  await refresh;
  expect(publish).not.toHaveBeenCalled();
  if (action === 'logout') listener.dispose();
});

it('reads the current token for each connection and supports guest sessions', async () => {
  expect(await getAccessToken()).toBe('a');
  api.getSession.mockResolvedValueOnce({ data: { session: session('b') } });
  expect(await getAccessToken()).toBe('b');
  api.getSession.mockResolvedValueOnce({ data: { session: null } });
  expect(await getAccessToken()).toBeUndefined();
});
