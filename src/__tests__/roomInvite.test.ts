import { describe, expect, it } from "vitest";
import { pastedRoomCode, roomCodeFromHash, roomInviteUrl } from "../features/battle/presentation/roomInvite";

describe("private room invites", () => {
  const origin = "https://example.org";
  it("shares only the room code and accepts lowercase and surrounding whitespace", () => {
    const url = roomInviteUrl(origin + "/battle?lang=zh#old", "0aB012");
    expect(url).toBe(origin + "/battle#room=0AB012");
    expect(pastedRoomCode(" " + url + " ", origin)).toBe("0AB012");
    expect(pastedRoomCode(" 00a0bf ", origin)).toBe("00A0BF");
    expect(roomCodeFromHash("#room=12a0bc")).toBe("12A0BC");
  });
  it("rejects ambiguous links and never truncates into a valid code", () => {
    for (const value of ["1234567", "abcdefg", "https://other.org/battle#room=ABCDEF", "/battle?x=1#room=ABCDEF",
      "/battle#room=ABCDEF&room=000000", "https://me@example.org/battle#room=ABCDEF", "/builder#room=ABCDEF"]) {
      expect(pastedRoomCode(value, origin)).toBeNull();
    }
    expect(() => roomInviteUrl(origin, "abcdef&deck=1")).toThrow();
  });
});
