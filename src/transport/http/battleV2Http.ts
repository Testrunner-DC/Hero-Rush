// Authenticated HTTP requests stay on the page origin, except for the local
// development server on the same loopback hostname. Never reuse a relay host.
export function battleV2HttpOrigin(
  location: Pick<Location, "protocol" | "hostname" | "origin"> = window.location,
  configuredUrl: string | undefined = import.meta.env.VITE_BATTLE_V2_WS_URL,
): string {
  const { protocol, hostname, origin } = location;
  if (protocol !== "http:" || !["localhost", "127.0.0.1", "[::1]"].includes(hostname)) return origin;
  const fallback = `http://${hostname}:8081`;
  if (!configuredUrl?.trim()) return fallback;
  try {
    const socket = new URL(configuredUrl.trim());
    if (socket.hostname !== hostname || socket.username || socket.password) return fallback;
    if (socket.protocol === "ws:") return `http://${socket.host}`;
    if (socket.protocol === "wss:") return `https://${socket.host}`;
  } catch {
    // Keep an invalid development override away from credential-bearing requests.
  }
  return fallback;
}
