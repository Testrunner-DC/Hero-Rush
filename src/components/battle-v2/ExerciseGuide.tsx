import type { BattleViewV2 } from "@hero-rush/game-core";
import { Link, useNavigate } from "react-router-dom";
import { useLocale, type Translate } from "../../i18n/locale";
import { puzzles, type Puzzle } from "../../battle-v2/puzzles";
import { tutorialUrl } from "../../battle-v2/tutorialLaunch";
import { exerciseHint, tutorialSteps } from "../../battle-v2/tutorialSteps";
import { lessonText } from "../../battle-v2/lessonText";

export function exerciseGuide(puzzle: Puzzle, view: BattleViewV2, done: boolean, saved: boolean, t: Translate) {
  const id = puzzle.id;
  const steps = tutorialSteps(id,t);
  const next = puzzles[puzzles.indexOf(puzzle)+1];
  const label = lessonText(t)[id].label;
  return (selected: ReadonlySet<string>, front: string | null, activating: boolean) => {
    const hint = exerciseHint(id,view,selected,front,activating);
    const message = done ? saved ? t("Complete","挑战完成","สำเร็จ") :
      t("Complete · Progress not saved","已完成，进度未保存","สำเร็จ · บันทึกไม่ได้") :
      !hint ? t("Off track? Retry this exercise.", "偏离目标可点「重试本题」。", "ลองใหม่เพื่อกลับไปฝึกตามเป้าหมาย") :
      view.pendingDecision?.kind === "EFFECT_TARGETS" && !selected.size ?
        t("Select your vanguard as the host.", "选中先锋作为结附目标。", "เลือกตัวแนวหน้าเป็นเป้าหมาย") : steps[hint.index].text;
    return {exercise:true,cards:done ? [] : hint?.cards ?? [],content:
      <div className="shrink-0 border-l-4 border-amber-400 bg-[#162445] px-2 py-1.5 text-xs leading-4 text-white" role="status"
        data-exercise={id} data-step={done ? "done" : hint ? hint.index+1 : "retry"}>
        <strong className="text-amber-300">{label} · {done ? "✓" : hint && (hint.index+1)+"/"+steps.length} </strong>
        {message}
        {done && next && <Link className="inline-block px-2 py-1 font-bold underline" replace to={tutorialUrl(next.id)}>
          {t("Next","下一题","ข้อต่อไป")} →
        </Link>}
      </div>};
  };
}

export function ExercisePicker({puzzle,disabled}:{puzzle:Puzzle;disabled:boolean}) {
  const {t} = useLocale();
  const navigate = useNavigate();
  const lessons = lessonText(t);
  return <label className="relative grid h-7 min-w-12 place-items-center rounded bg-slate-100 px-1 font-bold text-slate-900 focus-within:ring-2 focus-within:ring-blue-500">
    <span aria-hidden="true">{puzzles.indexOf(puzzle)+1}/{puzzles.length} ▾</span>
    <select className="absolute inset-0 size-full cursor-pointer opacity-0"
    disabled={disabled} aria-label={t("Switch exercise","切换练习","เปลี่ยนแบบฝึก")} value={puzzle.id}
    onChange={event=>{
      const next = puzzles.find(item=>item.id===event.target.value);
      if (next && next!==puzzle) navigate(tutorialUrl(next.id),{replace:true});
    }}>
    {puzzles.map((item,i)=><option key={item.id} value={item.id}>{i+1} · {lessons[item.id].label}</option>)}
    </select>
  </label>;
}
