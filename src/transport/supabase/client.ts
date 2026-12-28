import { createClient } from "@supabase/supabase-js";
import { configuredUrl, configuredAnonKey, isSupabaseConfigured, sessionKey } from "./config";

export const supabase = createClient(
  configuredUrl ?? "http://127.0.0.1:54321",
  configuredAnonKey ?? "local-development-anon-key",
  {
    auth: {
      ...(sessionKey ? { storageKey: sessionKey } : {}),
      persistSession: isSupabaseConfigured,
      autoRefreshToken: isSupabaseConfigured,
      detectSessionInUrl: isSupabaseConfigured,
    },
  },
);
