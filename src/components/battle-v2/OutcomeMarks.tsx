import type { LocatedOutcome, Outcome } from "../../features/battle/presentation/outcomeMarks";
import { battleLabel } from "../../i18n/battle";
import { useLocale } from "../../i18n/locale";
import { KEYWORD_LABELS } from "../../features/battle/presentation/cardStatus";

const signed = (n:number) => (n > 0 ? "+" : "−") + Math.abs(n);
function label(item:Outcome, t:ReturnType<typeof useLocale>["t"]) {
  switch (item.kind) {
    case "origin": return battleLabel(item.activation === "action" ? "起动效果" : item.activation === "response" ? "应对·起动" : "触发效果",t);
    case "power": return signed(item.delta);
    case "level": return "Lv " + signed(item.delta);
    case "range": return "R " + signed(item.delta);
    case "void": return battleLabel("虚空区", t) + " " + signed(item.delta);
    case "ability": return (item.delta > 0 ? "+ " : "− ") + battleLabel(KEYWORD_LABELS[item.keyword], t);
    case "attachment": return battleLabel(item.delta > 0 ? "CARD_ATTACHED" : "CARD_DETACHED", t)
      + (Math.abs(item.delta) > 1 ? " ×" + Math.abs(item.delta) : "");
    case "moveLock": return battleLabel("CARD_MOVE_FORBIDDEN", t);
    case "attackLock": return battleLabel("CARD_ATTACK_FORBIDDEN", t);
  }
}

function Stamp({item}:{item:Outcome}) {
  if (item.kind === "origin") return <path fill="#ffdd6b" stroke="#101929" d="M30 46 49 4 73 4 53 23 68 24 33 59 42 36Z"/>;
  if (item.kind === "attachment") return <g stroke="#65faff" fill="none" strokeWidth="3">
    <path d="M40 8 57 8 70 24 52 47 41 39M60 61 43 61 30 45 48 22 59 30" />
    <path d="m40 46 20-23" stroke="#fff"/>
  </g>;
  if (item.kind === "void") return <>
    <path fill="#8e53ff" d="M2 70 40 36 13 48 80 4 54 26 95 9 44 46 66 39Z" />
    <path fill="#fff" d="M12 65 48 31 31 41 83 9 48 42 60 36Z" />
  </>;
  if (item.kind === "moveLock" || item.kind === "attackLock") return <g stroke="#ffbe72" strokeWidth="3">
    <path fill="#100f22" d="M39 24h22v18H39ZM43 24v-5a7 7 0 0 1 14 0v5" />
    <path d="M50 30v6M9 35h25m32 0h25" stroke="white"/>
  </g>;
  return <path transform={item.delta < 0 ? "rotate(180 50 35)" : ""} fill="currentColor" stroke="#0a1126"
    d="M7 43 16 16 24 45 16 34ZM79 40 85 24 91 48 85 39ZM24 29 31 7 32 26 30 21Z"/>;
}

export function OutcomeMarks({marks,onClear}:{marks:LocatedOutcome[];onClear?:()=>void}) {
  const { t } = useLocale();
  if (!marks.length) return null;
  const latest = marks.reduce((last,m) => m.delay > last.delay ? m : last);
  return <>{marks.map(mark => {
    const head = mark.changes[0];
    return <div key={mark.card ?? "void-"+mark.seat} className="hra-outcome" data-result-kind={head.kind}
      style={{left:mark.x+"%",top:mark.y+"%",width:mark.width,animationDelay:mark.delay+"ms"}}
      onAnimationEnd={e=>{ if (mark === latest && e.target === e.currentTarget) onClear?.(); }}>
      <svg viewBox="0 0 100 70" aria-hidden="true" data-tone={head.delta > 0 ? "up" : "down"}><Stamp item={head}/></svg>
      {mark.changes.slice(0,2).map((item,index) => <b key={index} data-tone={item.delta > 0 ? "up" : "down"}
        data-value={item.kind}>{label(item,t)}{index===1 && mark.changes.length>2 ? " …" : ""}</b>)}
    </div>;
  })}</>;
}
