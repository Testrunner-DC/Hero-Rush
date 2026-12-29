import type { BattleViewV2, Card, GameEventV2 } from "@hero-rush/game-core";
import { useLocale } from "../../i18n/locale";
import { useCardText } from "../../i18n/cardText";
import { openPrints } from "../../features/battle/presentation/effectHistory";
import LocalizedCardFace from "../LocalizedCardFace";

export function EffectSteps({view, events, source, selected, destination, cards}:{
  view:BattleViewV2; events:readonly unknown[]; source:string; selected:ReadonlySet<string>;
  destination:boolean; cards:ReadonlyMap<string,Card>;
}) {
  const {t}=useLocale();
  const text=useCardText();
  const d=view.pendingDecision;
  if (d?.kind!=="EFFECT_TARGETS") return null;
  const history=events.slice(-18).reverse() as GameEventV2[];
  const completed:string[]=[];
  let requests=0;
  for(const e of history) {
    if (!e) continue;
    if (e.type==="EFFECT_TARGETS_REQUESTED" && (e.sourceCardId!==source || ++requests>1)) break;
    if (e.type==="TURN_STARTED" || e.type==="TURN_ENDED" || e.type==="OPTIONAL_EFFECT_CHOSEN" ||
      e.type==="EFFECT_TARGETS_CANCELLED" || (e.type==="EFFECT_PRESENTED" && e.sourceCardId!==source)) break;
    if(e.type==="CARDS_BANISHED" && e.sourceCardId===source) {completed.push(...e.cardIds); break;}
  }
  const prints=openPrints(view);
  const previous=completed.map(id=>cards.get(prints.get(id)??"")).filter((c):c is Card=>!!c);
  const hasPlace=d.choices.some(id=>id.startsWith("zone:"));
  const placed=[...selected].some(id=>id.startsWith("zone:"));
  if(!previous.length && !hasPlace && d.max===1) return null;
  return <div className="hra-steps" aria-live="polite">
    {previous.map((c,i)=><span key={i} title={text(c).name}>✓ {t("Pruned","已裁剪","ตัดออก")}
      <LocalizedCardFace card={c} intent="board" className="w-5" /></span>)}
    <span data-now={!destination && !placed || undefined}>{destination || placed ? "✓ " : "● "}
      {t("Target","目标","เป้าหมาย")} {selected.size-Number(placed)}</span>
    {hasPlace && <span data-now={destination || undefined}>{placed?"✓ ": "› "}{t("Position","落点","ตำแหน่ง")}</span>}
  </div>;
}
