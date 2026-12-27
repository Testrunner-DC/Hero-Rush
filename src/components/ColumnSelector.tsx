import { useLocale } from "../i18n/locale";

interface Props {
  columns: number;
  maxColumns?: number;
  onChange: (n: number) => void;
  /** Even more compact for right panel toolbar */
  compact?: boolean;
}

const COLUMN_OPTIONS = [2, 3, 4, 5, 6, 8, 10] as const;

export default function ColumnSelector({ columns, onChange, maxColumns = 10, compact = false }: Props) {
  const { t } = useLocale();
  return (
    <div role="group" aria-label={t("Cards per row", "每行卡牌数", "จำนวนการ์ดต่อแถว")} className={`hra-column-count inline-flex items-center gap-0.5 bg-stone-100 rounded p-0.5 ${compact ? "scale-90 origin-right" : ""}`}>
      {COLUMN_OPTIONS.filter(n => n <= maxColumns).map((n) => (
        <button
          key={n}
          aria-pressed={columns === n}
          onClick={() => onChange(n)}
          className={`rounded font-medium leading-tight transition ${
            compact ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-0.5 text-[11px]"
          } ${
            columns === n
              ? "bg-msa-600 text-white shadow-sm"
              : "text-stone-500 hover:text-stone-700 hover:bg-stone-200"
          }`}
        >
          {n}
        </button>
      ))}
    </div>
  );
}
