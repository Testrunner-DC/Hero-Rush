import { HeroLineup } from "../../design/HeroLineup";
import { useLocale } from "../../i18n/locale";

const emblems = {
  // Crossed blades, tournament cup, paired figures, range target.
  casual: "m6 6 2 8 18 18 5-5L13 9 6 6Zm17 26 10-10m-5 8 6 6M20 13l6-6 8-1-2 8-6 6M14 22l-5 5 5 5 5-5m-12-5 10 10m-5-2-6 6",
  ranked: "M11 6h18v7c0 8-4 12-9 12s-9-4-9-12V6Zm0 3H5c0 10 4 11 8 11M29 9h6c0 10-4 11-8 11M20 25v7m-7 2h14M16 12h8l-4 6-4-6Z",
  friend: "M3 33v-5c0-5 5-8 10-8s10 3 10 8v5H3Zm16-21a6 6 0 1 1-12 0 6 6 0 0 1 12 0Zm5-5a6 6 0 1 1 0 10m3 4c5 0 10 3 10 8v4h-8",
  sandbox: "M20 5a15 15 0 1 1-.01 0ZM20 2v8m0 20v8M2 20h8m20 0h8M20 14a6 6 0 1 1-.01 0Zm0 6h.1",
};

export function ModeMark({ mode }: { mode: keyof typeof emblems }) {
  return <svg width="38" height="38" viewBox="0 0 40 40" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
    <path d={emblems[mode]} />
  </svg>;
}

export function LobbyCover() {
  const { t } = useLocale();
  return <div className="hra-lobby-cover">
    <HeroLineup />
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
