import { scryptSync } from "node:crypto";
import { AdminAuthService, assertProductionOwner } from "../src/admin/adminAuth.js";
import { afterEach, describe, expect, it } from "vitest";
import { createGameServer } from "../src/index.js";

const ENV_KEYS = [
  "NODE_ENV",
  "ADMIN_USERNAME",
  "ADMIN_PASSWORD_SCRYPT",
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

it("requires a valid owner configuration and distinguishes the owner from player sessions", () => {
  process.env.ADMIN_USERNAME = "Admin";
  delete process.env.ADMIN_PASSWORD_SCRYPT;
  expect(assertProductionOwner).toThrow("管理员");
  process.env.ADMIN_PASSWORD_SCRYPT = "test:invalid";
  expect(assertProductionOwner).toThrow("管理员");
  process.env.ADMIN_PASSWORD_SCRYPT = "test:" + scryptSync("test-only", "test", 32).toString("hex");
  expect(assertProductionOwner).not.toThrow();
  const auth = new AdminAuthService();
  expect(auth.login("Admin", "incorrect")).toBeNull();
  const session = auth.login("Admin", "test-only");
  const header = "Bearer " + session?.token;
  expect(auth.authorize(header)?.role).toBe("owner");
  auth.logout(header);
  expect(auth.authorize(header)).toBeNull();
});
