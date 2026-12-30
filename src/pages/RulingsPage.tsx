import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import type { Card } from "@hero-rush/game-core/card";
import { useLocale } from "../i18n/locale";
import { useCardText } from "../i18n/cardText";
import { findRulings, indexRulings, rulingLabel, statuses } from "../features/rulings";

export default function RulingsPage({ cardMap }: { cardMap: Map<string, Card> }) {
  const { t, locale } = useLocale();
  const [params, setParams] = useSearchParams();
  const cardText = useCardText();
  const name = (no: string) => {
    const card = cardMap.get(no);
    return card ? cardText(card).name : "";
  };
  const index = useMemo(() => indexRulings(name), [cardMap, cardText]);
  const results = findRulings(index, params);
  const filter = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    next.delete("case");
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: key === "q" });
  };
  const hint = t("Card name, number, rule or keyword", "卡名、卡号、条文或关键词", "ชื่อการ์ด รหัส ข้อกฎ หรือคำค้น");
  const field = "min-w-0 rounded border border-[var(--msa-border-strong)] bg-[var(--msa-surface)] px-3 py-2";
  return <div className="h-full overflow-y-auto bg-[var(--msa-bg)] text-[var(--msa-text-primary)]">
    <div className="mx-auto max-w-4xl px-4 py-6 sm:px-8">
      <Link to="/help" className="text-sm underline">← {t("Tutorial", "教学", "สอนเล่น")}</Link>
      <h1 className="mt-5 border-l-4 border-red-600 pl-3 text-2xl font-black">
        {t("Rulings & errata", "裁定与勘误", "คำตัดสินและคำแก้ไข")}
      </h1>
      <p className="my-3 text-sm text-[var(--msa-text-secondary)]">
        {t("Provisional entries describe how HRA currently plays while a ruling is pending.",
          "暂行裁定说明 HRA 目前如何处理，仍待正式答复。",
          "คำตัดสินชั่วคราวแสดงวิธีที่ HRA ใช้อยู่ระหว่างรอคำยืนยัน")}
      </p>
      <div className="grid grid-cols-[1fr_auto] gap-2 text-sm sm:grid-cols-[1fr_auto_auto]">
        <input type="search" className={field + " col-span-2 sm:col-span-1"} aria-label={hint} placeholder={hint}
          value={params.get("q") ?? ""} onChange={e => filter("q", e.target.value)} />
        <select className={field} aria-label={t("Category", "分类", "ประเภท")} value={params.get("type") ?? ""}
          onChange={e => filter("type", e.target.value)}>
          <option value="">{t("All categories", "全部分类", "ทุกประเภท")}</option>
          {Object.entries(statuses).map(([key, status]) => <option key={key} value={key}>{rulingLabel(status, t)}</option>)}
        </select>
        <button className="px-2 font-bold underline" onClick={() => setParams({})}>
          {params.has("case") ? t("All rulings", "查看全部", "ดูทั้งหมด") : t("Reset", "重置", "ล้าง")}
        </button>
      </div>
      <p className="py-4 text-sm" role="status">{results.length
        ? t("Results", "查询结果", "ผลลัพธ์") + " · " + results.length
        : t("No entries found. Try a different keyword.", "没有匹配的记录，试试其他关键词。", "ไม่พบรายการ ลองค้นหาด้วยคำอื่น")}</p>
      <div className="divide-y divide-[var(--msa-border)] rounded-lg bg-[var(--msa-surface)]">
        {results.map(item => <article key={item.id} className="space-y-2 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <strong className={item.status === statuses.provisional ? "rounded bg-amber-100 px-2 py-1 text-amber-950" : ""}>
              {rulingLabel(item.status, t)}
            </strong>
            <Link className="underline" to={"?case=" + item.id}>{t("Permalink", "单条链接", "ลิงก์รายการ")} ↗</Link>
          </div>
          <h2 className="flex flex-wrap gap-x-4 gap-y-1 text-sm font-bold">
            {item.cards.map(no => <Link to={"?q=" + no} key={no}>{name(no)} <span className="font-mono text-xs">{no}</span></Link>)}
          </h2>
          <p className="text-sm leading-6">{item[locale]}</p>
          <p className="text-xs text-[var(--msa-text-secondary)]">HRA · {item.version} · {item.source}</p>
        </article>)}
      </div>
    </div>
  </div>;
}
