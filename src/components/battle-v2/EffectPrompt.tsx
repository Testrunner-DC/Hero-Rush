import { effectOrigin, useEffectEntrance } from "./useEffectEntrance";
import { effectExcerpt } from "../../features/battle/presentation/effectExcerpt";
import { useLayoutEffect, useMemo, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { BattleViewV2, Card } from "@hero-rush/game-core";
import type { GameCommandV2Message } from "@hero-rush/protocol";
import { abilityCaption } from "../../features/battle/presentation/abilityCaption";
import { decisionAnswer } from "../../features/battle/presentation/decisionBindingV2";
import { zoneEffectActions } from "../../features/battle/presentation/decisionPresentationV2";
import { useLocale } from "../../i18n/locale";
import { useBattleMotion } from "../../hooks/useBattleFeedback";
import { useCardText } from "../../i18n/cardText";
import LocalizedCardFace from "../LocalizedCardFace";
import { useBattleOverlay } from "./BattleOverlayV2";
import "./effectPrompt.css";

type Activate = Extract<GameCommandV2Message, { type: "ACTIVATE_EFFECT" | "ACTIVATE_KEYWORD" }>;
type Request = { key: string; id: string; branch?: string };
type Submit = (command: GameCommandV2Message) => void;

// Keep only an intent. Re-read the seat's legal actions and visible print on
// every projection, including when a response changes without a phase change.
export function useEffectPrompt(view: BattleViewV2, key: string, busy: boolean) {
  const [request, set] = useState<Request>();
  useLayoutEffect(() => { set(undefined); }, [key]);
  const { viewer, flow, pendingDecision: d } = view;
  const response = flow.kind === "BATTLE_RESPONSE" || flow.kind === "TURN_RESPONSE";
  const allowed = !busy && !d && view.status === "playing" &&
    (response ? flow.priority === viewer : flow.kind === "ACTION" && flow.actor === viewer);
  const commands = useMemo(() => {
    const map = new Map<string, Activate[]>();
    if (!allowed) return map;
    for (const a of view.legalActions) {
      if (a.type !== "ACTIVATE_EFFECT" && a.type !== "ACTIVATE_KEYWORD") continue;
      const id = a.sourceCardId;
      const list = map.get(id) ?? [];
      if (a.type === "ACTIVATE_KEYWORD") list.push({ type:a.type, sourceCardId:id, keyword:a.keyword });
      else for (const effectId of a.effectIds) list.push({ type:a.type, sourceCardId:id, effectId });
      if (list.length) map.set(id, list);
    }
    return map;
  }, [allowed, view.legalActions]);
  const open = (id: string, branch?: string) => {
    if (commands.has(id)) set({ key, id, branch });
  };
  const zoneActions = zoneEffectActions(view, busy, command => {
    if (command.type === "ACTIVATE_EFFECT") open(command.sourceCardId, command.effectId);
  });
  const optional = d?.kind === "OPTIONAL_EFFECT" && d.actor === viewer && view.availableActions.includes("ANSWER_DECISION") ? d : null;
  const current = request?.key === key && commands.has(request.id) ? request : undefined;
  const id = optional?.continuation.effect.sourceCardId ?? current?.id;
  const choices = id ? commands.get(id) ?? [] : [];
  const prompt = optional || current ? {
    id, origin: effectOrigin(view, id), optional, response, choices, branch: current?.branch, busy, close: () => set(undefined),
  } : undefined;
  return { prompt, zoneActions, open, commands };
}

type Prompt = NonNullable<ReturnType<typeof useEffectPrompt>["prompt"]>;
export default function EffectPrompt({ prompt, card, submit, pitch }: {
  pitch: RefObject<HTMLElement>;
  prompt: Prompt; card?: Card; submit: Submit;
}) {
  const { t } = useLocale();
  const cardText = useCardText();
  const { motion } = useBattleMotion();
  const { optional, choices, close, branch, response, busy } = prompt;
  const [folded, fold] = useState(false);
  const dismiss = () => optional ? fold(true) : close();
  const ref = useBattleOverlay<HTMLDivElement>("decision", !folded, dismiss);
  useEffectEntrance(ref, pitch, prompt.origin, motion, folded);
  const [chosen, choose] = useState(branch);
  const entry = choices.length === 1 ? choices[0] : choices.find(c =>
    c.type === "ACTIVATE_KEYWORD" ? chosen === "intercept" : chosen === c.effectId);
  const title = optional ? t("Trigger · Activate?", "触发效果 · 是否发动？", "ทริกเกอร์ · ใช้หรือไม่") : response
    ? t("Counter", "应对", "โต้กลับ") : t("Activate", "起动", "ใช้งาน");
  const copy = card && cardText(card);
  const label = (item: Activate) => item.type === "ACTIVATE_KEYWORD" ? t("Block", "拦截", "สกัด")
    : abilityCaption(item.effectId, t) ?? t("Ability", "能力", "ความสามารถ");
  const effectId = optional?.continuation.effect.effectId ?? (entry?.type === "ACTIVATE_KEYWORD" ? entry.keyword : entry?.effectId);
  const excerpt = effectId && effectExcerpt(copy?.effect ?? "", effectId, t);
  const activate = () => {
    if (busy) return;
    if (optional) submit(decisionAnswer(optional, ["resolve"]));
    else if (entry) { close(); submit(entry); }
  };
  if (folded) return createPortal(<button className="hra-restore-cast" type="button" autoFocus
    data-ui-contract="hero-rush-v2-restore-decision" onClick={() => fold(false)}>
    {t("Resume", "恢复", "กลับไป")} · {copy?.name ?? title}
  </button>, document.body);
  return createPortal(<div className="hra-cast-stage" onClick={e => { if (e.target === e.currentTarget) dismiss(); }}>
    <div className="hra-cast" ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={copy?.name ?? title}>
      {card && <div className="hra-cast-face"><LocalizedCardFace card={card} intent="detail" loading="eager" /></div>}
      <div className="hra-cast-copy">
        <div className="hra-cast-heading">
          <b>{title}</b>
          <button type="button" onClick={dismiss} aria-label={optional ? t("Minimize", "最小化", "ย่อ") : t("Close", "关闭", "ปิด")}>
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d={optional ? "M2 9H14" : "M3 3L13 13M13 3L3 13"} stroke="currentColor" strokeWidth="2"/></svg>
          </button>
        </div>
        <div className="hra-cast-rule scrollbar-thin" tabIndex={0}>
          <strong>{copy?.name ?? t("Card effect", "卡牌效果", "เอฟเฟกต์การ์ด")}</strong>
          {excerpt && <p>{excerpt}</p>}
        </div>
        {optional?.continuation.effect.noLegalTarget && <small className="hra-no-target">
          {t("No legal target", "无法合法目标", "ไม่มีเป้าหมายที่เลือกได้")}
        </small>}
        {choices.length > 1 && <div className="hra-cast-options">
          {choices.map((c, i) => <button key={i} type="button" aria-pressed={entry === c}
            onClick={() => choose(c.type === "ACTIVATE_KEYWORD" ? "intercept" : c.effectId)}>{i+1} · {label(c)}</button>)}
        </div>}
      </div>
      <div className="hra-cast-actions">
        <button type="button" disabled={busy} data-decline-effect onClick={() => optional
          ? submit(decisionAnswer(optional, ["skip"])) : close()}>
          {optional ? t("Skip", "不发动", "ข้าม") : t("Cancel", "取消", "ยกเลิก")}
        </button>
        <button type="button" data-confirm-effect disabled={busy || (!optional && !entry)} onClick={activate}>
          {entry?.type === "ACTIVATE_KEYWORD" ? label(entry) : t("Activate effect", "发动效果", "ใช้เอฟเฟกต์")}
        </button>
      </div>
    </div>
  </div>, document.body);
}
