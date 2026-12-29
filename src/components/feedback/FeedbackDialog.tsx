import { useEffect, useRef, useState } from "react";
import { feedbackCategories, feedbackPages, type FeedbackCategory, type MyIssue } from "@hero-rush/protocol";
import { feedbackCategory, issueStatus } from "../../i18n/issueStatus";
import { useLocale } from "../../i18n/locale";
import { myIssues, openGuestFeedback, sendGeneralFeedback } from "../../transport/http/feedbackApi";

const guestKey = "hero-rush:feedback-guest";
const field = "mt-1 block min-h-10 w-full rounded border border-slate-300 bg-white px-2 py-1 text-slate-900";
const action = "min-h-10 rounded bg-amber-300 px-3 font-bold text-slate-900 disabled:opacity-50";

export default function FeedbackDialog({ token, guest, pathname, close }: {
  close: () => void; token?: string; guest: () => string | undefined; pathname: string;
}) {
  const { t } = useLocale();
  const dialog = useRef<HTMLDialogElement>(null);
  const storedGuest = useRef<string>();
  const attempt = useRef<{ key: string; id: string }>();
  const submitting = useRef(false);
  const [tab, setTab] = useState<"new" | "history">("new");
  const [category, setCategory] = useState<FeedbackCategory>(pathname === "/builder" || pathname.startsWith("/plaza") ? "decks" : pathname === "/search" ? "cards" : "other");
  const [description, setDescription] = useState("");
  const [receipt, setReceipt] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [items, setItems] = useState<MyIssue[]>([]);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(false);
  const [more, setMore] = useState(false);
  const [historyError, setHistoryError] = useState(false);
  const title = t("Feedback", "反馈", "ส่งความคิดเห็น");

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  function guestTokens() {
    let cached = storedGuest.current;
    try { cached ??= sessionStorage.getItem(guestKey) ?? undefined; } catch { /* In-memory session. */ }
    return [...new Set([cached, guest()].filter((value): value is string => !!value))];
  }

  async function load(start: number) {
    setLoading(true);
    setHistoryError(false);
    setOffset(start);
    try {
      const authors = token ? ["Bearer " + token] : guestTokens().map(credential => "Resume " + credential);
      const rows = await Promise.all(authors.map(auth => myIssues(auth, start).catch(error => {
        if (!token && error instanceof Error && error.message === "401") return [];
        throw error;
      })));
      setItems([...new Map(rows.flat().map(row => [row.id, row])).values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
      setMore(rows.some(page => page.length === 50));
    } catch { setHistoryError(true); setItems([]); setMore(false); }
    finally { setLoading(false); }
  }

  async function submit() {
    if (submitting.current || !description.trim() || receipt) return;
    submitting.current = true;
    setPending(true);
    setError("");
    const area = "/" + (pathname.split("/")[1] ?? "");
    const page = feedbackPages.find(value => value === area) ?? "/other";
    const draft = { category, page, description: description.trim() };
    try {
      const key = JSON.stringify(draft);
      if (attempt.current?.key !== key) attempt.current = { key, id: crypto.randomUUID() };
      const input = { ...draft, requestId: attempt.current.id };
      const cached = guestTokens()[0];
      const auth = token ? "Bearer " + token : cached ? "Resume " + cached : undefined;
      if (auth) {
        try { setReceipt((await sendGeneralFeedback(auth, input)).id); return; }
        catch (error) { if (token || !(error instanceof Error) || error.message !== "401") throw error; }
      }
      const { resumeToken } = await openGuestFeedback();
      storedGuest.current = resumeToken;
      try { sessionStorage.setItem(guestKey, resumeToken); } catch { /* In-memory session. */ }
      setReceipt((await sendGeneralFeedback("Resume " + resumeToken, input)).id);
    } catch (reason) {
      const status = reason instanceof Error ? reason.message : "";
      setError(status === "401" ? t("Sign in and try again.", "请登录后重试。", "เข้าสู่ระบบแล้วลองอีกครั้ง") : status === "429"
        ? t("Too many reports. Try again in a minute.", "提交过于频繁，请稍后重试。", "ส่งบ่อยเกินไป โปรดลองอีกครั้งในหนึ่งนาที")
        : t("Submission could not be confirmed. Your draft is still here.", "未能确认提交，已保留填写内容，可原样重试。", "ยืนยันการส่งไม่ได้ คงข้อมูลที่กรอกไว้แล้ว"));
    } finally { submitting.current = false; setPending(false); }
  }

  return <dialog ref={dialog} aria-label={title} onCancel={event => { event.preventDefault(); close(); }}
    className="m-auto max-h-[85dvh] w-[min(94vw,32rem)] overflow-y-auto rounded-lg border-t-4 border-yellow-400 bg-slate-950 p-5 text-sm text-white backdrop:bg-black/60">
    <header className="flex items-center justify-between gap-3"><h2 className="text-lg font-bold">{title}</h2>
      <button type="button" className="min-h-9 px-2" onClick={close}>{t("Close", "关闭", "ปิด")}</button></header>
    <div className="mb-4 grid grid-cols-2 gap-2">
      <button type="button" aria-pressed={tab === "new"} className="min-h-10 rounded border border-slate-500 aria-pressed:border-amber-300 aria-pressed:text-amber-300" onClick={() => setTab("new")}>{t("New report", "提交反馈", "แจ้งปัญหา")}</button>
      <button type="button" aria-pressed={tab === "history"} className="min-h-10 rounded border border-slate-500 aria-pressed:border-amber-300 aria-pressed:text-amber-300" onClick={() => { setTab("history"); if (!loading) void load(0); }}>{t("My reports", "我的反馈", "รายงานของฉัน")}</button>
    </div>
    {tab === "new" ? receipt ? <div className="grid gap-3">
      <p role="status" className="select-text break-all">{t("Report sent. Ticket", "反馈已提交，工单号", "ส่งแล้ว เลขที่แจ้ง")} · {receipt}</p>
      <button type="button" className={action} onClick={() => { setReceipt(""); setDescription(""); attempt.current = undefined; }}>{t("New report", "新反馈", "แจ้งปัญหาใหม่")}</button>
    </div> : <form onSubmit={event => { event.preventDefault(); void submit(); }}>
      <fieldset disabled={pending} className="grid gap-3">
        <label>{t("Category", "问题类型", "หมวดหมู่")}
          <select className={field} value={category} onChange={event => setCategory(feedbackCategories.find(value => value === event.target.value) ?? "other")}>
            {feedbackCategories.map(value => <option key={value} value={value}>{feedbackCategory(value, t)}</option>)}
          </select></label>
        <label>{t("What happened?", "问题描述", "เกิดอะไรขึ้น?")}
          <textarea className={field} rows={4} required maxLength={1600} value={description} onChange={event => setDescription(event.target.value)} />
        </label>
        {error && <p role="alert" className="text-red-300">{error}</p>}
        <button type="submit" className={action} disabled={!description.trim()}>{pending ? t("Sending…", "正在提交…", "กำลังส่ง…") : t("Send report", "发送反馈", "ส่งรายงาน")}</button>
      </fieldset>
    </form> : <section aria-busy={loading}>
      {loading ? <p role="status">{t("Loading reports…", "正在读取反馈…", "กำลังโหลดรายงาน…")}</p>
        : historyError ? <button className={action} onClick={() => void load(offset)}>{t("Retry", "重试", "ลองใหม่")}</button>
          : !items.length && <p>{t("No reports", "暂无反馈", "ไม่มีรายงาน")}</p>}
      {!loading && items.map(item => <article key={item.id} className="break-words border-t border-white/20 py-3">
        <strong className="text-amber-300">{issueStatus(item.status, t)}</strong>
        {item.merged && item.status !== "merged" && <span> · {issueStatus("merged", t)}</span>}
        <span> · {"category" in item ? feedbackCategory(item.category, t)
          : `${item.cardNo} ${t("Turn", "回合", "เทิร์น")} ${item.turn} · ${item.step}.${item.event}`}</span>
        <p className="text-xs text-slate-300">{t("Ticket", "工单号", "หมายเลข")} {item.id}</p>
        {item.result && <p className="mt-2 whitespace-pre-wrap">{item.result}</p>}
      </article>)}
      <div className="flex justify-between">
        {offset > 0 && <button type="button" disabled={loading} onClick={() => void load(offset - 50)}>{t("Previous", "上一页", "ก่อนหน้า")}</button>}
        {more && <button type="button" disabled={loading} onClick={() => void load(offset + 50)}>{t("Next", "下一页", "ถัดไป")}</button>}
      </div>
    </section>}
  </dialog>;
}
