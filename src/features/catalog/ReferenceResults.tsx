import { useLocale } from "../../i18n/locale";
import { attributeLabel } from "../../i18n/deck";
import index from "./referenceIndex.json";

const colors = ["", "红", "黄", "蓝", "绿", "紫", "橙", "通用"];

export function referenceMatches(query: string) {
  const key = query.normalize("NFKC").trim().toUpperCase().replace(/^([A-Z]+\d{2})[- ]?(\d{3})$/, "$1-$2");
  if (!/^[A-Z]+\d{2}(?:-\d{0,3})?$/.test(key)) return [];
  return Object.entries(index).filter(([id]) => id.startsWith(key));
}

export default function ReferenceResults({ query, empty }: { query: string; empty: boolean }) {
  const { locale, t } = useLocale();
  const rows = referenceMatches(query);
  if (!rows.length) return empty ? <p className="py-24 text-center text-sm text-[var(--msa-text-muted)]">
    {t("No cards match your filters.", "没有符合条件的卡牌。", "ไม่พบการ์ดที่ตรงกับตัวกรอง")}
  </p> : null;
  return <section data-reference-results className="mx-auto max-w-3xl py-4 text-sm">
    <h2 className="font-semibold">{t("Catalog only", "仅供查阅", "ดูข้อมูลเท่านั้น")} · {rows.length}</h2>
    <p className="my-2 text-xs text-[var(--msa-text-muted)]">{t(
      "These numbers are not available for deck building or play yet.",
      "以下卡号暂未开放组牌与对战。", "หมายเลขเหล่านี้ยังใช้จัดเด็คหรือเล่นไม่ได้")}</p>
    <ul className="divide-y divide-[var(--msa-border)]">
      {rows.map(([id, [type, rarity, level, color, power, range]]) => <li key={id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3 tabular-nums">
        <b>{id}</b><span className="text-xs text-slate-500">{rarity}</span>
        {type === "review" ? <span>{t("Type under review", "卡牌类型待核对", "กำลังตรวจสอบประเภท")}</span>
          : type === "impact-zh" ? <span>{t("Rush Point · Chinese catalog", "冲击卡 · 依据简中卡表", "การ์ดรัชพอยต์ · อ้างอิงรายการภาษาจีน")}</span>
          : type === "impact" ? <span>{t("Rush Point", "冲击卡", "การ์ดรัชพอยต์")}</span>
          : <span>{attributeLabel(colors[Number(color)], locale)} · Lv {level} · {t("Power", "战力", "พลัง")} {power} · R {range}</span>}
      </li>)}
    </ul>
  </section>;
}
