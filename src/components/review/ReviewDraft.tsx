import { useState } from "react";
import type { AdminOverview } from "../../transport/http/adminApi";
import type { Indexed } from "./effectIndex";
import { current } from "../../../contracts/effect-reviews.v1.json";

const field = "block w-full rounded border bg-white p-2";
export default function ReviewDraft({ overview, row }: { overview: AdminOverview; row: Indexed }) {
  const before = row.card.effect || "";
  const [after, edit] = useState(before);
  const [rule, setRule] = useState("");
  const [reason, setReason] = useState("");
  const draft = { cardNo: row.card.card_no, print: row.card.id, author: overview.username,
    base: current, version: overview.service.rulesetVersion, before, after,
    refs: row.entry!.ruleRefs, rule: rule.trim(), reason: reason.trim() };
  const [feedback, show] = useState("");
  const valid = !!draft.reason && (!!draft.rule || (after.trim() && after.trim() !== before.trim()));
  const content = JSON.stringify(draft);
  return <details className="rounded border p-3">
    <summary className="cursor-pointer font-bold">修改预演与审核 · {current.slice(0, 10)}</summary>
    <div className="my-2 grid gap-2 md:grid-cols-2">
      <div>现行卡文<p className="whitespace-pre-wrap">{before || "无"}</p>依据：{draft.refs.join("、")}</div>
      <div>
        <label>拟改卡文<textarea className={field} rows={4} value={after} onChange={e => edit(e.target.value)}/></label>
        <label>拟改规则或结算差异<textarea className={field} value={rule} onChange={e => setRule(e.target.value)}/></label>
      </div>
    </div>
    <label>变更依据（必填）<input className={field} value={reason} onChange={e => setReason(e.target.value)}/></label>
    <p className="my-2">草稿不改变对局。提交本地开发者实现后，运行审核脚本生成报告。仅项目审核流程可以登记通过版本。</p>
    {valid && <a className="font-bold text-red-700 underline" download={draft.cardNo + ".json"}
      href={"data:application/json;charset=utf-8," + encodeURIComponent(content)}>导出审核草稿</a>}
    <label className="mt-2 block">查看本地回归报告（只读）
      <input className="block max-w-full" type="file" accept=".json" onChange={async e => {
        const file = e.target.files?.[0];
        show("");
        if (!file) return;
        try {
          const report = JSON.parse(await file.text());
          if (JSON.stringify(report.draft) !== content || typeof report.target !== "string") throw Error();
          show(content + "\n" + (report.passed === true ? "通过" : "未通过") + " · " + report.summary + " · " + report.target.slice(0, 10));
        } catch { show(content + "\n报告无效或与本次草稿不符"); }
      }}/>
    </label>
    {feedback.startsWith(content + "\n") && <output>{feedback.slice(content.length+1)}</output>}
  </details>;
}
