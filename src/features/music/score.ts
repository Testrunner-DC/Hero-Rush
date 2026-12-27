export const tracks = {
  skyline: new URL("./skyline.mp3", import.meta.url).href,
  atelier: new URL("./atelier.mp3", import.meta.url).href,
  rally: new URL("./rally.mp3", import.meta.url).href,
  duel: new URL("./duel.mp3", import.meta.url).href,
  crisis: new URL("./crisis.mp3", import.meta.url).href,
  victory: new URL("./victory.mp3", import.meta.url).href,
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

type MusicView = {
  players: readonly { timeline: { length: number } }[];
  winner?: number | null;
  viewer?: number | string;
};

// Only read the visible counters. The score has no access to card contents.
export function matchMusic(status: string, finished: boolean, view?: MusicView | null,
  winner = view?.winner, viewer = view?.viewer): Track {
  if (finished || status === "ended") return winner != null && winner === viewer ? "victory" : "afterglow";
  if (status !== "inGame" && status !== "reconnecting") return "rally";
  return view?.players.some(p => p.timeline.length >= 7) ? "crisis" : "duel";
}
