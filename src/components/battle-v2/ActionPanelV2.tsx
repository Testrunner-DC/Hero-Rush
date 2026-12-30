import { counterGroups } from "../../features/battle/presentation/interactionHints";
import CallPayment from "./CallPayment";
import ZoneChoice from "./ZoneChoice";
import { EffectSteps } from "./EffectSteps";
import SpaceAction from "./SpaceAction";
import DecisionDock from "./DecisionDock";
import { useLocale } from "../../i18n/locale";
import { useCardText } from "../../i18n/cardText";
import { battleLabel, battlePrompt } from "../../i18n/battle";
import { companionChoices } from "../../features/battle/presentation/selectionFeedbackV2";
import { useState } from "react";
import { useDecisionOverlay } from "./BattleOverlayV2";
import { createPortal } from "react-dom";
import type { BattleViewV2, Card, VisibleCardV2 } from "@hero-rush/game-core";
import type { GameCommandV2Message } from "@hero-rush/protocol";
import { effectDestinations, effectOptionLabels, effectPresentation, effectSelectionAnswer, hiddenBaseChoices, locateEffectChoiceCards, moveTrigger, type EffectChoiceZoneV2 } from "../../features/battle/presentation/decisionPresentationV2";
import { decisionAnswer } from "../../features/battle/presentation/decisionBindingV2";
import LocalizedCardFace from "../LocalizedCardFace";
import {back} from "../../utils/outfit";
import { HiddenBaseChoiceButton } from "./BaseZoneV2";

interface ActionPanelV2Props {
  busy?: boolean;
  events?: readonly unknown[];
  pitch?: React.RefObject<HTMLElement>;
  onShowDetail?: () => void;
  onCardFocus?: (card: VisibleCardV2) => void;
  narrow?: boolean;
  plannedZone?: string;
  inlineHost?: HTMLElement | null;
  view: BattleViewV2;
  cardByDefinitionId: ReadonlyMap<string, Card>;
  selectedCardIds: ReadonlySet<string>;
  onToggleCard: (cardId: string) => void;
  onClear: () => void;
  onSubmit: (command: GameCommandV2Message) => void;
}

const primaryButton = "min-h-9 rounded-lg bg-[#d73723] px-3 py-2 text-[13px] font-semibold leading-5 text-white transition-colors hover:bg-[#b72b1a] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500";
const secondaryButton = "min-h-9 rounded-lg bg-slate-100 px-2.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-200 disabled:opacity-40";
const quietButton = "min-h-9 rounded-lg px-2 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100";
const countLabel = "shrink-0 text-[13px] font-bold tabular-nums text-red-700";
const inlinePanel = "border-t border-slate-100 bg-white px-3 py-2.5 text-[13px] leading-5 text-slate-900";
const modalActions = "sticky bottom-0 mt-3 flex flex-wrap items-center justify-end gap-1.5 border-t border-slate-100 bg-white py-2 sm:gap-2 sm:py-3";

function DecisionModalV2({ label, children }: {
  label: string;
  children: React.ReactNode;
}) {
  const { t } = useLocale();
  const title = battleLabel(label, t);
  const { ref, restore, minimize } = useDecisionOverlay(t("Resume", "恢复", "กลับไป") + " · " + title);
  if (restore) return restore;
  return createPortal(
    <div className={`fixed inset-0 z-[104] flex max-lg:z-[125] items-center justify-center bg-slate-950/35 py-3 pr-3 max-lg:!pl-3`}
      style={{ paddingLeft: "calc(var(--hero-rush-v2-detail-inset, 232px) + 16px)" }}
      ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title}
      data-ui-contract="hero-rush-v2-decision-modal">
      <section className={`pointer-events-auto w-full max-h-[calc(100dvh-24px)] max-w-xl overflow-y-auto overscroll-contain rounded-xl bg-white px-3 text-[13px] leading-5 text-slate-900 shadow-[0_12px_44px_rgba(15,23,42,.2)] scrollbar-thin sm:px-4`}>
        <header className="sticky top-0 z-10 mb-2 flex items-center justify-between gap-2 bg-white pt-2">
          <h2 className="text-base font-bold tracking-tight">{title}</h2>
          <button type="button" onClick={minimize} className={quietButton}>
            {t("Minimize", "最小化", "ย่อ")}
          </button>
        </header>
        {children}
      </section>
    </div>,
    document.body,
  );
}

