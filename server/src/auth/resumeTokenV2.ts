import { createHmac, timingSafeEqual } from "node:crypto";
import type { VerifiedIdentity } from "./supabaseAuth.js";

interface ResumeTokenPayloadV2 extends VerifiedIdentity {
  expiresAt: number;
  version: 1;
}

export class ResumeTokenCodecV2 {
  constructor(
    private readonly secret: string,
    private readonly ttlMs = 12 * 60 * 60_000,
  ) {
    if (Buffer.byteLength(secret, "utf8") < 32) {
      throw new Error("BATTLE_RESUME_TOKEN_SECRET 至少需要 32 字节");
    }
  }

  issue(identity: VerifiedIdentity, now = Date.now()): string {
    const payload: ResumeTokenPayloadV2 = {
      ...identity,
      expiresAt: now + this.ttlMs,
      version: 1,
    };
    const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
    return `${encoded}.${this.sign(encoded)}`;
  }

  verify(token: string, now = Date.now()): VerifiedIdentity | null {
    const [encoded, signature, extra] = token.split(".");
    if (!encoded || !signature || extra) return null;
    const expected = Buffer.from(this.sign(encoded), "utf8");
    const actual = Buffer.from(signature, "utf8");
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
    try {
      const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as Partial<ResumeTokenPayloadV2>;
      if (
        payload.version !== 1
        || typeof payload.userId !== "string"
        || !payload.userId
        || typeof payload.authenticated !== "boolean"
        || typeof payload.expiresAt !== "number"
        || payload.expiresAt <= now
      ) return null;
      return { userId: payload.userId, authenticated: payload.authenticated };
    } catch {
      return null;
    }
  }

  private sign(encoded: string): string {
    return createHmac("sha256", this.secret).update(encoded).digest("base64url");
  }
}
