import { afterEach, describe, expect, it, vi } from "vitest";
import { battleV2HttpOrigin } from "../transport/http/battleV2Http";
import { loadAdminOperations, loadAdminOverview, loginAdmin } from "../transport/http/adminApi";
import { loadMyReplays, loadReplay } from "../transport/http/replayApi";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("对战 HTTP 入口", () => {
  it.each(["localhost", "127.0.0.1", "[::1]"])("本地 %s 默认 8081，指定同主机 WS 时仅复用协议和端口", host => {
    const page = new URL(`http://${host}:5177/battle`);
    vi.stubEnv("VITE_BATTLE_V2_WS_URL", "");
    expect(battleV2HttpOrigin(page)).toBe(`http://${host}:8081`);
    expect(battleV2HttpOrigin(page, ` ws://${host}:8082/ws/?debug=true `)).toBe(`http://${host}:8082`);
    expect(battleV2HttpOrigin(page, `wss://${host}:9443/ws/`)).toBe(`https://${host}:9443`);
    expect(battleV2HttpOrigin(page, `ws://${host}/ws/`)).toBe(`http://${host}`);
  });

  it.each([
    "https://hero.example:9443", "https://127.0.0.1:5177", "http://hero.example:5177",
    "http://localhost.evil.test:5177", "http://127.0.0.1.example:5177", "http://[::2]:5177",
  ])("线上、HTTPS 和非回环地址 %s 始终同源", origin => {
    const page = new URL(origin + "/replay");
    expect(battleV2HttpOrigin(page, "ws://127.0.0.1:8082")).toBe(origin);
    expect(battleV2HttpOrigin(page, `wss://${page.hostname}:8082`)).toBe(origin);
  });

  it.each([
    "ws://localhost:8082", "ws://[::1]:8082", "wss://127.0.0.1.example:8082",
    "ws://127.0.0.1@evil.test:8082", "ws://user:secret@127.0.0.1:8082",
    "https://127.0.0.1:8082", "ws://127.0.0.1:99999", "//evil.test:8082", "invalid",
  ])("拒绝跨主机、伪装或格式错误的配置 %s", configured => {
    expect(battleV2HttpOrigin(new URL("http://127.0.0.1:5177"), configured)).toBe("http://127.0.0.1:8081");
  });

  it.each([
    ["http://127.0.0.1:5177", "ws://127.0.0.1:8082/ws/", "http://127.0.0.1:8082"],
    ["http://[::1]:5177", "ws://[::1]:8082", "http://[::1]:8082"],
    ["http://[::1]:5177", "ws://[::1]@evil.test:8082", "http://[::1]:8081"],
    ["https://hero.example", "wss://relay.example/ws/", "https://hero.example"],
  ])("管理与回放客户端在 %s 下只向可信 HTTP 入口提交凭据", async (page, configured, expected) => {
    const request = vi.fn(async (_url: string, _init: RequestInit) => ({
      ok: true, json: async () => ({ token: "test-admin" }),
    }));
    vi.stubGlobal("window", { location: new URL(page) });
    vi.stubGlobal("fetch", request);
    vi.stubGlobal("sessionStorage", new MapStorage());
    vi.stubEnv("VITE_BATTLE_V2_WS_URL", configured);
    await loginAdmin("test-user", "test-password");
    await loadAdminOverview();
    await loadAdminOperations();
    await loadMyReplays("test-user", "next page");
    await loadReplay("test/match", "test-user");
    expect(request.mock.calls.map(([url]) => url)).toEqual([
      "/api/admin/login", "/api/admin/overview", "/api/admin/operations",
      "/api/replays?limit=20&before=next+page", "/api/replays/test%2Fmatch",
    ].map(path => expected + path));
    expect(request.mock.calls.map(([, init]) => new Headers(init.headers).get("Authorization"))).toEqual([
      null, "Bearer test-admin", "Bearer test-admin", "Bearer test-user", "Bearer test-user",
    ]);
    expect(request.mock.calls.every(([, init]) => init.redirect === "error")).toBe(true);
  });
});

class MapStorage extends Map<string, string> {
  getItem(key: string) { return this.get(key) ?? null; }
  setItem(key: string, value: string) { this.set(key, value); }
}
