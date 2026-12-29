export const configuredUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
export const configuredAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
export const isSupabaseConfigured = Boolean(configuredUrl && configuredAnonKey);

export const previewSession = import.meta.env.DEV && typeof window !== "undefined"
  && window.location.protocol === "http:" && window.location.hostname === "127.0.0.1"
  && configuredUrl === window.location.origin + "/__preview"
  && (import.meta.env.VITE_LOCAL_ACCOUNT as string | undefined);

// Pin the existing SDK storage key so the cold-start hint and persistence agree.
export const sessionKey = previewSession ? "hra-preview-" + previewSession : isSupabaseConfigured && configuredUrl
  ? "sb-" + new URL(configuredUrl).hostname.split(".")[0] + "-auth-token"
  : undefined;