function CancelEffectButton({ view, onSubmit }: Pick<ActionPanelV2Props, "view" | "onSubmit">) {
  const { t } = useLocale();
  const decision = view.pendingDecision;
  if (decision?.kind !== "EFFECT_TARGETS" || !view.availableActions.includes("CANCEL_EFFECT_TARGETS")) return null;
  return (
    <button type="button" onClick={() => onSubmit({ type: "CANCEL_EFFECT_TARGETS", decisionId: decision.id })} className={quietButton}>
      {t("Cancel effect", "取消发动", "ยกเลิกเอฟเฟกต์")}
    </button>
  );
}

function DeckReorderPanelV2({ decision, view, cardByDefinitionId, onSubmit }: {
  decision: Extract<NonNullable<BattleViewV2["pendingDecision"]>, { kind: "EFFECT_TARGETS" }>;
  view: BattleViewV2;
  cardByDefinitionId: ReadonlyMap<string, Card>;
  onSubmit: ActionPanelV2Props["onSubmit"];
}) {
  const { t } = useLocale();
  const cardText = useCardText();
  const available = new Map(view.decisionCards.map((card) => [card.instanceId, card]));
  const initialOrder = decision.choices.filter((id) => available.has(id));
  const [order, setOrder] = useState<string[]>(initialOrder);
  const [split, setSplit] = useState(initialOrder.length);
  const move = (index: number, delta: -1 | 1) => setOrder(current => moveTrigger(current, index, delta));
  return (
    <DecisionModalV2 label="卡组顶排序">
      <strong className="text-[13px] font-semibold">{t("Order the cards on top and bottom of your deck", "决定展示卡放回卡组顶与卡组底的顺序", "เรียงการ์ดที่จะนำกลับไปบนและใต้เด็ค")}</strong>
      <p className="mt-1 text-[13px] leading-5 text-slate-600">{t("Arrange cards left to right, then choose how many go on top. The rest go on the bottom in the same order.", "从左到右排好顺序，再选择放回卡组顶的张数。其余卡牌按顺序放回卡组底。", "เรียงการ์ดจากซ้ายไปขวา แล้วเลือกจำนวนใบที่จะวางบนเด็ค ใบที่เหลือวางใต้เด็คตามลำดับเดิม")}</p>
      <div className="mx-auto mt-3 grid max-w-[420px] grid-cols-3 gap-2 sm:gap-3">
        {order.map((cardId, index) => {
          const card = available.get(cardId)!;
          const definition = cardByDefinitionId.get(card.definitionId);
          const name = definition ? cardText(definition).name : t("Unknown card", "未知卡牌", "ไม่ทราบการ์ด");
          return (
            <div key={cardId} className={`min-w-0 ${index < split ? "text-red-700" : "text-slate-600"}`}>
              <div className="mb-1 text-center text-xs font-semibold">{index < split ? `${t("Top", "卡组顶", "บน")} ${index + 1}` : `${t("Bottom", "卡组底", "ล่าง")} ${index - split + 1}`}</div>
              <span className="relative block aspect-[746/1041] w-full overflow-hidden rounded-[5%] bg-slate-100">
                {definition ? <LocalizedCardFace card={definition} intent="board" className="h-full w-full object-contain" /> : null}
              </span>
              <p className="mt-1 truncate text-center text-xs font-semibold text-slate-900" title={name}>{name}</p>
              <div className="mt-1 flex justify-center gap-1"><button type="button" disabled={index === 0} aria-label={t("Move earlier", "前移", "เลื่อนไปก่อนหน้า")} onClick={() => move(index, -1)} className="w-full min-h-9 rounded-md bg-slate-100 text-base text-slate-800 hover:bg-slate-200 disabled:opacity-30">←</button><button type="button" disabled={index === order.length - 1} aria-label={t("Move later", "后移", "เลื่อนไปถัดไป")} onClick={() => move(index, 1)} className="w-full min-h-9 rounded-md bg-slate-100 text-base text-slate-800 hover:bg-slate-200 disabled:opacity-30">→</button></div>
            </div>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-center gap-2"><span className="text-xs font-medium text-slate-600">{t("Cards on top", "放回卡组顶：", "จำนวนการ์ดบนเด็ค")}</span>{Array.from({ length: order.length + 1 }, (_, count) => <button key={count} type="button" onClick={() => setSplit(count)} aria-pressed={split === count} className={`size-9 rounded-lg text-[13px] font-semibold tabular-nums ${split === count ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}>{count}</button>)}</div>
      <div className={modalActions}>
        <CancelEffectButton view={view} onSubmit={onSubmit} />
        <button type="button" onClick={() => onSubmit(decisionAnswer(decision, [...order, `split:${split}`]))} className={primaryButton}>{t("Confirm order", "确认排序", "ยืนยันลำดับ")}</button>
      </div>
    </DecisionModalV2>
  );
}

export default function ActionPanelV2({
  events = [], narrow = false, pitch, onCardFocus, onShowDetail, plannedZone, busy = false,
  inlineHost,
  view,
  cardByDefinitionId,
  selectedCardIds,
  onToggleCard,
  onClear,
  onSubmit,
}: ActionPanelV2Props) {
  const { t } = useLocale();
  const cardText = useCardText();
  // Only inline controls move between rails. Portal-based decisions stay at
  // one React position so resizing cannot reset order, split or minimization.
  const inline = (node: React.ReactElement) => inlineHost === undefined ? node
    : inlineHost ? createPortal(node, inlineHost) : null;
  const player = view.players[view.viewer];
  const decision = view.pendingDecision;
  const selected = [...selectedCardIds];
  const selectedId = selected.length === 1 ? selected[0] : null;

  if (decision?.kind === "SUMMON_PAYMENT") {
    const calling = player.hand.find(card => card.instanceId === decision.continuation.cardId);
    return <CallPayment cards={cardByDefinitionId} remove={onToggleCard} pitch={pitch} view={view} decision={decision} selected={selectedCardIds}
      print={calling && cardByDefinitionId.get(calling.definitionId)} busy={busy} zone={plannedZone}
      narrow={narrow} host={inlineHost} submit={onSubmit} />;
  }

  if (decision?.kind === "SUMMON_DESTINATION") {
    return inline(
      <aside className={inlinePanel} data-ui-contract="hero-rush-v2-summon-destination-controls">
        <strong className="text-[13px] text-slate-900">{t("Choose a position", "高阶号召：选择位置", "เลือกตำแหน่ง")}</strong>
        <p className="mt-1 text-xs leading-5 text-slate-600">{t("Cost paid. Tap a highlighted base or open slot, including one just vacated.", "撤退支付已经完成。直接点击场上亮起的基地或空战区完成号召；素材腾出的战区也会亮起。", "จ่ายค่าร่ายแล้ว แตะฐานหรือช่องว่างที่ไฮไลต์ รวมถึงช่องที่เพิ่งว่าง")}</p>
      </aside>
    );
  }

  if (decision?.kind === "DISCARD_TO_LIMIT") {
    const ready = !busy && selected.length === decision.min;
    const discardTitle = t("Discard down to 9", "结束阶段：弃至 9 张", "ทิ้งจนเหลือ 9 ใบ");
    return (
      <DecisionDock host={inlineHost} title={narrow ? discardTitle : battleLabel("结束阶段弃牌", t)}>
        <div className={narrow ? "hra-touch-discard" : undefined}>
          <div className="flex items-start justify-between gap-3">
            {!narrow && <div>
              <strong className="text-[13px] font-semibold">{discardTitle}</strong>
              <p className="mt-1 text-[13px] leading-5 text-slate-600">{battlePrompt(decision, t)}</p>
            </div>}
            <span className={countLabel}>{selected.length} / {decision.min}</span>
          </div>
          <div className={narrow ? "flex items-center gap-1" : modalActions}>
            <button type="button" onClick={selected.length > 1 ? () => onToggleCard(selected[selected.length-1]) : onClear} className={secondaryButton}>{selected.length > 1 ? t("Undo last", "撤回上一步", "ย้อนกลับ") : t("Clear", "清空", "ล้าง")}</button>
            <SpaceAction
              disabled={!ready}
              onClick={() => onSubmit(decisionAnswer(decision, selected))}
              className={primaryButton}
            >{t("Discard", "确认舍弃", "ทิ้งการ์ด")}</SpaceAction>
          </div>
        </div>
      </DecisionDock>
    );
  }

  if (decision?.kind === "EFFECT_TARGETS") {
    const sourceCardId = decision.continuation.kind === "RESUME_EFFECT_TARGETS"
      ? decision.continuation.sourceCardId
      : decision.continuation.effect.sourceCardId;
    const presentation = effectPresentation(view, cardByDefinitionId, sourceCardId, cardText, t,
      decision.continuation.kind === "RESUME_EFFECT_TARGETS" ? decision.continuation.effectId : decision.continuation.effect.effectId);
    const description = <p className="mt-1 max-h-32 overflow-y-auto whitespace-pre-wrap text-xs leading-5 text-slate-600 scrollbar-thin">{presentation.text}</p>;
    const effectInfo = narrow || inlineHost ? (
      <details key={sourceCardId}>
        <summary className="cursor-pointer py-1 text-xs font-bold text-slate-800">{presentation.name}</summary>
        {description}
      </details>
    ) : <><p className="mt-1 text-xs font-bold text-slate-800">{presentation.name}</p>{description}</>;
    if (decision.choiceKind === "deck_reorder") return <DeckReorderPanelV2 decision={decision} view={view} cardByDefinitionId={cardByDefinitionId} onSubmit={onSubmit} />;
    if (decision.choiceKind === "field_location") {
      return inline(
        <div className={inlinePanel} data-ui-contract="hero-rush-v2-direct-location-choice">
          <div className="flex flex-wrap items-center justify-between gap-1">
            <strong className="text-[13px] font-semibold">{t("Tap a highlighted base or battle zone", "直接点击高亮的基地或战区", "แตะฐานหรือเขตต่อสู้ที่ไฮไลต์")}</strong>
            <CancelEffectButton view={view} onSubmit={onSubmit} />
          </div>
          {effectInfo}
          <p className="mt-1 text-xs font-medium leading-5 text-slate-800">{battlePrompt(decision, t)}</p>
        </div>
      );
    }
    const effectChoiceCards = locateEffectChoiceCards(view, decision.choices);
    const options = effectOptionLabels(decision, effectChoiceCards, t);
    const hidden = hiddenBaseChoices(decision.choices);
    const hasPanelChoices = options.length > 0 || hidden.length > 0;
    const onlyOptions = options.length > 0 && options.length === decision.choices.length;
    const optionButtons = <>
      {hidden.length > 0 && (
        <fieldset className="mt-2 min-w-0">
          <legend className="text-xs font-semibold text-slate-700">{t("Opponent’s face-down Base cards", "对方基地盖卡", "การ์ดคว่ำในฐานฝ่ายตรงข้าม")}</legend>
          <div className="flex flex-wrap gap-2 py-2">
            {hidden.map(({ id, position }) => (
              <HiddenBaseChoiceButton cover={back(view.players[1-decision.actor].appearance?.main,"main")} key={id} compact position={position} selected={selectedCardIds.has(id)} onSelect={() => onToggleCard(id)} />
            ))}
          </div>
        </fieldset>
      )}
      {options.length > 0 && (
        <div className="mt-2 grid gap-1.5" role="group" aria-label={t("Effect options", "效果选项", "ตัวเลือกเอฟเฟกต์")}>
          {options.map(({ id, label }) => (
            <button data-effect-option key={id} type="button" aria-pressed={selectedCardIds.has(id)} onClick={() => onToggleCard(id)}
              className="flex min-h-10 items-center justify-between gap-2 rounded-md bg-slate-100 px-3 py-2 text-left text-[13px] font-semibold text-slate-800 hover:bg-slate-200 aria-pressed:bg-red-50 aria-pressed:text-red-800 aria-pressed:ring-2 aria-pressed:ring-inset aria-pressed:ring-red-600">
              {label}
              {selectedCardIds.has(id) && <span aria-hidden="true">✓</span>}
            </button>
          ))}
        </div>
      )}
    </>;
    const pickerZones = new Set<EffectChoiceZoneV2>(["撤退区", "虚空区"]);
    if (!narrow) pickerZones.add("时间线");
    pickerZones.add("卡组顶");
    const zonePickerCards = effectChoiceCards.filter((item) => pickerZones.has(item.zone));
    const zonePickerCardIds = new Set(zonePickerCards.map((item) => item.card.instanceId));
    const useZoneCardPicker = zonePickerCards.length > 0;
    const needsBoardSelection = decision.choices.some((choice) => !zonePickerCardIds.has(choice)
      && !options.some(option => option.id === choice) && !hidden.some(option => option.id === choice));
    const answer = effectSelectionAnswer(view, selectedCardIds);
    const ready = answer !== null && !busy;
    const confirmTargets = () => { if (ready) onSubmit(answer); };
    const requiredCount = decision.min === decision.max ? decision.min : `${decision.min}–${decision.max}`;
    const destinations = effectDestinations(view, selectedCardIds);
    const chooseDestination = !ready && destinations.length > 0;
    const partners = companionChoices(view, selectedCardIds);
    const step = !ready && (chooseDestination
      ? t("Choose a destination.", "下一步，选择落点。", "เลือกตำแหน่งวาง")
      : partners?.size === 0 ? t("No match. Choose another card.", "没有可搭配的卡牌，请改选。", "จับคู่ไม่ได้ เลือกการ์ดใบอื่น")
      : partners ? t("Choose a matching card.", "下一步，选择可搭配的卡牌。", "เลือกการ์ดที่จับคู่กันได้")
      : selected.length === 0 && decision.choices.some(id => id.startsWith("zone:")) && effectChoiceCards.length > 0
        ? t("Choose a card first.", "请先选择卡牌。", "เลือกการ์ดก่อน") : null);
    const steps = <EffectSteps view={view} events={events} source={sourceCardId} selected={selectedCardIds} destination={chooseDestination} cards={cardByDefinitionId} />;
    const stepHint = step && <p role="status" className="mt-1 text-xs font-bold leading-5 text-slate-900">{step}</p>;
    if (useZoneCardPicker) {
      const zones = [...new Set(zonePickerCards.map((item) => item.zone))];
      const zoneLabel = zones.length === 1 ? zones[0] : "指定区域";
      return (
        <ZoneChoice title={battleLabel(zoneLabel,t)} count={selected.length + " / " + requiredCount}
          showDetail={onShowDetail && (() => {
            const source = zonePickerCards.find(item => selectedCardIds.has(item.card.instanceId)) ?? zonePickerCards[0];
            onCardFocus?.(source.card);
            onShowDetail();
          })}
          inline={inline} mixed={needsBoardSelection} guide={stepHint}
          boardStep={!narrow && selected.length > 0 && destinations.length > 0}
          actions={<div className={modalActions}>
              {narrow && destinations.length > 0 && (
                <div className="flex w-full flex-wrap gap-1" role="group" aria-label={t("Destination", "合法落点", "จุดวาง")}>
                  {destinations.map(zone => (
                    <button key={zone} type="button" data-placement={zone}
                      aria-pressed={selectedCardIds.has(`zone:${zone}`)}
                      onClick={() => onToggleCard(`zone:${zone}`)}
                      className="min-h-10 grow rounded-md bg-slate-100 px-2 text-xs font-semibold aria-pressed:bg-emerald-700 aria-pressed:text-white">
                      {battleLabel(zone, t)}
                    </button>
                  ))}
                </div>
              )}
              <CancelEffectButton view={view} onSubmit={onSubmit} />
              <button type="button" onClick={selected.length > 1 ? () => onToggleCard(selected[selected.length-1]) : onClear} className={secondaryButton}>{selected.length > 1 ? t("Undo last", "撤回上一步", "ย้อนกลับ") : t("Clear", "清空", "ล้าง")}</button>
              <SpaceAction shortcut={selected.length > 0} disabled={!ready} onClick={confirmTargets} className={primaryButton}>{t("Confirm targets", "确认目标", "ยืนยันเป้าหมาย")}</SpaceAction>
          </div>}>
          <div data-ui-contract="hero-rush-v2-zone-effect-picker" data-choice-zone={zones.join(",")}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <details open>
                  <summary>{presentation.name}</summary>
                  <p className="mt-1 whitespace-pre-wrap text-[13px] leading-5 text-slate-600">{presentation.text}</p>
                </details>
                <p className="mt-1 text-[13px] font-medium leading-5 text-slate-900">{battlePrompt(decision, t)}</p>
                {steps}{stepHint}
                {needsBoardSelection && !(narrow && decision.choices.some(id => id.startsWith("zone:"))) ? <p className="mt-1 text-xs leading-5 text-slate-600">{t("Choose cards from this zone here. For other targets, tap highlighted cards or positions on the board.", "在此选牌，或点击「查看战场」选择场上的高亮目标。", "เลือกการ์ดในโซนนี้จากหน้าต่างนี้ สำหรับเป้าหมายอื่นให้แตะการ์ดหรือตำแหน่งที่ไฮไลต์บนสนาม")}</p> : null}
              </div>

            </div>
            {optionButtons}
            <div className="hra-zone-grid">
              {zonePickerCards.map(({ card, zone, covered }, index) => {
                const definition = cardByDefinitionId.get(card.definitionId);
                const name = definition ? cardText(definition).name : `${t("Unknown card", "未知卡牌", "ไม่ทราบการ์ด")} ${index + 1}`;
                const chosen = selectedCardIds.has(card.instanceId);
                return (
                  <button
                    key={card.instanceId}
                    type="button"
                    aria-pressed={chosen}
                    onFocus={() => onCardFocus?.(card)}
                    onMouseEnter={() => onCardFocus?.(card)}
                    onClick={() => { onCardFocus?.(card); onToggleCard(card.instanceId); }}
                    className={`group flex min-w-0 flex-col items-center gap-1 text-left ${chosen ? "text-red-700" : "text-slate-900"}`}
                    data-effect-choice-zone={zone}
                    data-companion={partners?.has(card.instanceId) || undefined}
                  >
                    <span className={`relative block aspect-[746/1041] w-full overflow-hidden rounded-[5%] bg-slate-100 transition group-hover:brightness-105 ${covered ? "brightness-[.7]" : ""}`}>
                      {definition && <LocalizedCardFace card={definition} intent="board" className="h-full w-full object-contain" />}
                      {chosen && <span aria-hidden className="absolute inset-0 grid place-items-center bg-slate-950/35">
                        <span className="grid size-7 place-items-center rounded-full bg-red-700 text-sm font-bold text-white">✓</span>
                      </span>}
                    </span>
                    <span className="w-full truncate text-left text-xs font-semibold" title={name}>{name}</span>
                    {(zones.length > 1 || covered) && <span className="w-full text-left text-xs text-slate-500">{battleLabel(zone, t)}{covered ? t(" · Face down", " · 盖卡", " · คว่ำ") : ""}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        </ZoneChoice>
      );
    }
    const directZones = [...new Set(effectChoiceCards.map((item) => item.zone))];
    const directZoneLabel = directZones.length === 1 ? directZones[0] : "场面";
    return inline(
      <div className={`${inlinePanel} ${hasPanelChoices ? "min-h-0 max-w-full overflow-y-auto overscroll-contain scrollbar-thin" : ""} ${hasPanelChoices && narrow ? "max-h-[48dvh]" : ""}`} data-ui-contract="hero-rush-v2-effect-target-controls" data-choice-zone={directZones.join(",")} data-options={hasPanelChoices || undefined}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <strong className="text-[13px] font-semibold">{onlyOptions
              ? t("Choose an option", "选择效果选项", "เลือกเอฟเฟกต์")
              : hidden.length > 0
              ? t("Choose targets", "选择效果目标", "เลือกเป้าหมาย")
              : chooseDestination
              ? <span role="status">{t("Choose a highlighted destination", "选择高亮落点", "เลือกตำแหน่งที่ไฮไลต์")}</span>
              : <>{t("Tap a target", "直接点选目标", "แตะเป้าหมาย")} · {battleLabel(directZoneLabel, t)}</>}</strong>
            {effectInfo}
            {!onlyOptions && <p className="mt-1 text-xs font-medium leading-5 text-slate-800">{battlePrompt(decision, t)}</p>}
            {steps}{!chooseDestination && stepHint}
          </div>
          <span className={countLabel}>{selected.length} / {requiredCount}</span>
        </div>
        {optionButtons}
        <div className={`mt-2 flex flex-wrap justify-end gap-1.5 ${hasPanelChoices ? "sticky bottom-0 bg-white py-1" : ""}`}>
          <CancelEffectButton view={view} onSubmit={onSubmit} />
          <button type="button" onClick={selected.length > 1 ? () => onToggleCard(selected[selected.length-1]) : onClear} className={secondaryButton}>{selected.length > 1 ? t("Undo last", "撤回上一步", "ย้อนกลับ") : t("Clear", "清空", "ล้าง")}</button>
          <SpaceAction shortcut={selected.length > 0} disabled={!ready} onClick={confirmTargets} className={primaryButton}>{onlyOptions ? t("Confirm", "确认选择", "ยืนยัน") : t("Confirm targets", "确认目标", "ยืนยันเป้าหมาย")}</SpaceAction>
        </div>
      </div>
    );
  }


  const isAction = view.flow.kind === "ACTION" && view.activePlayer === view.viewer;
  const isResponse = (view.flow.kind === "BATTLE_RESPONSE" || view.flow.kind === "TURN_RESPONSE")
    && view.flow.priority === view.viewer && view.availableActions.includes("PASS_PRIORITY");
  const isAttackOpportunity = view.flow.kind === "BATTLE_ATTACK" && view.activePlayer === view.viewer;
  if ((!isAction && !isResponse && !isAttackOpportunity) || decision) return null;

  const attackOpportunityId = isAttackOpportunity && view.flow.kind === "BATTLE_ATTACK" ? view.flow.attackerId : null;
  const counters = isResponse && counterGroups(view);
  const actionSurface = (
    <aside className={narrow ? "min-w-0 py-1" : inlinePanel} data-ui-contract={isResponse ? "hero-rush-v2-inline-response-controls" : "hero-rush-v2-action-controls"}>
      <div className={narrow ? "flex flex-wrap items-center justify-center gap-1" : "grid gap-2"}>
        <span className={narrow ? "sr-only" : "text-[13px] font-semibold leading-5"}>
          {isResponse ? t("Counter window", "应对时机", "ช่วงโต้กลับ") : isAttackOpportunity ? t("Attack", "攻击机会", "โจมตี") : selectedId ? t("1 card selected", "已选 1 张卡", "เลือก 1 ใบ") : t("Choose a card in hand or a character you control", "选择手牌或己方场上角色", "เลือกการ์ดในมือหรือตัวละครฝ่ายคุณ")}
        </span>
        {isResponse && !selectedId && <p role="status" className="text-xs leading-5 text-slate-600">
          {view.legalActions.length === 0
            ? t("No counter available.", "当前无可用应对。", "ไม่มีการ์ดที่ใช้โต้กลับได้")
            : narrow ? t("Choose a counter", "选择应对", "เลือกการ์ดโต้กลับ")
            : t("Tap a highlighted card to counter, or pass.", "点击高亮卡牌进行应对，也可以跳过。", "แตะการ์ดที่ไฮไลต์เพื่อโต้กลับ หรือกดผ่าน")}
        </p>}

        {counters && !selectedId && view.legalActions.length > 0 && <div className="hra-response-count">
          {Object.entries(counters).filter(([,n])=>n).map(([zone,n])=><b key={zone}>
            {battleLabel(({hand:"手牌",field:"场上",void:"虚空区",retreat:"撤退区",timeline:"时间线"} as Record<string,string>)[zone], t)} {n}
          </b>)}
        </div>}
        {selectedId && <button type="button" onClick={onClear} className={secondaryButton}>{t("Deselect", "取消选择", "ยกเลิกการเลือก")}</button>}
        {isResponse && !selectedId && <SpaceAction className={primaryButton} disabled={busy} onClick={() => onSubmit({ type: "PASS_PRIORITY" })}>
          {t("Pass", "跳过应对", "ผ่าน")}
        </SpaceAction>}
        {attackOpportunityId && <button type="button" onClick={() => onSubmit({ type: "PASS_ATTACK_OPPORTUNITY", attackerId: attackOpportunityId })} className={primaryButton}>{t("Skip attack", "放弃攻击机会", "ข้ามการโจมตี")}</button>}
        {isAction && !selectedId && (
          <button
            type="button"
            onClick={() => {
              onClear();
              onSubmit({ type: "END_ACTION_PHASE" });
            }}
            className={primaryButton}
          >{t("End action phase", "结束行动阶段", "จบช่วงแอ็กชัน")}</button>
        )}
      </div>
    </aside>
  );
  return inline(actionSurface);
}
