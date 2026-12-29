import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export interface VerifiedIdentity {
  userId: string;
  authenticated: boolean;
  displayName?: string;
}

export interface IdentityVerifierV2 {
  verify(accessToken: string | undefined, connectionId: string): Promise<VerifiedIdentity>;
}

export class SupabaseAuthVerifier implements IdentityVerifierV2 {
  private readonly client: SupabaseClient | null;
  private readonly allowGuests: boolean;

  constructor() {
    const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
    const anonKey = process.env.SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY;
    this.client = url && anonKey
      ? createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } })
      : null;
    this.allowGuests = process.env.ALLOW_GUESTS === "true" || process.env.NODE_ENV !== "production";
  }

  async verify(accessToken: string | undefined, connectionId: string): Promise<VerifiedIdentity> {
    if (accessToken) {
      if (!this.client) throw new Error("服务端尚未配置 Supabase 身份校验");
      const { data, error } = await this.client.auth.getUser(accessToken);
      const subject = data.user?.id;
      if (error || !subject || Date.parse(data.user?.banned_until ?? "") > Date.now()) {
        throw new Error("登录凭证无效或已过期");
      }
      const { data: profile } = await this.client.from("users").select("nickname").eq("id",subject).maybeSingle();
      const nickname = profile?.nickname ?? data.user.user_metadata?.nickname;
      return { userId: subject, authenticated: true, displayName: typeof nickname === "string" ? nickname : undefined };
    }

    if (!this.allowGuests) throw new Error("当前环境不允许游客进入联机对战");
    return { userId: `guest:${connectionId}`, authenticated: false };
  }
}
