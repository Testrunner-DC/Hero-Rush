import { useState } from "react";
import { sandboxCaseLimit, type GmEdit, type SandboxCommandPayloadV2Message } from "@hero-rush/protocol";
import type { PlayerIndex, PlayerViewV2 } from "@hero-rush/game-core";
import { useLocale } from "../../i18n/locale";
import { battleLabel } from "../../i18n/battle";
import { Count } from "./GmControls";

export type SubmitGm = (payload: SandboxCommandPayloadV2Message, label: string) => boolean;
export function CaseFiles({ submit, busy }: { submit: SubmitGm; busy: boolean }) {
  const { t } = useLocale();
  const [error, setError] = useState(false);
  async function load(file?: File) {
    if (!file) return;
    try {
      if (file.size > sandboxCaseLimit) throw Error();
      const raw = await file.text();
      const parsed = JSON.parse(raw);
      if (typeof parsed?.data !== "string" || new Blob([JSON.stringify({ file: raw })]).size > 54000) throw Error();
      setError(!submit({ kind: "IMPORT_CASE", file: raw }, "GM · JSON"));
    } catch { setError(true); }
  }
  return <fieldset disabled={busy} className="grid min-w-0 gap-2">
    <p>{t("Includes both hidden hands and deck orders. Share only with trusted testers.",
      "包含双方暗牌和牌序。仅与可信测试人员分享，导入后可撤销。", "มีมือและลำดับเด็คทั้งสองฝ่าย โปรดแชร์กับผู้ทดสอบที่ไว้ใจเท่านั้น")}</p>
    <button data-primary onClick={() => submit({ kind: "EXPORT_CASE" }, "GM · JSON")}>{t("Export JSON", "导出案例 JSON", "ส่งออก JSON")}</button>
    <label>{t("Import JSON", "导入案例 JSON", "นำเข้า JSON")}
      <input type="file" accept=".json,application/json" onChange={e => { void load(e.target.files?.[0]); e.target.value = ""; }} />
    </label>
    {error && <p role="alert">{t("Invalid file or too large", "案例文件格式不符或过大", "ไฟล์ไม่ถูกต้องหรือใหญ่เกินไป")}</p>}
  </fieldset>;
}

export function GmBatch({ actor, p, send, submit, name }: {
  actor: PlayerIndex; p: PlayerViewV2; send: (edit: GmEdit) => void; submit: SubmitGm; name: (id: string) => string;
}) {
  const { t } = useLocale();
  const [count, setCount] = useState(2);
  const [chosen, choose] = useState<string[]>([]);
  const [zone, setZone] = useState<Extract<GmEdit, { op: "clear" }>["zone"]>("hand");
  const hand = p.hand.map(c => c.instanceId);
  const cardIds = chosen.filter(id => hand.includes(id));
  return <>
    <Count label={t("Draw count", "抽牌数量", "จำนวนจั่ว")} min={1} max={20} value={count} set={setCount} />
    <div className="grid grid-cols-2 gap-2">
      <button onClick={() => submit({ kind: "ATOMIC", operations: [{ kind: "DRAW", actor, count }] }, "GM · " + t("Draw", "抽牌", "จั่ว") + count)}>
        {t("Draw", "批量抽牌", "จั่ว")}</button>
      <button onClick={() => send({ op: "shuffle", actor })}>{t("Shuffle", "洗切主卡组", "สับเด็ค")}</button>
    </div>
    <div className="max-h-44 overflow-auto">
      {p.hand.map(({ instanceId, definitionId }, i) => <label className="flex min-h-9 items-center gap-1" key={instanceId}>
        <input type="checkbox" checked={cardIds.includes(instanceId)} disabled={cardIds.length >= 40 && !cardIds.includes(instanceId)}
          onChange={e => choose(e.target.checked ? [...cardIds, instanceId] : cardIds.filter(id => id !== instanceId))} />
        {i + 1} · {name(definitionId)}
      </label>)}
    </div>
    <div className="grid grid-cols-2 gap-2">
      {(["DISCARD", "BANISH"] as const).map(kind => {
        const label = kind === "DISCARD" ? t("Discard", "舍弃", "ทิ้ง") : t("Banish", "裁剪", "เนรเทศ");
        return <button key={kind} disabled={!cardIds.length} onClick={() => {
          if (submit({ kind: "ATOMIC", operations: [{ kind, cardIds }] }, "GM · " + label)) choose([]);
        }}>{label} · {cardIds.length}</button>;
      })}
    </div>
    <button onClick={() => send({ op: "reset", actor })}>{t("Reset all uses", "重置双方所有效果次数", "รีเซ็ตเอฟเฟกต์ทั้งหมด")}</button>
    <div className="grid grid-cols-2 gap-2">
      <select value={zone} onChange={e => setZone(e.target.value as typeof zone)} aria-label={t("Zone", "区域", "พื้นที่")}>
        {["hand","deck","base","field","retreat","void","attached","timeline"].map(z => <option key={z} value={z}>{battleLabel(z, t)}</option>)}
      </select>
      <button onClick={() => send({ op: "clear", actor, zone })}>{t("Clear zone", "清空所选区域", "ล้างพื้นที่")}</button>
    </div>
  </>;
}
