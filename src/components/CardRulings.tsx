import { reprintNumbers } from "@hero-rush/game-core/client";
import cases from "../../contracts/card-rulings.v1.json";
import { useLocale } from "../i18n/locale";

export function rulingsFor(no: string) {
  const base = (reprintNumbers as Record<string, string>)[no] ?? no;
  return cases.filter(item => item.cards.includes(no) || item.cards.includes(base));
}

export function CardRulings({ cardNo }: { cardNo: string }) {
  const { t } = useLocale();
  return rulingsFor(cardNo).map(item => (
    <details key={item.id} className={"mt-2 rounded p-2 text-xs leading-relaxed " +
      (item.status === "暂行" ? "bg-amber-50 text-amber-950" : "bg-slate-100 text-slate-800")}>
      <summary className="cursor-pointer font-semibold">
        {item.status === "暂行" ? t("Provisional ruling", "暂行裁定 · 待答复", "คำตัดสินชั่วคราว")
          : item.status === "勘误" ? t("Text correction", "卡文勘误", "แก้ไขข้อความ")
          : t("Confirmed ruling", "已确认裁定", "คำตัดสินยืนยันแล้ว")} · {item.version}
      </summary>
      <p className="mt-1">{t(item.en, item.zh, item.th)}</p>
      <small lang="zh">{t("Source", "依据", "ที่มา")}：{item.source} · {item.cards.join(" / ")}</small>
    </details>
  ));
}
