import { useEffect, useRef } from "react";
import { useLocale } from "../../i18n/locale";
import { useBattleFeedback } from "../../hooks/useBattleFeedback";
import { playSound } from "../../features/battle/presentation/battleSound";
import { MusicToggle } from "../../features/music/Music";

export type Outcome = "win" | "loss" | "neutral";

export default function ResultHeading({ outcome, standalone = false }: { outcome: Outcome; standalone?: boolean }) {
  const { t } = useLocale();
  const { sound, volume } = useBattleFeedback();
  const played = useRef(false);
  // Concession and disconnect results have no final board update.
  useEffect(() => {
    if (!standalone || played.current) return;
    played.current = true;
    if (sound && outcome !== "neutral") void playSound(outcome, volume);
  }, [standalone, sound, volume, outcome]);
  const title = outcome === "neutral" ? t("Game over", "对局结束", "จบเกม")
    : outcome === "win" ? t("Victory", "胜利", "ชนะ") : t("Defeat", "战败", "แพ้");
  return <header className="hra-result-heading -mx-6 px-6 py-6 text-white sm:-mx-9">
    <p className="relative text-xs font-bold tracking-widest">HRA · {t("Results", "对局结果", "สรุปผล")}</p>
    <h1 className="relative mt-2 text-4xl font-black italic tracking-tight">{title}</h1>
    <div className="absolute right-2 top-2 z-10 rounded-md bg-white/95"><MusicToggle /></div>
  </header>;
}
