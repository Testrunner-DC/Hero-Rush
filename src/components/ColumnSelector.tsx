import { useLocale } from "../i18n/locale";

const COLUMN_OPTIONS = [4, 6, 8, 10] as const;
export type BuilderColumns = (typeof COLUMN_OPTIONS)[number];

interface Props {
  columns: BuilderColumns;
  onChange: (columns: BuilderColumns) => void;
}

export default function ColumnSelector({ columns, onChange }: Props) {
  const { t } = useLocale();
  return (
    <div role="group" aria-label={t("Cards per row", "每行卡牌数", "จำนวนการ์ดต่อแถว")} className="hra-column-count inline-flex items-center gap-0.5 p-0.5">
      {COLUMN_OPTIONS.map((n) => (
        <button
          key={n}
          type="button"
          aria-pressed={columns === n}
          onClick={() => onChange(n)}
          className="rounded text-[11px] font-medium leading-tight transition"
        >
          {n}
        </button>
      ))}
    </div>
  );
}
