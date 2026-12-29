import { loadClient } from "./access";

export type PlatformCommandKindV1 = "deck.create" | "deck.delete" | "deck.revise" | "deck.engage" | "favorite.set" | "profile.update" | "avatar.publish";

export interface PlatformCommandV1<TPayload> {
  commandId: string;
  scope: string;
  kind: PlatformCommandKindV1;
  expectedVersion: number | null;
  payload: TPayload;
}

export function createPlatformCommandId(): string {
  return crypto.randomUUID();
}

export async function stablePlatformCommandId(seed: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(seed)));
  digest[6] = (digest[6] & 0x0f) | 0x50;
  digest[8] = (digest[8] & 0x3f) | 0x80;
  const hex = [...digest.slice(0, 16)].map((value) => value.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** 写命令不会自动重试；调用方若明确重试，必须复用同一 commandId 和完整请求。 */
export async function executePlatformCommandV1<TResult, TPayload extends Record<string, unknown>>(
  command: PlatformCommandV1<TPayload>,
): Promise<{ data: TResult | null; error: Error | null }> {
  if (!command.commandId || !command.scope || !command.kind) return { data: null, error: new Error("平台写命令不完整") };
  let supabase;
  try { supabase = await loadClient(); }
  catch (error) { return { data: null, error: error as Error }; }
  const { data, error } = await supabase.rpc("execute_platform_command_v1", {
    p_command_id: command.commandId,
    p_scope: command.scope,
    p_kind: command.kind,
    p_expected_version: command.expectedVersion,
    p_payload: command.payload,
  });
  return { data: data as TResult | null, error: error as Error | null };
}
