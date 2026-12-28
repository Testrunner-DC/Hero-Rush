import { afterEach, expect, it, vi } from "vitest";

function fixture() {
  vi.stubEnv("VITE_SUPABASE_URL", "https://fixture.example.org");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "fixture");
  const win = Object.assign(new EventTarget(), {
    location: { search: "", hash: "#room=ABC123" },
    localStorage: { getItem: vi.fn((_key: string): string | null => null) },
  });
  vi.stubGlobal("window", win);
  const unsubscribe = vi.fn();
  const auth = {
    onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe } } })),
    getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
    signInWithPassword: vi.fn().mockResolvedValue({ data: {}, error: null }),
  };
  const factory = vi.fn(() => ({ supabase: { auth } }));
  vi.doMock("../transport/supabase/client", factory);
  return { win, auth, unsubscribe, factory };
}

afterEach(() => {
  vi.doUnmock("../transport/supabase/client");
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

it("keeps an invited guest SDK-free, then subscribes once before a password sign-in", async () => {
  const { factory, auth, unsubscribe } = fixture();
  const { watchAuthSession } = await import("../services/authSession");
  const { signIn, getAccessToken } = await import("../services/authService");
  const publish = vi.fn();
  watchAuthSession(publish).dispose();
  const observer = watchAuthSession(publish);
  expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ isAuthenticated: false, isLoading: false }));
  expect(await getAccessToken()).toBeUndefined();
  expect(factory).not.toHaveBeenCalled();
  expect((await signIn("user@example.org", "test-only")).error).toBeInstanceOf(Error);
  expect(factory).not.toHaveBeenCalled();
  expect((await signIn("User", "test-only")).error).toBeNull();
  expect(auth.signInWithPassword).toHaveBeenCalledWith({ email: "user@users.hero-rush.local", password: "test-only" });
  expect(auth.onAuthStateChange).toHaveBeenCalledTimes(1);
  expect(auth.onAuthStateChange.mock.invocationCallOrder[0]).toBeLessThan(auth.signInWithPassword.mock.invocationCallOrder[0]);
  observer.dispose();
  expect(unsubscribe).toHaveBeenCalledTimes(1);
});

it("shares a cold import with a reconnect and never reads credentials from the loading hint", async () => {
  const { win, factory, auth } = fixture();
  win.localStorage.getItem.mockImplementation(key => key === "sb-fixture-auth-token" ? '{"access_token":"stale"}' : null);
  auth.getSession.mockResolvedValue({ data: { session: { access_token: "current" } } });
  const { getAccessToken } = await import("../services/authService");
  const { loadClient } = await import("../transport/supabase/access");
  const [token] = await Promise.all([getAccessToken(), loadClient()]);
  expect(factory).toHaveBeenCalledTimes(1);
  expect(token).toBe("current");
  auth.getSession.mockResolvedValue({ data: { session: null } });
  expect(await getAccessToken()).toBeUndefined();
});

it.each(["?code=fixture", "#access_token=fixture", "#error=denied", "?error_description=test"])(
  "passes callback %s to the SDK even without local storage data", async callback => {
    const { win, factory } = fixture();
    win.location[callback.startsWith("?") ? "search" : "hash"] = callback;
    const { sessionClient } = await import("../transport/supabase/access");
    await sessionClient();
    expect(factory).toHaveBeenCalledTimes(1);
  });

it("defers to the SDK when storage is unavailable", async () => {
  const { win, factory } = fixture();
  win.localStorage.getItem.mockImplementation(() => { throw Error("denied"); });
  const { getAccessToken } = await import("../services/authService");
  expect(await getAccessToken()).toBeUndefined();
  expect(factory).toHaveBeenCalledTimes(1);
});

it("wakes for a sign-in in another tab and skips disposed observers", async () => {
  const { win, factory } = fixture();
  const { observeClient } = await import("../transport/supabase/access");
  const notify = vi.fn(), stale = vi.fn();
  const stop = observeClient(notify, vi.fn(), vi.fn());
  const dispose = observeClient(stale, vi.fn(), vi.fn());
  const change = (key: string) => win.dispatchEvent(Object.assign(new Event("storage"), { key, newValue: "present" }));
  change("hra-locale");
  expect(factory).not.toHaveBeenCalled();
  change("sb-fixture-auth-token");
  dispose();
  await vi.waitFor(() => expect(notify).toHaveBeenCalledTimes(1));
  expect(stale).not.toHaveBeenCalled();
  stop();
});

it("reports a failed restore without opening a guest session", async () => {
  const { win, factory } = fixture();
  win.localStorage.getItem.mockReturnValue("present");
  factory.mockImplementation(() => { throw Error("chunk unavailable"); });
  const { watchAuthSession } = await import("../services/authSession");
  const state = vi.fn(), failed = vi.fn();
  const observer = watchAuthSession(state, failed);
  await vi.waitFor(() => expect(failed).toHaveBeenCalledTimes(1));
  expect(state).not.toHaveBeenCalled();
  observer.dispose();
});
