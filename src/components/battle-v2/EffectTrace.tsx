import { useMemo } from "react";
import type { BattleViewV2, CardDatabase, VisibleCardV2 } from "@hero-rush/game-core";
import { useCardText } from "../../i18n/cardText";
import { battleLabel } from "../../i18n/battle";
import { useLocale } from "../../i18n/locale";
import { openPrints, statTrace } from "../../features/battle/presentation/effectHistory";
import { KEYWORD_LABELS } from "./BattleCardV2";
import "./effectTrace.css";

export default function EffectTrace({ card, view, events, db }: {
  card: VisibleCardV2; view: BattleViewV2; events: readonly unknown[]; db: CardDatabase;
}) {
  const { t } = useLocale();
  const copy = useCardText();
  const trace = useMemo(() => statTrace(card, view, events), [card, view, events]);
  if (!trace) return null;
  const prints = openPrints(view);
  return <section className="hra-stat-history scrollbar-thin">
    {trace.changed.map(([stat, base, now]) => <div key={stat}>
      <strong>{battleLabel(stat, t)}</strong>
      <span>{base} → <b>{now}</b></span>
    </div>)}
    {card.gainedKeywords.length > 0 && <p>+ {card.gainedKeywords.map(k => battleLabel(KEYWORD_LABELS[k], t)).join(" · ")}</p>}
    {trace.recent.length > 0 && <>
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
