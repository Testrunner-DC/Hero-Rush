// The fragment stays out of the HTTP request. Never reuse the host's
// location.search, current match, session or selected deck.
export function roomCodeFromHash(hash: string): string | null {
  return /^#room=([a-f0-9]{6})$/i.exec(hash)?.[1].toUpperCase() ?? null;
}

export function roomInviteUrl(origin: string, code: string): string {
  const normalized = roomCodeFromHash("#room=" + code);
  if (!normalized) throw new Error("Invalid room code");
  return new URL("/battle#room=" + normalized, origin).href;
}

export function pastedRoomCode(text: string, origin: string): string | null {
  const trimmed = text.trim();
  if (/^[a-f0-9]{6}$/i.test(trimmed)) return trimmed.toUpperCase();
  try {
    const url = new URL(trimmed, origin);
    if (url.origin !== origin || url.pathname !== "/battle" || url.search || url.username || url.password) return null;
    return roomCodeFromHash(url.hash);
  } catch {
    return null;
  }
}
