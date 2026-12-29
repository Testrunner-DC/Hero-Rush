import { DuelArt } from "../../design/DuelArt";
import { useLocale } from "../../i18n/locale";

const emblems = {
  match: "m6 6 2 8 18 18 5-5L13 9 6 6Zm17 26 10-10m-5 8 6 6M20 13l6-6 8-1-2 8-6 6M14 22l-5 5 5 5 5-5m-12-5 10 10m-5-2-6 6",
  watch: "M3 20Q20-4 37 20Q20 44 3 20ZM20 13a7 7 0 1 1-.01 0ZM20 18v4",
  friend: "M3 33v-5c0-5 5-8 10-8s10 3 10 8v5H3Zm16-21a6 6 0 1 1-12 0 6 6 0 0 1 12 0Zm5-5a6 6 0 1 1 0 10m3 4c5 0 10 3 10 8v4h-8",
  lesson: "M4 8Q13 6 20 11Q27 6 36 8V31Q27 29 20 34Q13 29 4 31ZM20 11V34M9 15l6 2M25 17l6-2M9 21l6 2",
};

export function ModeMark({ mode }: { mode: keyof typeof emblems }) {
  return <svg width="38" height="38" viewBox="0 0 40 40" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
    <path d={emblems[mode]} />
  </svg>;
}

export function LobbyCover() {
  const { t } = useLocale();
  return <div className="hra-lobby-cover">
    <DuelArt />
    <h1>{t("Battle lobby", "对战大厅", "ห้องต่อสู้")}</h1>
  </div>;
}

export function WaitingPair({ name }: { name: string }) {
  const { t } = useLocale();
  return <div className="hra-lobby-pair">
    <bdi>{name.trim() || t("Guest", "游客", "ผู้เยี่ยมชม")}</bdi>
    <b aria-hidden="true">VS</b>
    <bdi aria-hidden="true">? ? ?</bdi>
  </div>;
}
