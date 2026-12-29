import { useMemo } from "react";
import type { BattleViewV2, CardDatabase, VisibleCardV2 } from "@hero-rush/game-core";
import { useCardText } from "../../i18n/cardText";
import { battleLabel } from "../../i18n/battle";
import { useLocale } from "../../i18n/locale";
import { openPrints, statTrace } from "../../features/battle/presentation/effectHistory";
import { cardKeywords, cardMarks } from "../../features/battle/presentation/cardStatus";
import "./effectTrace.css";

export default function EffectTrace({ card, view, events, db }: {
  card: VisibleCardV2; view: BattleViewV2; events: readonly unknown[]; db: CardDatabase;
}) {
  const { t } = useLocale();
  const copy = useCardText();
  const trace = useMemo(() => statTrace(card, view, events), [card, view, events]);
  const onBoard = view.players.some(p => [...Object.values(p.field),p.baseCards].some(zone =>
    zone.some(c => c.instanceId === card.instanceId)));
  const words = onBoard ? cardKeywords(card,t) : [];
  const flags = card.traits;
  const traits = flags ? [
    flags.entered && t("Entered this turn","本回合入场","ลงสนามเทิร์นนี้"),
    flags.moved && t("Moved this turn","本回合已移动","เคลื่อนที่แล้ว"),
    ...cardMarks(card,t).filter(mark => mark.kind !== "up" && mark.kind !== "down").map(mark => mark.label),
  ].filter(Boolean) : [];
  if (!trace && !traits.length && !words.length && !card.contributions?.length) return null;
  const prints = openPrints(view);
  return <section className="hra-stat-history scrollbar-thin">
    {traits.length > 0 && <div className="hra-traits">{traits.map(label => <span key={String(label)}>{label}</span>)}</div>}
    {trace?.changed.map(([stat, base, now]) => <div key={stat}>
      <strong>{battleLabel(stat, t)}</strong>
      <span>{base} → <b>{now}</b></span>
    </div>)}
    {words.length > 0 && <p>{words.map(w => w.label).join(" · ")}</p>}
    {card.contributions?.map((item,i) => {
      const print = item.source && prints.get(item.source);
      const source = print && db.cards.find(c=>c.id===print);
      const duration = item.duration==="turn" ? t("This turn","本回合","เทิร์นนี้") :
        item.duration==="while_source_present" ? t("Continuous","持续生效中","ต่อเนื่อง") : t("Persistent","持续保留","คงอยู่");
      return <div className="hra-source" key={i}>
        <span>{source ? copy(source).name : t("Effect","效果","เอฟเฟกต์")}</span>
        <b>{battleLabel(item.type,t)} {item.mode==="replace" ? t("Set","替换","กำหนด") : t("Modifier","修正","ปรับ")}</b>
        <small>{duration}</small>
      </div>;
    })}
    {trace && trace.recent.length > 0 && <>
      <h3>{t("Recent changes this turn", "本回合最近变化", "การเปลี่ยนแปลงล่าสุดในเทิร์นนี้")}</h3>
      {trace.recent.map((entry, i) => {
        const print = !entry.adjustmentOnly && entry.sourceCardId !== card.instanceId && prints.get(entry.sourceCardId);
        const source = print && db.cards.find(c => c.id === print);
        return <div key={i}>
          <span className="truncate">{source ? copy(source).name : battleLabel("CARD_VALUE_CHANGED", t)}</span>
          <b>{battleLabel(entry.valueType, t)} {entry.delta > 0 ? "+" : ""}{entry.delta}</b>
        </div>;
      })}
    </>}
  </section>;
}
