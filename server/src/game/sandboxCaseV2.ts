import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { validateStateInvariantsV2, type GameStateV2 } from "@hero-rush/game-core";
import { sandboxCaseLimit, type SandboxCreatedV2Message } from "@hero-rush/protocol";
export type Opening = NonNullable<NonNullable<SandboxCreatedV2Message["sandboxHistory"]>["opening"]>;

// Import only snapshots minted by this authority. A public checksum would allow
// a file to invent continuations, operations, and card definitions.
const localKey = randomBytes(32);
const format = "hero-rush/practice-1";
const maxOutputLength = 512 * 1024;
function sign(data: string) {
  return createHmac("sha256", process.env.BATTLE_RESUME_TOKEN_SECRET || localKey)
    .update(format + "\0").update(data).digest();
}

export function exportCase(state: GameStateV2, seed: string, opening: Opening) {
  const raw = Buffer.from(JSON.stringify({ state, seed, opening }));
  const data = deflateRawSync(raw).toString("base64url");
  const file = JSON.stringify({ format, ...versions(state), data, signature: sign(data).toString("base64url") });
  if (file.length > sandboxCaseLimit || raw.length > maxOutputLength) throw new Error("局面超过案例大小上限");
  return file;
}

function versions({ match }: GameStateV2) {
  const { engineVersion, rulesetVersion, cardDataVersion } = match;
  return { engineVersion, rulesetVersion, cardDataVersion };
}

export function importCase(file: string, current: GameStateV2) {
  if (Buffer.byteLength(file) > sandboxCaseLimit) throw new Error("案例文件过大");
  const input = JSON.parse(file);
  const incompatible = (v: Record<string, unknown>) => Object.entries(versions(current)).some(([key, version]) => v[key] !== version);
  if (input?.format !== format || incompatible(input)) throw new Error("案例版本不匹配");
  const signature = sign(input.data);
  const received = Buffer.from(input.signature, "base64url");
  if (received.length !== signature.length || !timingSafeEqual(received, signature)) throw new Error("案例损坏或签发环境不同");
  const raw = inflateRawSync(Buffer.from(input.data, "base64url"), { maxOutputLength });
  const { state, seed, opening }: { state: GameStateV2; seed: string; opening: Opening } = JSON.parse(raw.toString("utf8"));
  if (incompatible(state.match) || validateStateInvariantsV2(state).length) throw new Error("案例局面无效");
  state.match = current.match;
  // Effect, decision and modifier IDs include the creating revision.
  state.revision = Math.max(state.revision, current.revision) + 1;
  return { state, seed, opening };
}
