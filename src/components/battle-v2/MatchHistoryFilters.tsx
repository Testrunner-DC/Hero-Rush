import { useLocale } from "../../i18n/locale";
import { allHistory, type HistoryFilter, type matchHistory } from "../../features/battle/presentation/matchHistory";

type Props = {
  filter: HistoryFilter;
  change: (next: HistoryFilter) => void;
  history: ReturnType<typeof matchHistory>;
  more: boolean;
};

export default function MatchHistoryFilters({ filter, change, history, more }: Props) {
  const { t } = useLocale();
  const { wins, losses, rate, decided, decks, recent, rows } = history;
  const control = "min-h-10 min-w-0 rounded-md border border-stone-200 bg-white px-2 text-xs text-stone-800";
  const win = t("Win", "胜", "ชนะ");
  const loss = t("Loss", "负", "แพ้");
  const name = t("Opponent name", "对手昵称", "ชื่อคู่แข่ง");
  const summary = t(`${wins} wins · ${losses} losses`, `${wins} 胜 · ${losses} 负`, `ชนะ ${wins} · แพ้ ${losses}`);
  return <div className="mt-4 border-y border-stone-200 py-3">
    <div className="flex items-center justify-between gap-2" aria-live="polite">
      <div>
        <span className="text-xs text-stone-500">{t("Win rate", "胜率", "อัตราชนะ")}</span>
        <strong className="ml-2 text-xl tabular-nums">{rate == null ? "—" : rate + "%"}</strong>
        <p className="text-xs text-stone-600">{summary}</p>
      </div>
      <span className="text-xs text-stone-500">{t(`${decided} decided`, `${decided} 局有胜负`, `${decided} เกมที่มีผลแพ้ชนะ`)}</span>
    </div>
    {recent.length > 0 && <div className="mt-3 flex flex-wrap items-center gap-1">
      <span className="mr-1 text-xs text-stone-500">{t("Latest first", "最近在前", "ล่าสุดก่อน")}</span>
      {recent.map((won, i) => <span key={i} title={won ? win : loss} aria-label={won ? win : loss}
        className={`grid size-4 place-items-center rounded-sm text-[10px] font-bold ${won ? "bg-emerald-100 text-emerald-900" : "bg-red-100 text-red-800"}`}>
        {won ? "✓" : "×"}
      </span>)}
    </div>}
    <p className="mt-2 text-xs text-stone-500">{more
      ? t("Loaded matches only. Load more to expand the sample.", "仅统计已加载对局，加载更多可扩大样本。", "นับเฉพาะเกมที่โหลดแล้ว โหลดเพิ่มเพื่อขยายตัวอย่าง")
      : t("Matches with no winner are excluded from win rate.", "无胜负的对局不计入胜率。", "เกมที่ไม่มีผู้ชนะไม่นับในอัตราชนะ")}</p>
    <div className="mt-3 grid grid-cols-2 gap-2">
      <input type="search" maxLength={64} aria-label={name} placeholder={name} className={control + " col-span-2"}
        value={filter.opponent} onChange={e => change({ ...filter, opponent: e.target.value })} />
      <select aria-label={t("Mode", "对战模式", "โหมด")} className={control} value={filter.mode}
        onChange={e => change({ ...filter, mode: e.target.value as HistoryFilter["mode"] })}>
        <option value="">{t("All modes", "所有模式", "ทุกโหมด")}</option>
        <option value="casual">{t("Casual", "休闲", "ทั่วไป")}</option>
        <option value="private">{t("Private", "好友房", "ห้องส่วนตัว")}</option>
        {history.hasRanked ? <option value="ranked">{t("Ranked", "排位", "จัดอันดับ")}</option> : null}
      </select>
      <select aria-label={t("Turn order", "先后手", "ลำดับเล่น")} className={control} value={filter.order}
        onChange={e => change({ ...filter, order: e.target.value as HistoryFilter["order"] })}>
        <option value="">{t("Either order", "不限先后手", "ทุกลำดับ")}</option>
        <option value="first">{t("First", "先手", "เล่นก่อน")}</option>
        <option value="second">{t("Second", "后手", "เล่นทีหลัง")}</option>
      </select>
      <select aria-label={t("Period", "时间范围", "ช่วงเวลา")} className={control} value={filter.days}
        onChange={e => change({ ...filter, days: Number(e.target.value) as HistoryFilter["days"] })}>
        <option value="0">{t("All dates", "全部时间", "ทุกช่วงเวลา")}</option>
        <option value="7">{t("Last 7 days", "近 7 天", "7 วันล่าสุด")}</option>
        <option value="30">{t("Last 30 days", "近 30 天", "30 วันล่าสุด")}</option>
      </select>
      <select aria-label={t("My deck", "我的卡组", "เด็คของฉัน")} className={control} value={filter.deck}
        onChange={e => change({ ...filter, deck: e.target.value })}>
        <option value="">{t("All decks", "所有卡组", "ทุกเด็ค")}</option>
        {Array.from(decks, ([key, n]) => <option key={key} value={key}>{t("Deck", "卡组", "เด็ค")} {n}</option>)}
      </select>
    </div>
    <div className="mt-1 flex items-center justify-between text-xs">
      <span>{t(`${rows.length} matches`, `符合条件的对局 ${rows.length} 场`, `พบ ${rows.length} เกม`)}</span>
      <button type="button" className="py-2 text-red-700 hover:underline" onClick={() => change(allHistory)}>
        {t("Clear filters", "清除筛选", "ล้างตัวกรอง")}
      </button>
    </div>
  </div>;
}
