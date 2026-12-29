import { useRef, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { BattleViewV2, Card } from "@hero-rush/game-core";
import type { GameCommandV2Message } from "@hero-rush/protocol";
import { useBattleMotion } from "../../hooks/useBattleFeedback";
import { useLocale } from "../../i18n/locale";
import { battleLabel } from "../../i18n/battle";
import { useCardText } from "../../i18n/cardText";
import { paymentHint } from "../../features/battle/presentation/selectionFeedbackV2";
import { decisionAnswer, canSendDecision } from "../../features/battle/presentation/decisionBindingV2";
import LocalizedCardFace from "../LocalizedCardFace";
import { useDecisionOverlay } from "./BattleOverlayV2";
import { effectOrigin, useEffectEntrance } from "./useEffectEntrance";
import SpaceAction from "./SpaceAction";
import "./effectPrompt.css";
import "./callPayment.css";

type Payment = Extract<NonNullable<BattleViewV2["pendingDecision"]>, {kind:"SUMMON_PAYMENT"}>;

export default function CallPayment({ view, decision, print, selected, zone, busy, submit, pitch, narrow, host, cards, remove }: {
  view: BattleViewV2; decision: Payment; print?: Card; selected: ReadonlySet<string>; zone?: string;
  busy: boolean; submit: (command: GameCommandV2Message) => void;
  pitch?: RefObject<HTMLElement>; narrow: boolean; host?: HTMLElement | null;
  cards: ReadonlyMap<string, Card>; remove: (id: string) => void;
}) {
  const { t } = useLocale();
  const cardText = useCardText();
  const { motion } = useBattleMotion();
  const title = t("High-level call","高阶号召","เรียกระดับสูง");
  const { ref, minimize, restore } = useDecisionOverlay(t("Resume","恢复","กลับไป") + " · " + title, true);
  const fallback = useRef<HTMLElement>(null);
  const tray = narrow ? host : document.body;
  const origin = pitch ? effectOrigin(view, decision.continuation.cardId) : undefined;
  useEffectEntrance(ref, pitch ?? fallback, origin, motion, !!restore || tray === null, false, tray);
  if (restore) return restore;

  const values = new Map(view.decisionCards.map(c => [c.instanceId, c.paymentValue]));
  const valid = [...selected].every(id => decision.choices.includes(id) && values.get(id) !== undefined);
  const paid = [...selected].reduce((sum,id) => sum + (values.get(id) ?? 0), 0);
  const remaining = decision.requiredLevel - paid;
  const confirm = decisionAnswer(decision, selected);
  const cancel = { type:"CANCEL_SUMMON_PAYMENT", decisionId:decision.id } as const;
  const ready = valid && remaining === 0 && canSendDecision(view, confirm, busy);
  const player = view.players[view.viewer];
  const occupied = zone && Object.entries(player.field).find(([key])=>key === zone)?.[1][0];
  const needsSpace = occupied ? !selected.has(occupied.instanceId) : zone === "base" &&
    player.baseCards.length + player.baseCoveredCount >= 6 && ![...player.baseCards,...player.baseCovered].some(c=>selected.has(c.instanceId));
  const panel = <div className="hra-cast hra-payment" ref={ref} role="region" aria-label={title}
    data-ui-contract="hero-rush-v2-decision-dock" data-payment-tray>
    {print && <div className="hra-cast-face"><LocalizedCardFace card={print} intent="detail" loading="eager" /></div>}
    <div className="hra-cast-copy">
      <div className="hra-cast-heading">
        <b>{title}{zone && " → " + battleLabel(zone,t)}</b>
        <button type="button" onClick={minimize} aria-label={t("Minimize","最小化","ย่อ")}>−</button>
      </div>
      <div className="hra-cast-rule">
        {print && <strong>{cardText(print).name}</strong>}
        {needsSpace && <small className="block text-amber-200">{t("Free this slot or choose again after paying.","此位置未腾空，支付后需另选落点。","ช่องยังไม่ว่าง เลือกใหม่หลังจ่าย")}</small>}
        <p role="status" data-excess={remaining < 0 || !valid || undefined}>{valid ? paymentHint(remaining,t)
          : t("Reselect payment cards.", "请重新选择撤退素材。", "เลือกการ์ดที่ใช้จ่ายอีกครั้ง")}</p>
      </div>
    </div>
    {selected.size > 0 && <div className="hra-materials scrollbar-thin">
      {[...selected].map(id=>{
        const row = view.decisionCards.find(c=>c.instanceId===id);
        const face = row && cards.get(row.definitionId);
        const covered = player.baseCovered.some(c=>c.instanceId===id);
        const name = covered ? t("Set card","盖卡","การ์ดคว่ำ") : face ? cardText(face).name : t("Card","卡牌","การ์ด");
        return <button key={id} type="button" disabled={busy} data-cost-remove title={name}
          aria-label={t("Remove ","撤回素材 ","นำออก ")+name+" Lv"+values.get(id)} onClick={()=>remove(id)}>
          {face && <LocalizedCardFace card={face} intent="board" className={covered?"brightness-[.7]":""}/>}
          <b>{covered ? t("Set","盖","คว่ำ") : ""} +{values.get(id)}</b>
        </button>;
      })}
    </div>}
    <div className="hra-cast-actions">
      <button type="button" disabled={!canSendDecision(view,cancel,busy)} onClick={() => submit(cancel)}>
        {t("Cancel","取消","ยกเลิก")}
      </button>
      <SpaceAction label={t("Confirm retreat","确认撤退","ยืนยันถอยทัพ")} disabled={!ready}
        className="hra-pay-confirm" onClick={() => submit(confirm)}>
        <span aria-live="polite">Lv {paid} / {decision.requiredLevel}</span>
      </SpaceAction>
    </div>
  </div>;
  if (narrow) return tray === undefined ? panel : tray && createPortal(panel, tray);
  return createPortal(<div className="hra-cast-stage hra-payment-stage">{panel}</div>, document.body);
}
