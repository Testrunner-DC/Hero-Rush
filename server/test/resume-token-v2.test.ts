import { describe, expect, it } from "vitest";
import { ResumeTokenCodecV2 } from "../src/auth/resumeTokenV2.js";

describe("ResumeTokenCodecV2", () => {
  const secret = "p3-restart-stable-secret-at-least-32-bytes";

  it("同一部署密钥下跨进程实例恢复相同身份", () => {
    const beforeRestart = new ResumeTokenCodecV2(secret);
    const afterRestart = new ResumeTokenCodecV2(secret);
    const token = beforeRestart.issue({ userId: "guest:stable-player", authenticated: false }, 1_000);

    expect(afterRestart.verify(token, 2_000)).toEqual({
      userId: "guest:stable-player",
      authenticated: false,
    });
  });

  it("拒绝篡改和过期令牌", () => {
    const codec = new ResumeTokenCodecV2(secret, 100);
    const token = codec.issue({ userId: "user-1", authenticated: true }, 1_000);
    expect(codec.verify(`${token}tampered`, 1_001)).toBeNull();
    expect(codec.verify(token, 1_101)).toBeNull();
  });

  it("拒绝过短的生产级密钥", () => {
    expect(() => new ResumeTokenCodecV2("too-short")).toThrow(/至少需要 32 字节/);
  });
});
