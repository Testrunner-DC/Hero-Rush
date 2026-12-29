import Ladybug from "../Ladybug";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { feedbackContext, type FeedbackContext, type FeedbackPoint } from "@hero-rush/protocol";
import type { ReplayDocumentV2 } from "../../transport/http/replayApi";
import { battleLabel } from "../../i18n/battle";
import { useLocale } from "../../i18n/locale";
import { feedbackOptions, sendFeedback } from "../../transport/http/feedbackApi";
import { useBattleOverlay } from "./BattleOverlayV2";

const field = "mt-1 block min-h-10 w-full rounded border border-slate-300 bg-white px-2 py-1 text-sm text-slate-900";
const action = "min-h-10 rounded bg-red-700 px-4 text-sm font-bold text-white disabled:opacity-50";

export function useMatchFeedback(matchId: string, auth?: () => string,
  target?: Pick<FeedbackPoint, "step" | "event">, onOpen?: () => void, replay?: ReplayDocumentV2) {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const [context, setContext] = useState<FeedbackContext>();
  const [point, setPoint] = useState<FeedbackPoint>();
  const [cardNo, setCard] = useState("");
  const [expected, setExpected] = useState("");
  const [actual, setActual] = useState("");
  const [receipt, setReceipt] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const attempt = useRef<{ key: string; id: string }>();
  const panel = useBattleOverlay<HTMLDivElement>("feedback", open, () => setOpen(false));
  const title = t("Report issue", "反馈", "แจ้งปัญหา");
  if (!auth) return { open: false, panel: null, button: null };

  async function load(fresh = false) {
    setPending(true);
    setError("");
    try {
      const data = replay ? feedbackContext(replay.fact, replay.events) : await feedbackOptions(matchId, auth!());
      // Returning to an unsent report must not silently attach it to a newer action.
      const previous = !fresh && (expected || actual || cardNo || attempt.current) ? point : undefined;
      const selected = previous ?? target;
      setContext(data);
      setPoint(selected ? data.points.find(p => p.step === selected.step && p.event === selected.event)
        : data.points[data.points.length - 1]);
    } catch {
      setError(t("Could not load this match.", "无法读取本局，请检查连接及对局权限。", "โหลดการแข่งขันไม่ได้ โปรดตรวจสอบสิทธิ์"));
    } finally { setPending(false); }
  }

  async function submit() {
    if (!point || pending || receipt) return;
    const draft = { step: point.step, event: point.event, cardNo: cardNo.trim().toUpperCase(),
      expected: expected.trim(), actual: actual.trim() };
    const key = JSON.stringify(draft);
    setPending(true);
    setError("");
    try {
      if (attempt.current?.key !== key) attempt.current = { key, id: crypto.randomUUID() };
      const result = await sendFeedback(matchId, auth!(), { ...draft, requestId: attempt.current.id });
      setReceipt(result.id);
    } catch (reason) {
      setError(reason instanceof Error && reason.message === "400"
        ? t("Check the card number and step.", "请检查卡号和操作步骤。", "ตรวจสอบหมายเลขการ์ดและขั้นตอน")
        : t("Could not submit. Retry with the same details.", "未确认提交结果，可原样重试。", "ส่งไม่ได้ ลองอีกครั้งด้วยรายละเอียดเดิม"));
    } finally { setPending(false); }
  }
  const button = <button type="button" title={title} aria-label={title} className="ms-auto grid size-9 shrink-0 place-items-center" onClick={() => {
    onOpen?.();
    setOpen(true);
    if (!pending && !receipt) void load();
  }}><Ladybug /></button>;
  if (!open) return { open, button, panel: null };
  const points = context?.points ?? [];
  const controls = <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title}
    className="fixed bottom-3 right-3 z-[200] max-h-[92dvh] w-[min(24rem,94vw)] overflow-y-auto rounded-lg border-t-4 border-yellow-400 bg-white p-4 text-sm text-slate-900 shadow-2xl"
    onKeyDown={e => { if (e.key !== "Escape" && e.key !== "Tab") e.stopPropagation(); }}>
    <header className="flex items-center justify-between"><b>{title}</b>
      <button type="button" className="size-9 text-xl" aria-label={t("Close","关闭","ปิด")} onClick={() => setOpen(false)}>×</button>
    </header>
    <p className="break-all text-xs text-slate-500">{matchId}</p>
    {context && <p className="break-all text-xs text-slate-500">{context.rulesetVersion} · {context.engineVersion} · {context.cardDataVersion}</p>}
    {error && <p role="alert" className="my-2 text-red-700">{error}</p>}
    {pending && <p role="status">…</p>}
    {receipt ? <div className="mt-3">
      <p role="status" className="select-text break-all font-bold">{t("Ticket", "工单号", "เลขที่แจ้ง")} · {receipt}</p>
      <button className={action + " mt-3"} onClick={() => {
        setReceipt(""); setActual(""); setExpected(""); setCard(""); attempt.current = undefined; void load(true);
      }}>{t("New report", "新反馈", "แจ้งปัญหาใหม่")}</button>
    </div> : context ? <form onSubmit={e => { e.preventDefault(); void submit(); }}>
      <fieldset disabled={pending} className="mt-3 grid min-w-0 gap-2">
        <label>{t("Turn","回合","เทิร์น")}<select className={field} value={point?.turn ?? ""}
          onChange={e => setPoint(points.find(p => p.turn === Number(e.target.value)))}>
          {!point && <option value="" disabled>—</option>}
          {[...new Set(points.map(p => p.turn))].map(n => <option key={n}>{n}</option>)}
        </select></label>
        <label>{t("Action","操作","การกระทำ")}<select className={field} value={point ? points.indexOf(point) : -1}
          onChange={e => setPoint(points[Number(e.target.value)])}>
          {points.map((p, i) => p.turn === point?.turn && <option key={i} value={i}>{p.step}.{p.event} · {p.step
            ? battleLabel(p.type, t) : t("Opening","开局","เริ่มเกม")}</option>)}
        </select></label>
        <label>{t("Card number (optional)","卡号（选填）","หมายเลขการ์ด (ไม่บังคับ)")}
          <input className={field} maxLength={40} value={cardNo} onChange={e => setCard(e.target.value)} /></label>
        <label>{t("Expected","预期结果","ผลที่คาดไว้")}<textarea className={field} required maxLength={800} value={expected} onChange={e => setExpected(e.target.value)} /></label>
        <label>{t("Actual","实际结果","ผลที่เกิดขึ้น")}<textarea className={field} required maxLength={800} value={actual} onChange={e => setActual(e.target.value)} /></label>
        <button type="submit" className={action} disabled={!point || !expected.trim() || !actual.trim()}>{t("Send report","提交反馈","ส่งรายงาน")}</button>
      </fieldset>
    </form> : !pending && <button className={action} onClick={() => load()}>{t("Retry","重试","ลองใหม่")}</button>}
  </div>;
  return { open, button, panel: createPortal(controls, document.body) };
}
