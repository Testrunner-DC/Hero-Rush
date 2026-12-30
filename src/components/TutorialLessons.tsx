import { tutorialUrl } from "../battle-v2/tutorialLaunch";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { useLocale } from "../i18n/locale";
import { lessonText } from "../battle-v2/lessonText";
import { puzzleProgress } from "../battle-v2/usePuzzle";
import { tutorialSteps } from "../battle-v2/tutorialSteps";
import TutorialTurn from "./TutorialTurn";
import { puzzles } from "../battle-v2/puzzles";

const ids = puzzles.map(p => p.id);

export default function TutorialLessons() {
  const { t } = useLocale();
  const { user } = useAuth();
  const lessons = lessonText(t);
  const completed = new Set(ids.filter(id => user && puzzleProgress(user.id, id)));
  const { hash } = useLocation();
  const navigate = useNavigate();
  const focus = useRef<HTMLDivElement>(null);
  const topic = ids.find(id => hash === "#"+id);
  const active = topic ?? ids.find(id => !completed.has(id)) ?? ids[0];
  const step = ids.indexOf(active);
  const lesson = lessons[active];
  const directions = tutorialSteps(active,t);
  const [preview, setPreview] = useState(0);
  const finished = preview >= directions.length;
  const current = Math.min(preview,directions.length-1);
  const cue = directions[current];
  const zones = {
    enemy:t("Enemy","敌方先锋","ฝ่ายตรงข้าม"),base:t("Base","基地","ฐาน"),
    flank:t("Flank","侧翼","ปีก"),front:t("Vanguard","先锋","แนวหน้า"),
    right:t("Flank","侧翼","ปีก"),rear:t("Rear","后卫","แนวหลัง"),
    hand:t("Hand","手牌","มือ"),control:t("Actions","操作","คำสั่ง"),
  };
  function select(id: typeof active) {
    setPreview(0);
    navigate("#"+id, {replace:true});
    if (window.matchMedia("(max-width:680px)").matches) focus.current?.scrollIntoView({block:"nearest"});
  }
  useEffect(()=>{
    setPreview(0);
    if (topic) focus.current?.scrollIntoView({block:"nearest"});
  },[topic]);
  return <section className="hra-lessons">
    <h2>{t("Practice one rule", "分步练习", "ฝึกทีละเรื่อง")}
      <small>{completed.size} / {ids.length}</small>
    </h2>
    <div className="hra-course">
      <div className="hra-lesson-list" role="group" aria-label={t("Exercises","单项练习","แบบฝึก")}>
        {ids.map((id, i) => <button key={id} aria-pressed={id === active} onClick={() => select(id)}>
          <b>{String(i + 1).padStart(2,"0")}</b>{lessons[id].label}
          {completed.has(id) && <span aria-label={t("Completed","已完成","สำเร็จ")}>✓</span>}
        </button>)}
      </div>
      <div ref={focus} className="hra-lesson-focus">
        <div className="hra-lesson-phase">
          {active === "opening" ? t("Before the first turn","开局准备","เตรียมเกม") :
            active === "response" ? t("Battle · Counter","战斗 · 应对步骤","ต่อสู้ · ตอบโต้") :
            active === "layout" || active === "breach" ? t("Battle","战斗","ต่อสู้") : t("Action","行动","แอ็กชัน")}
        </div>
        <h3>{lesson.label}</h3>
        <p>{lesson.rule}</p>
        <div className="hra-lesson-goal"><b>{t("Your move","本次目标","เป้าหมาย")}</b>{lesson.goal}</div>
        <div className="hra-step-tabs" role="group" aria-label={t("Walkthrough","分步演示","ขั้นตอน")}>
          {directions.map(({text},i)=><button key={i} aria-label={(i+1)+" · "+text} aria-pressed={current===i} title={text} onClick={()=>setPreview(i)}>{i+1}</button>)}
        </div>
        <div className="hra-demo-board">
          <div className="hra-demo-zones" role="group" aria-label={t("Try the highlighted action","试点高亮位置","ลองแตะจุดที่ไฮไลต์")}>
            {Object.entries(zones).map(([key,label])=>key===cue.focus && !finished ?
              <button key={key} data-zone={key} onClick={()=>setPreview(current+1)}>{cue.label}</button> :
              <span key={key} data-zone={key}>{label}</span>)}
          </div>
          <div aria-live="polite">
            <b>{finished ? t("Walkthrough complete","演示结束","จบการสาธิต") :
              t("Tap the highlight","点选亮起的位置","แตะจุดที่ไฮไลต์")}</b>
            <p>{finished ? t("Try it at the table to complete the exercise.","进入实战完成本题，才会记录进度。","ลองเล่นบนกระดานเพื่อบันทึกผล") : cue.text}</p>
            {finished && <button onClick={()=>setPreview(0)}>↺ {t("Replay","再看一次","ดูอีกครั้ง")}</button>}
          </div>
        </div>
        <div className="hra-lesson-actions">
          <Link className="hra-start-lesson" to={tutorialUrl(active)}>{t("Try it","练这一项","ลองฝึก")} →</Link>
          {preview > 0 && <button onClick={()=>setPreview(preview-1)}>‹ {t("Back","上一步","ย้อนกลับ")}</button>}
          {!finished ? <button onClick={()=>setPreview(current+1)}>{current === directions.length - 1 ? t("Finish demo","结束演示","จบการสาธิต") : t("Next step","下一步","ถัดไป")} ›</button> :
            step < ids.length - 1 && <button onClick={() => select(ids[step + 1])}>{t("Next topic","下一项","เรื่องถัดไป")} ›</button>}
        </div>
      </div>
    </div>
    <TutorialTurn/>
  </section>;
}
