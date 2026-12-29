import { memo, useMemo, useState } from "react";
import { useCardText } from "../../i18n/cardText";
import { useLocale } from "../../i18n/locale";
import { battleFeed } from "../../features/battle/presentation/battleLogV2";
import { battleRecord, type RecordLine } from "../../features/battle/presentation/battleRecord";
import { useRecordWindow, type createLogPosition } from "./useRecordWindow";
import "./battleRecord.css";

type Feed = Parameters<typeof battleFeed>;
type Props = {
  events: Feed[0]; view: Feed[1]; cards: Feed[2]; definitions: Feed[3];
  bottom: 0 | 1; position: ReturnType<typeof createLogPosition>;
  inspect: (card: Feed[2][number]) => void;
};

export default memo(function BattleEventLog({ events, view, cards, definitions, bottom, position, inspect }: Props) {
  const { locale, t } = useLocale();
  const cardText = useCardText();
  const rows = useMemo(() => battleRecord(battleFeed(events, view, cards, definitions, cardText, {locale,t}), view),
    [events, view, cards, definitions, cardText, locale, t]);
  const { ref, visible, onScroll, following, latest } = useRecordWindow(rows, position);
  const [expanded, setExpanded] = useState(() => new Set(position.expanded));
  function line({ text, card, detail, event }: RecordLine) {
    const seat = "actor" in event ? event.actor : event.type === "GAME_WON" ? event.winner :
      event.type === "BREACH_HIT" ? event.attacker : undefined;
    return <div className="hra-record-line" data-side={seat == null ? undefined : seat === bottom ? "bottom" : "top"}>
      {card ? <button type="button" onClick={() => inspect(card)}>{text}</button> : text}
      {detail && <small>{detail}</small>}
    </div>;
  }
  return <div className="hra-record">
    <ol className="hra-feed scrollbar-thin" ref={ref} onScroll={onScroll} tabIndex={0}
      aria-label={t("Match log","对局记录","บันทึกการต่อสู้")}>
      {!visible.length && <li>{t("Waiting for a move", "等待对局操作", "กำลังรอการเล่น")}</li>}
      {visible.map(({ main, turn, active, result, steps }, i) => {
        const id = position.key(visible[i]);
        const shown = main.event.type === "EFFECT_PRESENTED" ? Math.min(3, steps.length) : 0;
        const extra = steps.slice(shown);
        return <li key={id} data-entry={id}>
          {turn !== visible[i-1]?.turn && <h3 data-side={active === bottom ? "bottom" : "top"}>
            {t("Turn", "回合", "เทิร์น")} {turn}<span>{view.players[active].name}</span>
          </h3>}
          {line(main)}
          {steps.slice(0, shown).map((s, k) => <div className="hra-record-result" key={k}>{line(s)}</div>)}
          {result && <div className="hra-record-result">{line(result)}</div>}
          {!!extra.length && <details open={expanded.has(id)}>
            <summary onClick={e => {
              e.preventDefault();
              if (expanded.has(id)) position.expanded.delete(id);
              else position.expanded.add(id);
              setExpanded(new Set(position.expanded));
            }}>{t("Details", "明细", "รายละเอียด")} · {extra.length}</summary>
            {expanded.has(id) && extra.map((s,k) => <div key={k}>{line(s)}</div>)}
          </details>}
        </li>;
      })}
    </ol>
    {!following && <button type="button" className="hra-record-latest" onClick={latest}>
      ↓ {t("Latest", "回到最新", "ล่าสุด")}
    </button>}
  </div>;
});
