import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { feedbackCategories, issueStates, type IssueAction, type IssueFilter, type IssueProgress, type ManagedIssue, type MatchIssue } from "@hero-rush/protocol";
import { feedbackCategory, issueStatus } from "../../i18n/issueStatus";
import { battleLabel } from "../../i18n/battle";
import { useLocale } from "../../i18n/locale";
import { changeTicket, recentIssues } from "../../transport/http/adminApi";

const input = "min-h-9 min-w-0 rounded border bg-white px-2 text-slate-900";
const button = "min-h-9 rounded bg-slate-800 px-3 text-white disabled:opacity-50";
type ReviewableIssue = MatchIssue & { progress: IssueProgress };

export default function IssueDesk({ initialMatch, busy, review }: {
  initialMatch: string; busy: boolean; review: (ticket: ReviewableIssue) => void;
}) {
  const { t } = useLocale();
  const [filter, setFilter] = useState<IssueFilter>({ matchId: initialMatch });
  const [tickets, setTickets] = useState<ManagedIssue[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const offset = filter.offset ?? 0;
  useEffect(() => {
    let live = true;
    setPending(true);
    setTickets([]);
    setError("");
    recentIssues(filter).then(items => { if (live) setTickets(items); })
      .catch(() => { if (live) setError(t("Check the ticket filters or sign in again.","请检查工单筛选条件或重新登录。","ตรวจสอบตัวกรองหรือเข้าสู่ระบบอีกครั้ง")); })
      .finally(() => { if (live) setPending(false); });
    return () => { live = false; };
  }, [filter, t]);

  return <section className="mt-4 border-t pt-3" aria-label={t("Tickets","反馈工单","รายการแจ้งปัญหา")}>
    <h3 className="font-bold">{t("Tickets","反馈工单","รายการแจ้งปัญหา")}</h3>
    <form className="my-2 grid gap-2 md:grid-cols-3" onSubmit={event => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      const get = (name: string) => String(fields.get(name) || "").trim();
      setFilter({ id: get("id"), matchId: get("matchId"), cardNo: get("cardNo"), status: issueStates.find(s => s === get("status")),
        category: feedbackCategories.find(value => value === get("category")) });
    }}>
      <input name="id" className={input} placeholder={t("Ticket ID","工单号","เลขที่แจ้ง")} />
      <input name="matchId" className={input} defaultValue={initialMatch} placeholder={t("Match ID","关联对局号","รหัสเกม")} />
      <input name="cardNo" className={input} placeholder={t("Card number","卡号","หมายเลขการ์ด")} />
      <select name="category" className={input} aria-label={t("Category", "问题类型", "หมวดหมู่")}>
        <option value="">{t("All categories", "全部类型", "ทุกหมวดหมู่")}</option>
        {feedbackCategories.map(value => <option value={value} key={value}>{feedbackCategory(value, t)}</option>)}
      </select>
      <select name="status" className={input} aria-label={t("Status","工单状态","สถานะ")}>
        <option value="">{t("All statuses","所有状态","ทุกสถานะ")}</option>
        {issueStates.map(s => <option value={s} key={s}>{issueStatus(s,t)}</option>)}
      </select>
      <button className={button} disabled={pending}>{t("Find tickets","查询工单","ค้นหารายงาน")}</button>
    </form>
    {error && <p role="alert">{error}</p>}
    {!pending && !error && !tickets.length && <p>{t("No tickets","未找到工单","ไม่พบรายการ")}</p>}
    {tickets.map(item => <Ticket key={item.id + item.progress.version} item={item} busy={busy}
      review={review} update={next => setTickets(rows => rows.map(row => row.id === next.id ? next : row))} />)}
    {!!offset && <button className={button} onClick={() => setFilter({ ...filter, offset: offset - 50 })}>{t("Previous","上一页","ก่อนหน้า")}</button>}
    {tickets.length === 50 && <button className={button} onClick={() => setFilter({ ...filter, offset: offset + 50 })}>{t("Next","下一页","ถัดไป")}</button>}
  </section>;
}

