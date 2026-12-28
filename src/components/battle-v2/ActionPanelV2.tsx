import { useLocale } from "../../i18n/locale";
import { useCardText } from "../../i18n/cardText";
import { battleLabel, battlePrompt } from "../../i18n/battle";
import { companionChoices, paymentHint } from "../../features/battle/presentation/selectionFeedbackV2";
import { useState } from "react";
import { useDecisionOverlay } from "./BattleOverlayV2";
import { createPortal } from "react-dom";
import type { BattleViewV2, Card } from "@hero-rush/game-core";
import type { GameCommandV2Message } from "@hero-rush/protocol";
import { effectDestinations, effectOptionLabels, effectPresentation, effectSelectionAnswer, hiddenBaseChoices, locateEffectChoiceCards, moveTrigger, type EffectChoiceZoneV2 } from "../../features/battle/presentation/decisionPresentationV2";
import { decisionAnswer } from "../../features/battle/presentation/decisionBindingV2";
import LocalizedCardFace from "../LocalizedCardFace";
import { HiddenBaseChoiceButton } from "./BaseZoneV2";

interface ActionPanelV2Props {
  narrow?: boolean;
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
const countLabel = "shrink-0 text-[13px] font-bold tabular-nums text-[#be2c1b]";
const inlinePanel = "border-t border-slate-100 bg-white px-3 py-2.5 text-[13px] leading-5 text-slate-900";
const modalActions = "sticky bottom-0 mt-3 flex flex-wrap items-center justify-end gap-1.5 border-t border-slate-100 bg-white py-2 sm:gap-2 sm:py-3";

function DecisionModalV2({ label, boardInteractive = false, children }: {
  label: string;
  boardInteractive?: boolean;
  children: React.ReactNode;
}) {
  const { t } = useLocale();
  const title = battleLabel(label, t);
  const { ref, restore, minimize } = useDecisionOverlay(t("Resume", "恢复", "กลับไป") + " · " + title, boardInteractive);
  if (restore) return restore;
  const placementClass = boardInteractive
    ? "pointer-events-none items-start justify-end p-2 lg:items-center lg:p-4"
    : "items-center justify-center bg-slate-950/35 py-3 pr-3 max-lg:!pl-3";
  const sizeClass = boardInteractive
    ? "max-h-[clamp(46dvh,248px,70dvh)] max-w-sm lg:max-h-[84dvh]"
    : "max-h-[calc(100dvh-24px)] max-w-xl";
  return createPortal(
    <div className={`fixed inset-0 z-[104] flex max-lg:z-[125] ${placementClass}`}
      style={boardInteractive ? undefined : { paddingLeft: "calc(var(--hero-rush-v2-detail-inset, 232px) + 16px)" }}
      ref={ref} tabIndex={-1} role="dialog" aria-modal={!boardInteractive} aria-label={title}
      data-ui-contract="hero-rush-v2-decision-modal" data-board-interactive={boardInteractive || undefined}>
      <section className={`pointer-events-auto w-full ${sizeClass} overflow-y-auto overscroll-contain rounded-xl bg-white px-3 text-[13px] leading-5 text-slate-900 shadow-[0_12px_44px_rgba(15,23,42,.2)] scrollbar-thin sm:px-4`}>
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
            <div key={cardId} className={`min-w-0 ${index < split ? "text-[#be2c1b]" : "text-slate-600"}`}>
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

function TriggerOrderPanel({
  decision,
  view,
  cardByDefinitionId,
  onSubmit,
}: {
  decision: Extract<NonNullable<BattleViewV2["pendingDecision"]>, { kind: "ORDER_TRIGGERS" | "ORDER_CONTINUOUS" }>;
  view: BattleViewV2;
  cardByDefinitionId: ReadonlyMap<string, Card>;
  onSubmit: ActionPanelV2Props["onSubmit"];
}) {
  const { t } = useLocale();
  const cardText = useCardText();
  const stat = decision.kind === "ORDER_CONTINUOUS" ? decision.continuation.valueType : null;
  const unit = stat === "power" ? t("Power", "战力", "พลัง") : stat === "level" ? "Lv" : "R";
  const target = decision.kind === "ORDER_CONTINUOUS"
    ? effectPresentation(view, cardByDefinitionId, decision.continuation.targetCardId, cardText, t) : null;
  const [order, setOrder] = useState(() => [...decision.choices]);
  const move = (index: number, delta: -1 | 1) => setOrder(current => moveTrigger(current, index, delta));
  return (
    <DecisionModalV2 label={target ? "常驻效果顺序" : "同时触发效果顺序"}>
      <p className="text-[13px] text-slate-600">{target ? <><b>{target.name}</b> · {t("The last effect sets " + unit + ". Move it to the bottom.", "把希望生效的效果移到最下方，最后一项决定" + (stat === "range" ? "射程" : unit) + "。", "ย้ายเอฟเฟกต์ที่ต้องการไปไว้ด้านล่างสุด เอฟเฟกต์สุดท้ายจะกำหนด" + (stat === "range" ? "ระยะโจมตี" : unit))}</> : t("Move effects up or down. They resolve from top to bottom.", "上下移动效果来调整顺序，确认后从上到下依次结算。", "เลื่อนเอฟเฟกต์ขึ้นหรือลง เมื่อยืนยันแล้วจะทำงานจากบนลงล่าง")}</p>
      <ol className="mt-1 divide-y divide-slate-100">
        {order.map((id, index) => {
          const queued = decision.continuation.currentEffects.find((effect) => effect.id === id);
          const presentation = effectPresentation(view, cardByDefinitionId, queued?.sourceCardId ?? "", cardText, t);
          return (
          <li key={id} className="flex items-start gap-2 py-2.5 text-[13px]">
            <span className="w-4 shrink-0 font-semibold tabular-nums text-slate-500">{index + 1}</span>
            <span className="min-w-0 flex-1"><b className="block text-slate-900">{presentation.name}{queued && "value" in queued ? " · " + unit + " " + queued.value : ""}</b><span className="mt-1 block whitespace-pre-wrap text-xs leading-5 text-slate-600">{presentation.text}</span></span>
            <button type="button" disabled={index === 0} onClick={() => move(index, -1)} className={secondaryButton}>{t("Up", "上移", "ขึ้น")}</button>
            <button type="button" disabled={index === order.length - 1} onClick={() => move(index, 1)} className={secondaryButton}>{t("Down", "下移", "ลง")}</button>
          </li>
        ); })}
      </ol>
      <div className={modalActions}>
        <button type="button" onClick={() => onSubmit(decisionAnswer(decision, order))} className={primaryButton}>{t("Confirm order", "确认顺序", "ยืนยันลำดับ")}</button>
      </div>
    </DecisionModalV2>
  );
}

export default function ActionPanelV2({
  narrow = false,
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
    const selectedLevel = view.decisionCards.reduce((sum, card) =>
      selectedCardIds.has(card.instanceId) ? sum + (card.paymentValue ?? 0) : sum, 0);
    const valid = selected.every(id => decision.choices.includes(id)
      && view.decisionCards.some(card => card.instanceId === id && card.paymentValue !== undefined));
    const remaining = decision.requiredLevel - selectedLevel;
    return (
      <DecisionModalV2 label="高等级号召支付" boardInteractive>
        <div className="flex items-start justify-between gap-3">
          <div>
            <strong className="text-[13px] font-semibold">{t("Select cards to retreat for this call", "高等级号召：选择撤退支付", "เลือกการ์ดที่ถอยทัพเพื่อจ่ายค่าร่าย")}</strong>
            <p className="mt-1 text-[13px] leading-5 text-slate-600">{battlePrompt(decision, t)}</p>
          </div>
          <div className={countLabel}>{selectedLevel} / {decision.requiredLevel}</div>
        </div>
        <p role="status" className={remaining < 0 || !valid ? countLabel : "text-xs font-semibold leading-5"}>
          {valid ? paymentHint(remaining, t) : t("Clear and reselect payment cards.", "请清空并重新选择支付卡牌。", "ล้างแล้วเลือกการ์ดที่ใช้จ่ายอีกครั้ง")}
        </p>
        <div className={modalActions}>
          <button type="button" onClick={() => onSubmit({ type: "CANCEL_SUMMON_PAYMENT", decisionId: decision.id })} className={quietButton}>{t("Cancel call", "取消号召", "ยกเลิกการเรียก")}</button>
          <button type="button" onClick={onClear} className={secondaryButton}>{t("Clear", "清空", "ล้าง")}</button>
          <button
            type="button"
            disabled={!valid || remaining !== 0 || selected.length < decision.min || selected.length > decision.max}
            onClick={() => onSubmit(decisionAnswer(decision, selected))}
            className={primaryButton}
          >
            {t("Confirm retreat", "确认撤退", "ยืนยันถอยทัพ")}
          </button>
        </div>
      </DecisionModalV2>
    );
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
    const ready = selected.length === decision.min;
    return (
      <DecisionModalV2 label="结束阶段弃牌" boardInteractive>
        <div className="flex items-start justify-between gap-3">
          <div>
            <strong className="text-[13px] font-semibold">{t("Discard down to 9", "结束阶段：弃至 9 张", "ทิ้งจนเหลือ 9 ใบ")}</strong>
            <p className="mt-1 text-[13px] leading-5 text-slate-600">{battlePrompt(decision, t)}</p>
          </div>
          <span className={countLabel}>{selected.length} / {decision.min}</span>
        </div>
        <div className={modalActions}>
          <button type="button" onClick={onClear} className={secondaryButton}>{t("Clear", "清空", "ล้าง")}</button>
          <button
            type="button"
            disabled={!ready}
            onClick={() => onSubmit(decisionAnswer(decision, selected))}
            className={primaryButton}
          >{t("Discard", "确认舍弃", "ทิ้งการ์ด")}</button>
        </div>
      </DecisionModalV2>
    );
  }

  if (decision?.kind === "EFFECT_TARGETS") {
    const sourceCardId = decision.continuation.kind === "RESUME_EFFECT_TARGETS"
      ? decision.continuation.sourceCardId
      : decision.continuation.effect.sourceCardId;
    const presentation = effectPresentation(view, cardByDefinitionId, sourceCardId, cardText, t);
    if (decision.choiceKind === "deck_reorder") return <DeckReorderPanelV2 decision={decision} view={view} cardByDefinitionId={cardByDefinitionId} onSubmit={onSubmit} />;
    if (decision.choiceKind === "field_location") {
      return inline(
        <div className={inlinePanel} data-ui-contract="hero-rush-v2-direct-location-choice">
          <div className="flex flex-wrap items-center justify-between gap-1">
            <strong className="text-[13px] font-semibold">{t("Tap a highlighted base or battle zone", "直接点击高亮的基地或战区", "แตะฐานหรือเขตต่อสู้ที่ไฮไลต์")}</strong>
            <CancelEffectButton view={view} onSubmit={onSubmit} />
          </div>
          <p className="mt-1 text-xs font-bold text-slate-800">{presentation.name}</p>
          <p className="mt-1 max-h-32 overflow-y-auto whitespace-pre-wrap text-xs leading-5 text-slate-600 scrollbar-thin">{presentation.text}</p>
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
              <HiddenBaseChoiceButton key={id} compact position={position} selected={selectedCardIds.has(id)} onSelect={() => onToggleCard(id)} />
            ))}
          </div>
        </fieldset>
      )}
      {options.length > 0 && (
        <div className="mt-2 grid gap-1.5" role="group" aria-label={t("Effect options", "效果选项", "ตัวเลือกเอฟเฟกต์")}>
          {options.map(({ id, label }) => (
            <button key={id} type="button" aria-pressed={selectedCardIds.has(id)} onClick={() => onToggleCard(id)}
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
    const zonePickerCards = effectChoiceCards.filter((item) => pickerZones.has(item.zone));
    const zonePickerCardIds = new Set(zonePickerCards.map((item) => item.card.instanceId));
    const useZoneCardPicker = zonePickerCards.length > 0;
    const needsBoardSelection = decision.choices.some((choice) => !zonePickerCardIds.has(choice)
      && !options.some(option => option.id === choice) && !hidden.some(option => option.id === choice));
    const answer = effectSelectionAnswer(view, selectedCardIds);
    const ready = answer !== null;
    const confirmTargets = () => { if (answer) onSubmit(answer); };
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
    const stepHint = step && <p role="status" className="mt-1 text-xs font-bold leading-5 text-slate-900">{step}</p>;
    if (useZoneCardPicker) {
      const zones = [...new Set(zonePickerCards.map((item) => item.zone))];
      const zoneLabel = zones.length === 1 ? zones[0] : "指定区域";
      return (
        <DecisionModalV2 label={zoneLabel} boardInteractive={needsBoardSelection}>
          <div data-ui-contract="hero-rush-v2-zone-effect-picker" data-choice-zone={zones.join(",")}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <strong className="text-[13px] font-semibold">{t("Choose targets", "选择效果目标", "เลือกเป้าหมาย")} · {battleLabel(zoneLabel, t)}</strong>
                <p className="mt-1 text-[13px] font-semibold">{presentation.name}</p>
                <p className="mt-1 whitespace-pre-wrap text-[13px] leading-5 text-slate-600">{presentation.text}</p>
                <p className="mt-1 text-[13px] font-medium leading-5 text-slate-900">{battlePrompt(decision, t)}</p>
                {stepHint}
                {needsBoardSelection && !(narrow && decision.choices.some(id => id.startsWith("zone:"))) ? <p className="mt-1 text-xs leading-5 text-slate-600">{t("Choose cards from this zone here. For other targets, tap highlighted cards or positions on the board.", "在此选择区域卡牌，其余目标直接点击场上高亮卡牌或位置。", "เลือกการ์ดในโซนนี้จากหน้าต่างนี้ สำหรับเป้าหมายอื่นให้แตะการ์ดหรือตำแหน่งที่ไฮไลต์บนสนาม")}</p> : null}
              </div>
              <span className={countLabel}>{selected.length} / {requiredCount}</span>
            </div>
            {optionButtons}
            <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-x-2 gap-y-3">
              {zonePickerCards.map(({ card, zone, covered }, index) => {
                const definition = cardByDefinitionId.get(card.definitionId);
                const name = definition ? cardText(definition).name : `${t("Unknown card", "未知卡牌", "ไม่ทราบการ์ด")} ${index + 1}`;
                const chosen = selectedCardIds.has(card.instanceId);
                return (
                  <button
                    key={card.instanceId}
                    type="button"
                    aria-pressed={chosen}
                    onClick={() => onToggleCard(card.instanceId)}
                    className={`group flex min-w-0 flex-col items-center gap-1 text-left ${chosen ? "text-[#be2c1b]" : "text-slate-900"}`}
                    data-effect-choice-zone={zone}
                    data-companion={partners?.has(card.instanceId) || undefined}
                  >
                    <span className={`relative block aspect-[746/1041] w-full overflow-hidden rounded-[5%] bg-slate-100 transition group-hover:brightness-105 ${covered ? "brightness-[.7]" : ""}`}>
                      {definition && <LocalizedCardFace card={definition} intent="board" className="h-full w-full object-contain" />}
                      {chosen && <span aria-hidden className="absolute inset-0 grid place-items-center bg-slate-950/35">
                        <span className="grid size-7 place-items-center rounded-full bg-[#d73723] text-sm font-bold text-white">✓</span>
                      </span>}
                    </span>
                    <span className="w-full truncate text-left text-xs font-semibold" title={name}>{name}</span>
                    <span className="w-full text-left text-xs text-slate-500">{battleLabel(zone, t)}{covered ? t(" · Face down", " · 盖卡", " · คว่ำ") : ""}</span>
                  </button>
                );
              })}
            </div>
            <div className={modalActions}>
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
              <button type="button" onClick={onClear} className={secondaryButton}>{t("Clear", "清空", "ล้าง")}</button>
              <button type="button" disabled={!ready} onClick={confirmTargets} className={primaryButton}>{t("Confirm targets", "确认目标", "ยืนยันเป้าหมาย")}</button>
            </div>
          </div>
        </DecisionModalV2>
      );
    }
    const directZones = [...new Set(effectChoiceCards.map((item) => item.zone))];
    const directZoneLabel = directZones.length === 1 ? directZones[0] : "场面";
    return inline(
      <div className={`${inlinePanel} ${hasPanelChoices ? "min-h-0 max-w-full overflow-y-auto overscroll-contain scrollbar-thin" : ""} ${hasPanelChoices && narrow ? "max-h-[48dvh]" : ""}`} data-ui-contract="hero-rush-v2-effect-target-controls" data-choice-zone={directZones.join(",")}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <strong className="text-[13px] font-semibold">{onlyOptions
              ? t("Choose an option", "选择效果选项", "เลือกเอฟเฟกต์")
              : hidden.length > 0
              ? t("Choose targets", "选择效果目标", "เลือกเป้าหมาย")
              : chooseDestination
              ? <span role="status">{t("Choose a highlighted destination", "选择高亮落点", "เลือกตำแหน่งที่ไฮไลต์")}</span>
              : <>{t("Tap a target", "直接点选目标", "แตะเป้าหมาย")} · {battleLabel(directZoneLabel, t)}</>}</strong>
            <p className="mt-1 text-xs font-bold text-slate-800">{presentation.name}</p>
            <p className="mt-1 max-h-32 overflow-y-auto whitespace-pre-wrap text-xs leading-5 text-slate-600 scrollbar-thin">{presentation.text}</p>
            {!onlyOptions && <p className="mt-1 text-xs font-medium leading-5 text-slate-800">{battlePrompt(decision, t)}</p>}
            {!chooseDestination && stepHint}
          </div>
          <span className={countLabel}>{selected.length} / {requiredCount}</span>
        </div>
        {optionButtons}
        <div className={`mt-2 flex flex-wrap justify-end gap-1.5 ${hasPanelChoices ? "sticky bottom-0 bg-white py-1" : ""}`}>
          <CancelEffectButton view={view} onSubmit={onSubmit} />
          <button type="button" onClick={onClear} className={secondaryButton}>{t("Clear", "清空", "ล้าง")}</button>
          <button type="button" disabled={!ready} onClick={confirmTargets} className={primaryButton}>{onlyOptions ? t("Confirm", "确认选择", "ยืนยัน") : t("Confirm targets", "确认目标", "ยืนยันเป้าหมาย")}</button>
        </div>
      </div>
    );
  }

  if (decision?.kind === "ORDER_TRIGGERS" || decision?.kind === "ORDER_CONTINUOUS") {
    return <TriggerOrderPanel decision={decision} view={view} cardByDefinitionId={cardByDefinitionId} onSubmit={onSubmit} />;
  }

  if (decision?.kind === "OPTIONAL_EFFECT") {
    const presentation = effectPresentation(view, cardByDefinitionId, decision.continuation.effect.sourceCardId, cardText, t);
    return (
      <DecisionModalV2 label="可选触发效果">
        <strong className="text-sm font-semibold">{presentation.name}</strong>
        <p className="mt-1 whitespace-pre-wrap text-[13px] leading-5 text-slate-600">{presentation.text}</p>
        <p className="mt-1 text-[13px] leading-5 text-slate-600">{battlePrompt(decision, t)}</p>
        <div className={modalActions}>
          <button type="button" onClick={() => onSubmit(decisionAnswer(decision, ["skip"]))} className={secondaryButton}>{t("Skip", "否，跳过", "ข้าม")}</button>
          <button type="button" onClick={() => onSubmit(decisionAnswer(decision, ["resolve"]))} className={primaryButton}>{t("Activate effect", "是，发动效果", "ใช้เอฟเฟกต์")}</button>
        </div>
      </DecisionModalV2>
    );
  }

  const isAction = view.flow.kind === "ACTION" && view.activePlayer === view.viewer;
  const isResponse = (view.flow.kind === "BATTLE_RESPONSE" || view.flow.kind === "TURN_RESPONSE")
    && view.flow.priority === view.viewer && view.availableActions.includes("PASS_PRIORITY");
  const isAttackOpportunity = view.flow.kind === "BATTLE_ATTACK" && view.activePlayer === view.viewer;
  if ((!isAction && !isResponse && !isAttackOpportunity) || decision) return null;

  const selectedVisibleCard = selectedId ? locateEffectChoiceCards(view, [selectedId])[0]?.card : undefined;
  const selectedDefinition = selectedVisibleCard && cardByDefinitionId.get(selectedVisibleCard.definitionId);
  const keywordAction = (selectedId ? view.legalActions.find((action) => action.type === "ACTIVATE_KEYWORD" && action.sourceCardId === selectedId) : undefined) as Extract<BattleViewV2["legalActions"][number], { type: "ACTIVATE_KEYWORD" }> | undefined;
  const attackOpportunityId = isAttackOpportunity && view.flow.kind === "BATTLE_ATTACK" ? view.flow.attackerId : null;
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
        {!narrow && isResponse && selectedVisibleCard && <p className="max-h-36 overflow-y-auto whitespace-pre-wrap text-xs leading-5 text-slate-600 scrollbar-thin">{(selectedDefinition && cardText(selectedDefinition).effect) || t("Effect text unavailable", "该卡效果文本尚未收录", "ยังไม่มีข้อความเอฟเฟกต์")}</p>}
        {selectedVisibleCard && keywordAction?.keyword === "intercept" && (
          <button
            type="button"
            onClick={() => onSubmit({ type: "ACTIVATE_KEYWORD", sourceCardId: selectedVisibleCard.instanceId, keyword: "intercept" })}
            className={primaryButton}
          >{t("BLOCK", "发动【拦截】", "สกัด")}</button>
        )}
        {selectedId && <button type="button" onClick={onClear} className={secondaryButton}>{t("Deselect", "取消选择", "ยกเลิกการเลือก")}</button>}
        {isResponse && <button type="button" onClick={() => onSubmit({ type: "PASS_PRIORITY" })} className={primaryButton}>{t("Pass", "否，跳过应对", "ผ่าน")}</button>}
        {attackOpportunityId && <button type="button" onClick={() => onSubmit({ type: "PASS_ATTACK_OPPORTUNITY", attackerId: attackOpportunityId })} className={primaryButton}>{t("Skip attack", "放弃攻击机会", "ข้ามการโจมตี")}</button>}
        {isAction && (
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
