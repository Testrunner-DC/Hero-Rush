import { describe, expect, it } from "vitest";
import { statSync } from "node:fs";
import { matchMusic, musicDefaults, readMusic, routeMusic, tracks } from "../features/music/score";

describe("scene music", () => {
  it("keeps browsing continuous and the admin area silent", () => {
    for (const path of ["/", "/login"]) expect(routeMusic(path)).toBe("skyline");
    for (const path of ["/search", "/builder", "/plaza", "/profile", "/chat", "/help", "/settings", "/replays"]) {
      expect(routeMusic(path)).toBe("atelier");
    }
    expect(routeMusic("/admin/")).toBeNull();
    expect(routeMusic("/battle")).toBe("rally");
    expect(routeMusic("/battle-v2")).toBe(routeMusic("/unknown"));
    expect(routeMusic("/battle/sandbox")).toBe("duel");
    expect(routeMusic("/observe/room")).toBe("duel");
  });

  it("keeps the same cue on reconnect and handles both finalization paths", () => {
    expect(matchMusic("queuing", false)).toBe("rally");
    expect(matchMusic("inGame", false)).toBe("duel");
    expect(matchMusic("reconnecting", false)).toBe("duel");
    expect(matchMusic("inGame", true)).toBe("afterglow");
    expect(matchMusic("ended", false)).toBe("afterglow");
  });

  it("changes on either visible timeline, then distinguishes seat zero from a neutral viewer", () => {
    const players = [6, 7].map(length => ({ timeline: { length } }));
    const view = { players, viewer: 0, winner: 0 };
    expect(matchMusic("inGame", false, view)).toBe("crisis");
    players.reverse();
    expect(matchMusic("reconnecting", false, view)).toBe("crisis");
    expect(matchMusic("ended", false, view)).toBe("victory");
    expect(matchMusic("ended", false, view, 1)).toBe("afterglow");
    expect(matchMusic("ended", false, view, null)).toBe("afterglow");
    expect(matchMusic("inGame", true, { ...view, viewer: "public" })).toBe("afterglow");
    players[0].timeline.length = 6;
    expect(matchMusic("inGame", false, view)).toBe("duel");
  });

  it("bounds persistent volume independently of battle sounds", () => {
    expect(readMusic(null)).toEqual(musicDefaults);
    expect(readMusic("{")).toEqual(musicDefaults);
    expect(readMusic('{"enabled":"false","volume":154}')).toEqual(musicDefaults);
    expect(readMusic('{"enabled":false,"volume":0}')).toEqual({ enabled: false, volume: 0 });
  });

  it("keeps all seven tracks under 2 MiB combined", () => {
    const bytes = Object.keys(tracks).map(n => statSync("src/features/music/" + n + ".mp3").size);
    expect(bytes.length).toBe(7);
    expect(Math.min(...bytes)).toBeGreaterThan(10000);
    expect(bytes.reduce((a, b) => a + b)).toBeLessThan(2 * 1024 * 1024);
  });
});
