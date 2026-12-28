import type { Card, Deck } from "@hero-rush/game-core/card";
import { useLocale } from "../i18n/locale";
import { useCardText } from "../i18n/cardText";
import { deckLabel } from "../i18n/deck";
import { stackDeckEntries } from "../features/decks/deckStacks";
import LocalizedCardFace from "./LocalizedCardFace";

export default function DeckComposition({ deck, cardMap, onClose }: {
  deck: Deck; cardMap: ReadonlyMap<string, Card>; onClose: () => void;
}) {
  const { t, locale } = useLocale();
  const text = useCardText();
  const sections = [
    { entries: stackDeckEntries(deck.main_deck), label: t("Characters", "角色卡", "การ์ดตัวละคร"), empty: 0 },
    { entries: stackDeckEntries(deck.rush_deck ?? []), label: t("Rush Points", "冲击卡", "รัชพอยต์"), empty: t("Auto", "自动", "อัตโนมัติ") },
  ];
  return <div className="hra-composition">
    <header><div><h2 id="deck-composition-title">{t("Deck list", "构筑牌表", "รายการเด็ค")}</h2><p>{deckLabel(deck.name, locale)}</p></div>
      <button type="button" onClick={onClose} aria-label={t("Close", "关闭", "ปิด")}>×</button></header>
    {sections.map(({ entries, label, empty }) => <section key={label}>
      <h3>{label} <span>{entries.reduce((sum, entry) => sum + entry.count, 0) || empty}</span></h3>
      <ul>{entries.map(({ card_no, count }) => {
        const card = cardMap.get(card_no);
        return <li key={card_no}>
          {card && <LocalizedCardFace card={card} intent="thumb" className="hra-composition-face" />}
          <span><b>{card ? text(card).name : card_no}</b><small>{card_no}</small></span><strong>×{count}</strong>
        </li>;
      })}</ul>
    </section>)}
  </div>;
}
