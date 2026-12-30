import { rulingLabel, rulingsFor } from "../features/rulings";
import { useLocale } from "../i18n/locale";

export function CardRulings({ cardNo }: { cardNo: string }) {
  const { t } = useLocale();
  return rulingsFor(cardNo).map(item => (
    <details key={item.id} className={"mt-2 rounded p-2 text-xs leading-relaxed " +
      (item.status === "暂行" ? "bg-amber-50 text-amber-950" : "bg-slate-100 text-slate-800")}>
      <summary className="cursor-pointer font-semibold">
        {rulingLabel(item.status, t)} · {item.version}
      </summary>
      <p className="mt-1">{t(item.en, item.zh, item.th)}</p>
      <small>{t("Source", "依据", "ที่มา")} · {item.source} · {item.cards.join(" / ")}</small>
      <a href={"/rules?case=" + item.id} target="_blank" rel="noopener" className="block underline">
        {t("View ruling", "查看裁定", "ดูคำตัดสิน")} ↗
      </a>
    </details>
  ));
}