function Ticket({ item, busy, review, update }: { item: ManagedIssue; busy: boolean;
  review: (item: ReviewableIssue) => void; update: (item: ManagedIssue) => void }) {
  const { t } = useLocale();
  const navigate = useNavigate();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const p = item.progress;
  const match = "matchId" in item ? item : undefined;
  const labels = {
    assign: t("Assign","指派","มอบหมาย"), fix: t("Link fix","关联修复","เชื่อมการแก้ไข"),
    merge: t("Merge","合并至主单","รวมกับรายการหลัก"), reopen: t("Reopen","重开","เปิดใหม่"),
    pass: t("Pass and close","复测通过并结案","ผ่านและปิด"), fail: t("Retest failed","复测未通过","ทดสอบไม่ผ่าน"),
  };
  const allowed: IssueAction[] = p.status === "merged" || p.status === "closed" ? ["reopen"]
    : p.status === "retest" ? ["pass","fail","assign","merge"] : p.status === "assigned" ? ["fix","assign","merge"] : ["assign","merge"];
  const [action, setAction] = useState(allowed[0]);
  const prompt = action === "assign" ? t("Owner","负责人","ผู้รับผิดชอบ") : action === "merge" ? t("Primary ticket ID","主工单号","เลขที่หลัก")
    : action === "fix" ? t("Commit SHA","修复提交 SHA","รหัสคอมมิต") : action === "pass"
      ? t("Result visible to reporters","向所有关联提交者公开的处理结果","ผลที่ผู้แจ้งทุกคนเห็น") : t("Reason","原因","เหตุผล");
  return <article className="my-3 break-words border-s-2 border-yellow-400 ps-2">
    <b>{issueStatus(p.status,t)}</b> · {"matchId" in item ? <button className="min-h-9 break-all text-left font-semibold underline"
      disabled={busy} onClick={() => review(item)}>{item.id} · {item.cardNo} · {t("Turn","回合","เทิร์น")} {item.turn} · {item.step}.{item.event} {item.step ? battleLabel(item.type,t) : t("Opening","开局","เริ่มเกม")}</button>
      : <b>{feedbackCategory(item.category, t)} · {item.id}</b>}
    <p className="break-all text-xs">{[new Date(item.createdAt).toLocaleString(), match?.matchId, match?.engineVersion, "page" in item ? item.page : null].filter(Boolean).join(" · ")}</p>
    {"description" in item ? <p className="whitespace-pre-wrap">{item.description}</p> : <>
      <p>{t("Expected","预期","คาดไว้")} · {item.expected}</p><p>{t("Actual","实际","เกิดขึ้น")} · {item.actual}</p></>}
    <p className="break-all text-xs">{[p.assignee,p.commit,p.mergedInto,p.result,p.updatedBy,p.updatedAt && new Date(p.updatedAt).toLocaleString()].filter(Boolean).join(" · ")}</p>
    <div className="mt-1 flex flex-wrap gap-3 text-xs font-semibold">
      {match && <button className="min-h-9 text-blue-700" disabled={busy} onClick={() => navigate("/battle/sandbox",
        { state: { source: "issue-review", issueId: item.id, returnMatch:match.matchId } })}>{t("Retry in sandbox","沙盒复现","ลองในห้องทดสอบ")}</button>}
      <details><summary className="cursor-pointer py-2">{t("Manage","处理工单","จัดการ")}</summary>
        <form className="flex flex-wrap gap-2" onSubmit={async event => {
          event.preventDefault();
          const value = String(new FormData(event.currentTarget).get("value") ?? "").trim();
          setSaving(true); setError("");
          try { update(await changeTicket(item.id, { version: p.version, action, value })); }
          catch (e) { setError(e instanceof Error ? e.message : t("Retry","请重试","ลองใหม่")); }
          finally { setSaving(false); }
        }}>
          <select disabled={saving} className={input} aria-label={t("Action","工单操作","ดำเนินการ")} value={action} onChange={e => setAction(e.target.value as IssueAction)}>
            {allowed.map(a => <option key={a} value={a}>{labels[a]}</option>)}
          </select>
          <input key={action} disabled={saving} name="value" required maxLength={action === "assign" ? 64 : 500}
            className={input + " w-full sm:w-64"} placeholder={prompt} aria-label={prompt} />
          <button className={button} disabled={saving}>{t("Save","保存处理","บันทึก")}</button>
        </form>
        {error && <p role="alert">{error}</p>}
      </details>
    </div>
  </article>;
}
