import { useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { BattleViewV2, Card } from "@hero-rush/game-core";
import type { GameCommandV2Message } from "@hero-rush/protocol";
import { decisionAnswer } from "../../features/battle/presentation/decisionBindingV2";
import { moveTrigger, visibleCards } from "../../features/battle/presentation/decisionPresentationV2";
import { effectExcerpt } from "../../features/battle/presentation/effectExcerpt";
import { useBattleMotion } from "../../hooks/useBattleFeedback";
import { battleLabel } from "../../i18n/battle";
import { useCardText } from "../../i18n/cardText";
import { useLocale } from "../../i18n/locale";
import LocalizedCardFace from "../LocalizedCardFace";
import { useDecisionOverlay } from "./BattleOverlayV2";
import { effectOrigin, useEffectEntrance } from "./useEffectEntrance";
import SpaceAction from "./SpaceAction";
import "./effectOrder.css";

type Order = Extract<NonNullable<BattleViewV2["pendingDecision"]>, { kind:"ORDER_TRIGGERS" | "ORDER_CONTINUOUS" }>;

export default function EffectOrder({ pitch, decision, view, cards, busy, submit }: {
  pitch: RefObject<HTMLElement>; decision: Order; view: BattleViewV2; cards: ReadonlyMap<string, Card>;
  busy: boolean; submit: (command: GameCommandV2Message) => void;
}) {
  const { t } = useLocale();
  const { motion } = useBattleMotion();
  const cardText = useCardText();
  const [order, setOrder] = useState(() => [...decision.choices]);
  const [skipped, setSkipped] = useState(() => new Set<string>());
  const skipLabel = t("Skip", "不发动", "ไม่ใช้งาน");
  const [focus, select] = useState(order[0]);
  const stat = decision.kind === "ORDER_CONTINUOUS" ? decision.continuation.valueType : null;
  const unit = stat === "power" ? t("Power", "战力", "พลัง") : stat === "level" ? "Lv" : "R";
  const title = battleLabel(stat ? "常驻效果顺序" : "同时触发效果顺序", t);
  const { ref, minimize, restore } = useDecisionOverlay(t("Resume", "恢复", "กลับไป") + " · " + title);
  const prints = new Map(visibleCards(view).map(c => [c.instanceId, cards.get(c.definitionId)]));
  const target = decision.kind === "ORDER_CONTINUOUS" ? prints.get(decision.continuation.targetCardId) : null;
  const rows = order.map(id => {
    const item = decision.continuation.currentEffects.find(row => row.id === id);
    const card = item && prints.get(item.sourceCardId);
    const copy = card && cardText(card);
    const name = copy?.name ?? t("Card effect", "卡牌效果", "เอฟเฟกต์การ์ด");
    const text = item && "value" in item ? unit + " " + item.value : undefined;
    const rule = item && "effectId" in item ? effectExcerpt(copy?.effect ?? "", item.effectId, t) : undefined;
    const optional = item && "optional" in item && item.optional;
    return { id, card, optional, name: text ? name + " · " + text : name, rule };
  });
  const hasOptional = rows.some(row => row.optional);
  const active = rows.find(row => row.id === focus) ?? rows[0];
  const first = decision.continuation.currentEffects.find(c => c.id === decision.choices[0]);
  useEffectEntrance(ref, pitch, effectOrigin(view, first?.sourceCardId), motion, !!restore);
  if (restore) return restore;
  const disabled = busy || !view.availableActions.includes("ANSWER_DECISION");
  return createPortal(<div className="hra-cast-stage" onClick={e => { if (e.target === e.currentTarget) minimize(); }}>
    <div className="hra-cast hra-order" ref={ref} role="dialog" tabIndex={-1} aria-label={title} aria-modal="true">
      {active?.card && <div className="hra-cast-face">
        <LocalizedCardFace key={active.id} card={active.card} intent="detail" loading="eager" />
      </div>}
      <div className="hra-cast-copy">
        <div className="hra-cast-heading">
          <b>{title}</b>
          <button type="button" onClick={minimize} aria-label={t("Minimize", "最小化", "ย่อ")}>−</button>
        </div>
        {stat && <p>{target && cardText(target).name} · {t("Last effect sets ", "最后一项决定", "เอฟเฟกต์สุดท้ายกำหนด ")}{unit}</p>}
        <ol className="scrollbar-thin" data-optional={hasOptional || undefined}>
          {rows.map(({id, card, name, rule, optional}, i) => <li key={id} data-skipped={skipped.has(id) || undefined} data-active={id === focus || undefined}>
            <button type="button" aria-pressed={id === focus} onClick={() => select(id)}>
              <i>{i+1}</i>
              {card && <LocalizedCardFace card={card} intent="board" className="w-7 rounded-sm" />}
              <b>{name}</b>
            </button>
            {hasOptional && (optional ? <button type="button" data-skip disabled={disabled}
              aria-label={skipLabel + " · " + name} aria-pressed={skipped.has(id)}
              title={skipped.has(id) ? t("Undo skip", "恢复发动选择", "ยกเลิกการข้าม") : skipLabel}
              onClick={() => setSkipped(current => {
                const next = new Set(current);
                if (!next.delete(id)) next.add(id);
                return next;
              })}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
                <circle cx="12" cy="12" r="9" /><path d="M5.6 5.6l12.8 12.8" />
              </svg>
            </button> : <span aria-hidden="true" />)}
            {([-1,1] as const).map(step => <button type="button" key={step} disabled={busy || !rows[i+step]}
              aria-label={step === -1 ? t("Up","上移","ขึ้น") : t("Down","下移","ลง")}
              onClick={e => {
                select(id);
                setOrder(current => moveTrigger(current,i,step));
                const row = e.currentTarget.parentElement;
                requestAnimationFrame(() => row?.scrollIntoView({block:"nearest"}));
              }}>
              <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
                <path d={step === -1 ? "M4 13L10 7L16 13" : "M4 7L10 13L16 7"} />
              </svg>
            </button>)}
            {id === focus && (skipped.has(id) || rule) && <p>{skipped.has(id) ? skipLabel : rule}</p>}
          </li>)}
        </ol>
      </div>
      <div className="hra-cast-actions">
        <button type="button" onClick={minimize}>{t("View board", "查看战场", "ดูสนาม")}</button>
        <SpaceAction className="hra-order-confirm" confirmEffect disabled={disabled} onClick={() => submit({
          ...decisionAnswer(decision, order),
          ...(skipped.size ? { skippedTriggerIds: order.filter(id => skipped.has(id)) } : {}),
        })}>
          {skipped.size === order.length ? t("Skip all", "全部不发动", "ข้ามทั้งหมด") : t("Confirm order", "确认顺序", "ยืนยันลำดับ")}
        </SpaceAction>
      </div>
    </div>
  </div>, document.body);
}
