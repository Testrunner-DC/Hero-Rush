import { afterEach, describe, expect, it } from "vitest";
import { createGameServer } from "../src/index.js";

const ENV_KEYS = [
  "NODE_ENV",
  "BATTLE_V2_ENFORCE_CARD_POOL",
  "SUPABASE_URL",
  "VITE_SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
] as const;

const originalEnvironment = Object.fromEntries(
  ENV_KEYS.map((key) => [key, process.env[key]]),
) as Record<(typeof ENV_KEYS)[number], string | undefined>;

afterEach(() => {
  for (const key of ENV_KEYS) {
    const value = originalEnvironment[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("V2 production persistence guard", () => {
  it("fails closed instead of falling back to the in-memory store", async () => {
    process.env.NODE_ENV = "production";
    process.env.BATTLE_V2_ENFORCE_CARD_POOL = "true";
    delete process.env.SUPABASE_URL;
    delete process.env.VITE_SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    await expect(createGameServer({
      enableBattleV2: true,
      resumeTokenSecret: "production-resume-secret-at-least-32-bytes",
    })).rejects.toThrow("禁止降级为内存持久化");
  });
});
