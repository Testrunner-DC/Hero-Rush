import { z } from "zod";

const id = z.string().min(1).max(160);
const actor = z.union([z.literal(0), z.literal(1)]);
const number = (max: number, min = 0) => z.number().int().min(min).max(max);
export const gmZones = ["hand", "top", "bottom", "vanguard", "flankLeft", "flankRight", "rear",
  "baseCards", "baseCovered", "retreat", "void", "attached"] as const;
export const gmKeywords = ["counter", "intercept", "combo", "assault", "airRaid", "unique", "quickAttack", "onslaught"] as const;
export const gmPhases = ["TURN_START", "ACTION", "BATTLE_START", "TURN_RESPONSE_START", "END_TRIGGER"] as const;
export const sandboxCaseLimit = 48000;

export const GmEditSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("rush"), actor, definition: id, zone: z.enum(["top","bottom","timeline"]), count: number(9, 1) }).strict(),
  z.object({ op: z.literal("place"), actor, zone: z.enum(gmZones), host: id.optional(), summon: z.boolean(),
    source: z.union([z.object({ definition: id, count: number(20, 1) }).strict(), z.object({ card: id }).strict()]) }).strict(),
  z.object({ op: z.literal("remove"), actor, card: id }).strict(),
  z.object({ op: z.literal("clear"), actor, zone: z.enum(["hand","deck","field","base","retreat","void","attached","timeline"]) }).strict(),
  z.object({ op: z.literal("shuffle"), actor }).strict(),
  z.object({ op: z.literal("jump"), actor, turn: number(999, 1), phase: z.enum(gmPhases) }).strict(),
  z.object({ op: z.literal("actions"), actor, summons: number(3), deployments: number(1) }).strict(),
  z.object({ op: z.literal("timeline"), actor, count: number(9) }).strict(),
  z.object({ op: z.literal("values"), actor, card: id, level: number(99), power: number(999999), range: number(99) }).strict(),
  z.object({ op: z.literal("keyword"), actor, card: id, keyword: z.enum(gmKeywords), grant: z.boolean() }).strict(),
  z.object({ op: z.literal("movement"), actor, card: id, blocked: z.boolean() }).strict(),
  z.object({ op: z.literal("attacks"), actor, card: id, remaining: number(5) }).strict(),
  z.object({ op: z.literal("attack"), actor, card: id }).strict(),
  z.object({ op: z.literal("reset"), actor, card: id.optional() }).strict(),
]);
export type GmEdit = z.infer<typeof GmEditSchema>;
