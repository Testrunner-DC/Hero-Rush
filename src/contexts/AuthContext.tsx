import React, { createContext, useState, useEffect, useCallback, useRef, type ReactNode } from 'react';
import type { AuthState } from '../types/user';
import * as authService from '../services/authService';
import { watchAuthSession } from '../services/authSession';

export interface AuthContextValue extends AuthState {
  restoreFailed?: boolean;
  enterPreview?: typeof authService.enterPreview;
  signUp: (identifier: string, password: string, nickname: string) => Promise<{ error: Error | null }>;
  signIn: (identifier: string, password: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

let previewStart: Promise<unknown> | undefined;
export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({
    user: null,
    session: null,
    isLoading: true,
    isAuthenticated: false,
  });

  const [starting, setStarting] = useState(Boolean(authService.enterPreview));
  const [restoreFailed, setRestoreFailed] = useState(false);
  const observer = useRef<ReturnType<typeof watchAuthSession> | null>(null);
  useEffect(() => {
    if (starting && authService.enterPreview) {
      const key = "hra:preview-start:" + import.meta.env.VITE_LOCAL_ACCOUNT;
      const player = sessionStorage.getItem("hra:preview-user");
      if (!sessionStorage.getItem(key) && player !== "guest") {
        sessionStorage.setItem(key, "1");
        previewStart = authService.enterPreview(player === "rival" ? "rival" : "preview").catch(() => undefined);
      }
      void Promise.resolve(previewStart).then(() => setStarting(false));
      return;
    }
    const current = watchAuthSession(next => {
      setRestoreFailed(false);
      setState(next);
    }, () => setRestoreFailed(true));
    observer.current = current;
    return () => {
      observer.current = null;
      current.dispose();
    };
  }, [starting]);

  /** Sign up a new user */
  const signUp = useCallback(async (identifier: string, password: string, nickname: string) => {
    const { error } = await authService.signUp(identifier, password, nickname);
    return { error: error as Error | null };
  }, []);

  /** Sign in an existing user */
  const signIn = useCallback(async (identifier: string, password: string) => {
    const { error } = await authService.signIn(identifier, password);
    return { error: error as Error | null };
  }, []);

  // The session listener publishes SIGNED_OUT after a successful logout.
  const signOutHandler = useCallback(async () => {
    await authService.signOut();
  }, []);

  const refreshProfile = useCallback(async () => {
    await observer.current?.refresh();
  }, []);

  const value: AuthContextValue = {
    ...state,
    restoreFailed,
    enterPreview: authService.enterPreview,
    signUp,
    signIn,
    signOut: signOutHandler,
    refreshProfile,
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}
