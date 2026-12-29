import { useEffect, useRef } from "react";
import { useLocale } from "../../i18n/locale";
import { useBattleFeedback } from "../../hooks/useBattleFeedback";
import { playSound } from "../../features/battle/presentation/battleSound";
import { MusicToggle } from "../../features/music/Music";

import { avatar } from "../../utils/outfit";
import type { publicScores } from "../../battle-v2/onlineBattleV2State";
import "./resultScene.css";

export type Outcome = "win" | "loss" | "neutral";

export default function ResultHeading({ outcome, standalone = false, scores, winner, facing, reason }: {
  outcome:Outcome; standalone?:boolean; scores?:ReturnType<typeof publicScores>;
  winner:0|1|null; facing:0|1; reason:string|null;
}) {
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
  const winnerName=winner===null?undefined:scores?.players[winner]?.name;
  return <>
    <header className="hra-result-heading">
      <div className="hra-result-audio"><MusicToggle /></div>
      <svg aria-hidden="true" className="hra-result-wings" viewBox="0 0 360 70" fill="currentColor">
        <path d="M0 8h138l15 13H27zm42 21h104l9 9H66zm45 17h65l9 7h-49zM360 8H222l-15 13h126zm-42 21H214l-9 9h89zm-45 17h-65l-9 7h49z"/>
        <path d="M180 0l36 16-8 32-28 21-28-21-8-32z"/>
        <path fill="#13172b" d="M180 6l29 13-6 25-23 18-23-18-6-25z"/>
        <path d="M178 15h17l-13 15h12l-24 24 6-18h-11z"/>
      </svg>
      <h1>{title}</h1>
      <p role="status">{reason ?? (winnerName && <><bdi>{winnerName}</bdi> {t("wins","获得胜利","เป็นผู้ชนะ")}</>)}</p>
    </header>
    {scores&&<div className="hra-result-score">
      {[facing,1-facing].map((seat,index)=>{
        const side=scores.players[seat];
        const photo=avatar(side.avatar);
        return <div key={seat} className="hra-result-side" data-won={seat===winner} data-side={index===0?"self":"opponent"}>
          <div className="hra-result-id">
            {photo?<img src={photo} alt=""/>:<span aria-hidden>{Array.from(side.name.trim())[0]?.toUpperCase()}</span>}
            <bdi title={side.name}>{side.name}</bdi>
          </div>
          <strong>{side.score??"–"}</strong>
          <div className="hra-result-track" aria-hidden>{Array.from({length:9},(_,n)=><i key={n} data-lit={n<side.score}/>)}</div>
          {seat===winner&&<small>{t("Winner","胜方","ผู้ชนะ")}</small>}
        </div>;
      })}
      <div className="hra-result-round"><span>{t("Rush cards","冲击卡","การ์ดรัช")}</span>
        <b>{t("Turn "+scores.turn,"第 "+scores.turn+" 回合","เทิร์น "+scores.turn)}</b></div>
    </div>}
  </>;
}
