import { useLocation, useNavigate } from "react-router-dom";

export function signInParams(search: URLSearchParams, open: boolean) {
  const next = new URLSearchParams(search);
  if (open) next.set("login", "1");
  else next.delete("login");
  return next;
}

export function useSignInDialog() {
  const { pathname, search, hash, state } = useLocation();
  const navigate = useNavigate();
  return () => navigate({ pathname, search: signInParams(new URLSearchParams(search), true).toString(), hash }, { replace: true, state });
}
