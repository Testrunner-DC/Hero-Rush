export const tracks = {
  skyline: new URL("./skyline.mp3", import.meta.url).href,
  atelier: new URL("./atelier.mp3", import.meta.url).href,
  rally: new URL("./rally.mp3", import.meta.url).href,
  duel: new URL("./duel.mp3", import.meta.url).href,
  afterglow: new URL("./afterglow.mp3", import.meta.url).href,
};
export type Track = keyof typeof tracks;
export const musicDefaults = { enabled: true, volume: 30 };
export type MusicSettings = typeof musicDefaults;

export function readMusic(raw: string | null): MusicSettings {
  try {
    const data = JSON.parse(raw ?? "null");
    return {
      enabled: typeof data?.enabled === "boolean" ? data.enabled : musicDefaults.enabled,
      volume: Number.isInteger(data?.volume) && data.volume >= 0 && data.volume <= 100 ? data.volume : musicDefaults.volume,
    };
  } catch { return musicDefaults; }
}

export function routeMusic(pathname: string): Track | null {
  const path = pathname.toLowerCase().replace(/\/+$/, "");
  if (path === "/admin") return null;
  if (path === "/battle" || path === "/battle-v2") return "rally";
  if (path === "/battle/sandbox" || path.startsWith("/observe/")) return "duel";
  if (path === "" || path === "/login") return "skyline";
  return "atelier";
}

export function matchMusic(status: string, finished: boolean): Track {
  if (finished || status === "ended") return "afterglow";
  return status === "inGame" || status === "reconnecting" ? "duel" : "rally";
}
