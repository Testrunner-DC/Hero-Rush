import { useBattleFeedback } from "../../hooks/useBattleFeedback";
import {back} from "../../utils/outfit";
import { useLocale } from "../../i18n/locale";
import { useCardText } from "../../i18n/cardText";
import { useMemo } from "react";
import { useDecisionOverlay } from "./BattleOverlayV2";
import { useOpeningDeal } from "./useOpeningDeal";
import "./openingHand.css";
import SpaceAction from "./SpaceAction";
import type { BattleViewV2, Card, PlayerIndex, VisibleCardV2 } from "@hero-rush/game-core";
import LocalizedCardFace from "../LocalizedCardFace";

interface MulliganPanelV2Props {
  view: BattleViewV2;
  cardByDefinitionId: ReadonlyMap<string, Card>;
  selectedCardIds: ReadonlySet<string>;
  motion: boolean;
  review?: { seat: PlayerIndex; cardIds: string[]; drawnIds: string[] };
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
  motion,
  review,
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

  const decision = view.pendingDecision?.kind === "MULLIGAN" ? view.pendingDecision : null;
  const seat = review?.seat ?? decision?.actor;
  const choiceCards = useMemo(() => {
    const ids = review?.cardIds ?? decision?.choices;
    if (!ids) return [];
    const visibleHand = new Map(view.players.flatMap((player) => player.hand).map((card) => [card.instanceId, card]));
    return ids.flatMap((cardId) => {
      const card = visibleHand.get(cardId);
      return card ? [card] : [];
    });
  }, [decision, review, view.players]);

  const { ref, restore, minimize } = useDecisionOverlay(t("Resume mulligan", "恢复起始手牌调度", "กลับไปเปลี่ยนมือ"), true, !!decision && !review);
  const { sound, volume } = useBattleFeedback();
  useOpeningDeal(ref, review ? undefined : decision?.actor, motion, !!restore, false, sound ? volume : 0);
  if (seat === undefined) return null;
  if (!review && restore) return restore;

  return (
    <div ref={ref} className="hra-opening" role="region" aria-labelledby="mulligan-title"
      data-ui-contract="hero-rush-v2-opening-hand" data-opening-seat={seat} data-opening-review={review ? "true" : undefined}>
      <div className="hra-opening-layout">
        <header>
          <h2 id="mulligan-title" className="mr-auto"><bdi>{view.players[seat].name}</bdi> · {review
            ? t("Mulligan result", "调度结果", "ผลการเปลี่ยนมือ") : t("Opening hand", "起始手牌调度", "มือเริ่มต้น")}</h2>
          {onShowDetail && (
            <button type="button" onClick={onShowDetail} className="hra-open-detail">
              {t("Card details", "查看卡牌", "ดูการ์ด")}
            </button>
          )}
          {!review && <button type="button" onClick={minimize} className="hra-open-fold">
            {t("Minimize", "最小化", "ย่อ")}
          </button>}
        </header>
        {review ? <p role="status">{t("New cards are marked", "已标出新抽到的牌", "ทำเครื่องหมายการ์ดที่จั่วใหม่แล้ว")}</p> : decision && (guide ?? <p>
            {t(`Choose up to ${decision.max} cards to replace. They go to the bottom of your deck. Draw the same number, then shuffle.`, `选择 0–${decision.max} 张放到主卡组底。补等量牌后洗牌。`, `เลือกเปลี่ยนได้สูงสุด ${decision.max} ใบ นำการ์ดที่เลือกไว้ใต้เด็ค จั่วจำนวนเท่ากันแล้วสับเด็ค`)}
        </p>)}
        <div className="hra-opening-cards" data-ui-contract="hero-rush-v2-mulligan-six-card-grid">
          {choiceCards.map((card, index) => {
            const definition = cardByDefinitionId.get(card.definitionId);
            const name = definition ? cardText(definition).name : `${t("Unknown card", "未知卡牌", "ไม่ทราบการ์ด")} ${index + 1}`;
            const selected = selectedCardIds.has(card.instanceId);
            const drawn = review?.drawnIds.includes(card.instanceId);
            return (
              <button key={card.instanceId} type="button" aria-pressed={review ? undefined : selected} disabled={submitting && !review} data-new-opening-card={drawn || undefined}
                onClick={() => { onCardFocus?.(card); if (!review) onToggle(card.instanceId); }} onMouseEnter={() => onCardFocus?.(card)} onFocus={() => onCardFocus?.(card)}
                className="min-w-0 text-left">
                <span className="hra-opening-face" style={view.players[seat].appearance?.main?{backgroundImage:"url("+back(view.players[seat].appearance?.main,"main")+")"}:undefined}>
                  {definition && <LocalizedCardFace card={definition} intent="board" loading={review ? "eager" : undefined} className="h-full w-full object-contain" />}
                  {drawn ? <span className="hra-exchange">{t("New", "新抽到", "จั่วใหม่")}</span>
                    : !review && selected && <span aria-hidden className="hra-exchange">{t("Replace", "调度", "เปลี่ยน")}</span>}
                </span>
                <strong title={name}>{name}</strong>
                <span className="flex justify-between tabular-nums">
                  <span>{t("PWR", "战", "พลัง")} {card.effectivePower}</span><span>R{card.effectiveRange}</span>
                </span>
              </button>
            );
          })}
        </div>
        {!review && decision && <footer>
          <span aria-live="polite">
            {t("Selected", "已选", "เลือกแล้ว")} {selectedCardIds.size}/{decision.max}
          </span>
          <button type="button" disabled={submitting || selectedCardIds.size === 0} onClick={onClear}
            className="hra-open-clear">{t("Clear", "清空选择", "ล้าง")}</button>
          <SpaceAction disabled={submitting} onClick={() => onSubmit([...selectedCardIds])}
            className="hra-open-submit">
            {submitting ? t("Submitting…", "正在提交…", "กำลังส่ง…") : selectedCardIds.size === 0 ? t("Keep hand", "不调度", "เก็บมือเดิม") : `${t("Replace", "调度", "เปลี่ยน")} ${selectedCardIds.size}`}
          </SpaceAction>
        </footer>}
      </div>
    </div>
  );
}
