import { useLocale } from "../../i18n/locale";
import { useCardText } from "../../i18n/cardText";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import type { BattleViewV2, Card, VisibleCardV2 } from "@hero-rush/game-core";
import LocalizedCardFace from "../LocalizedCardFace";

interface MulliganPanelV2Props {
  view: BattleViewV2;
  cardByDefinitionId: ReadonlyMap<string, Card>;
  selectedCardIds: ReadonlySet<string>;
  submitting?: boolean;
  guide?: React.ReactNode;
  onToggle: (cardId: string) => void;
  onCardFocus?: (card: VisibleCardV2) => void;
  onShowDetail?: () => void;
  onSubmit: (cardIds: string[]) => void;
  onClear: () => void;
}

export default function MulliganPanelV2({
  view,
  cardByDefinitionId,
  selectedCardIds,
  submitting = false,
  guide,
  onToggle,
  onCardFocus,
  onShowDetail,
  onSubmit,
  onClear,
}: MulliganPanelV2Props) {
  const { t } = useLocale();
  const cardText = useCardText();
  const [minimized, setMinimized] = useState(false);
  const decision = view.pendingDecision?.kind === "MULLIGAN" ? view.pendingDecision : null;
  useEffect(() => setMinimized(false), [decision?.id]);
  const choiceCards = useMemo(() => {
    if (!decision) return [];
    const visibleHand = new Map(view.players.flatMap((player) => player.hand).map((card) => [card.instanceId, card]));
    return decision.choices.flatMap((cardId) => {
      const card = visibleHand.get(cardId);
      return card ? [card] : [];
    });
  }, [decision, view.players]);

  if (!decision) return null;
  if (minimized) return createPortal(
    <button type="button" onClick={() => setMinimized(false)}
      className="fixed bottom-4 right-4 z-[125] min-h-10 rounded-lg bg-[#d73723] px-4 text-[13px] font-semibold text-white shadow-md hover:bg-[#b72b1a]"
      data-ui-contract="hero-rush-v2-restore-decision">
      {t("Resume mulligan", "恢复起始手牌调度", "กลับไปเปลี่ยนมือ")}
    </button>,
    document.body,
  );

  return createPortal(
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/35 py-3 pr-3 max-lg:z-[125] max-lg:!pl-3"
      style={{ paddingLeft: "calc(var(--hero-rush-v2-detail-inset, 232px) + 16px)" }}
      data-ui-contract="hero-rush-v2-mulligan-modal">
      <section role="dialog" aria-modal="true" aria-labelledby="mulligan-title"
        className="flex max-h-[calc(100dvh-24px)] w-full max-w-[520px] flex-col overflow-hidden rounded-xl bg-white px-3 text-[13px] leading-5 text-slate-900 shadow-[0_12px_44px_rgba(15,23,42,.2)] sm:max-w-[980px] sm:px-5">
        <header className="flex shrink-0 items-center justify-between gap-2 pt-2 sm:pt-3">
          <h2 id="mulligan-title" className="mr-auto text-base font-bold tracking-tight sm:text-lg">{t("Opening hand", "起始手牌调度", "มือเริ่มต้น")}</h2>
          {onShowDetail && (
            <button type="button" onClick={onShowDetail} className="min-h-10 shrink-0 px-1 text-xs font-semibold text-red-700">
              {t("Card details", "查看卡牌", "ดูการ์ด")}
            </button>
          )}
          <button type="button" onClick={() => setMinimized(true)}
            className="min-h-9 rounded-md px-2 text-xs font-semibold text-slate-600 hover:bg-slate-100">
            {t("Minimize", "最小化", "ย่อ")}
          </button>
        </header>
        <div className="min-h-0 overflow-y-auto overscroll-contain pb-3 scrollbar-thin">
          {guide}
          <p className="mb-3 text-xs leading-5 text-slate-600 sm:text-[13px]">
            {t(`Choose up to ${decision.max} cards to replace. They go to the bottom of your deck. Draw the same number, then shuffle.`, `选择 0–${decision.max} 张放到牌库底。补等量牌后洗牌。`, `เลือกเปลี่ยนได้สูงสุด ${decision.max} ใบ นำการ์ดที่เลือกไว้ใต้เด็ค จั่วจำนวนเท่ากันแล้วสับเด็ค`)}
          </p>
          <div className="grid grid-cols-3 gap-x-2 gap-y-3 sm:grid-cols-6 lg:gap-x-3" data-ui-contract="hero-rush-v2-mulligan-six-card-grid">
            {choiceCards.map((card, index) => {
              const definition = cardByDefinitionId.get(card.definitionId);
              const name = definition ? cardText(definition).name : `${t("Unknown card", "未知卡牌", "ไม่ทราบการ์ด")} ${index + 1}`;
              const selected = selectedCardIds.has(card.instanceId);
              return (
                <button key={card.instanceId} type="button" aria-pressed={selected} disabled={submitting}
                  onClick={() => onToggle(card.instanceId)} onMouseEnter={() => onCardFocus?.(card)} onFocus={() => onCardFocus?.(card)}
                  className="group min-w-0 text-left focus-visible:outline-offset-[-2px] disabled:opacity-50">
                  <span className="relative block aspect-[746/1041] w-full overflow-hidden rounded-[5%] bg-slate-100 transition group-hover:brightness-105">
                    {definition && <LocalizedCardFace card={definition} intent="detail" className="h-full w-full object-contain" />}
                    {selected && <span aria-hidden className="absolute inset-0 grid place-items-center bg-slate-950/35">
                      <span className="grid size-8 place-items-center rounded-full bg-[#d73723] text-base font-bold text-white">✓</span>
                    </span>}
                  </span>
                  <strong className={`mt-1 block truncate text-xs leading-5 ${selected ? "text-[#be2c1b]" : "text-slate-900"}`} title={name}>{name}</strong>
                  <span className="flex justify-between text-xs tabular-nums text-slate-600">
                    <span>{t("PWR", "战", "พลัง")} {card.effectivePower}</span><span>R{card.effectiveRange}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        <footer className="flex shrink-0 flex-wrap items-center gap-2 border-t border-slate-100 py-2 sm:py-3">
          <span className="mr-auto font-semibold tabular-nums text-slate-600" aria-live="polite">
            {t("Selected", "已选", "เลือกแล้ว")} {selectedCardIds.size}/{decision.max}
          </span>
          <button type="button" disabled={submitting || selectedCardIds.size === 0} onClick={onClear}
            className="min-h-10 rounded-lg px-3 font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-40">{t("Clear", "清空选择", "ล้าง")}</button>
          <button type="button" disabled={submitting} onClick={() => onSubmit([...selectedCardIds])}
            className="min-h-10 rounded-lg bg-[#d73723] px-4 font-bold text-white hover:bg-[#b72b1a] disabled:opacity-50">
            {submitting ? t("Submitting…", "正在提交…", "กำลังส่ง…") : selectedCardIds.size === 0 ? t("Keep hand", "不调度", "เก็บมือเดิม") : `${t("Replace", "调度", "เปลี่ยน")} ${selectedCardIds.size}`}
          </button>
        </footer>
      </section>
    </div>,
    document.body,
  );
}
