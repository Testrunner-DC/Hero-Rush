import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { useLocale } from "../../i18n/locale";
import { MusicPlayer } from "./player";
import { musicDefaults, readMusic, routeMusic, type MusicSettings, type Track } from "./score";

const key = "hero-rush:music";
type Scene = { path: string; name: Track };
const MusicContext = createContext({
  settings: musicDefaults,
  update: (_patch: Partial<MusicSettings>) => {},
  setScene: (_scene: Scene | null) => {},
});
export const useMusic = () => useContext(MusicContext);

export function MusicProvider({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const [player] = useState(() => new MusicPlayer());
  const [settings, setSettings] = useState(() => {
    try { return readMusic(localStorage.getItem(key)); } catch { return musicDefaults; }
  });
  const [scene, setScene] = useState<Scene | null>(null);
  const track = scene?.path === pathname ? scene.name : routeMusic(pathname);
  const latest = useRef(settings);

  useEffect(() => {
    function gesture(e: Event) {
      if (e.target instanceof Element && e.target.closest("[data-music-control]")) return;
      if (e instanceof KeyboardEvent && e.repeat) return;
      player.unlock();
    }
    function visibility() { player.visibility(document.hidden); }
    function storage(e: StorageEvent) {
      if (e.key !== key && e.key !== null) return;
      latest.current = readMusic(e.newValue);
      setSettings(latest.current);
    }
    visibility();
    window.addEventListener("click", gesture, true);
    window.addEventListener("keydown", gesture, true);
    window.addEventListener("storage", storage);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.removeEventListener("click", gesture, true);
      window.removeEventListener("keydown", gesture, true);
      window.removeEventListener("storage", storage);
      document.removeEventListener("visibilitychange", visibility);
      player.dispose();
    };
  }, [player]);

  useEffect(() => {
    player.change(track, settings.enabled ? settings.volume : 0);
  }, [player, track, settings]);

  function update(patch: Partial<MusicSettings>) {
    const next = { ...latest.current, ...patch };
    latest.current = next;
    setSettings(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* Keep session preferences. */ }
    player.change(track, next.enabled ? next.volume : 0);
    if (next.enabled && next.volume) player.unlock();
  }

  return <MusicContext.Provider value={{ settings, update, setScene }}>
    {children}
  </MusicContext.Provider>;
}

// Pages only declare the current scene. Transitions never write to battle state or history.
export function useMusicScene(name?: Track) {
  const { setScene } = useMusic();
  const { pathname } = useLocation();
  useEffect(() => {
    if (!name) return;
    setScene({ path: pathname, name });
    return () => setScene(null);
  }, [pathname, name, setScene]);
}

export function MusicToggle({menu=false}:{menu?:boolean}) {
  const { settings, update } = useMusic();
  const { t } = useLocale();
  const on = settings.enabled && settings.volume > 0;
  const label = on ? t("Mute music", "关闭背景音乐", "ปิดเพลงพื้นหลัง") : t("Play music", "开启背景音乐", "เปิดเพลงพื้นหลัง");
  return <button type="button" data-music-control data-music-toggle aria-label={label} title={label}
    className="grid size-9 shrink-0 place-items-center rounded-md text-slate-600 hover:bg-slate-100"
    onClick={() => update({ enabled: !on, volume: settings.volume || musicDefaults.volume })}>
    <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
      <path d="M9 17V6l11-2v11M9 10l11-2" />
      <ellipse cx="6" cy="17.5" rx="3" ry="2.5" /><ellipse cx="17" cy="15.5" rx="3" ry="2.5" />
      {!on && <><path d="m3 3 18 18" stroke="white" strokeWidth="5"/><path d="m3 3 18 18"/></>}
    </svg>{menu && label}
  </button>;
}
