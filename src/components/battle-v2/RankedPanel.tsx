import { useEffect, useState } from "react";
import { useSignInDialog } from "../../hooks/useSignInDialog";
import { useLocale } from "../../i18n/locale";
import { loadRankings, type RankedTable } from "../../transport/http/rankedApi";

export default function RankedPanel({ token }: { token?: string }) {
  const { t } = useLocale();
  const openSignIn = useSignInDialog();
  const [table, setTable] = useState<RankedTable | null>();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    setTable(undefined);
    loadRankings(token, controller.signal).then(result => {
      if (!controller.signal.aborted) setTable(result);
    }, () => { if (!controller.signal.aborted) setTable(null); });
    return () => controller.abort();
  }, [token, retry]);
  if (!token) return <p className="mt-4 text-sm">
    <button type="button" aria-haspopup="dialog" className="font-bold underline underline-offset-4" onClick={openSignIn}>{t("Sign in", "登录", "ลงชื่อเข้าใช้")}</button>
    {t(" to play ranked matches and view the leaderboard.", "后可参加排位并查看排行榜。", "เพื่อเล่นและดูอันดับ")}
  </p>;
  if (table === undefined) return <p role="status" className="mt-5 text-sm">{t("Loading standings…", "正在读取排名…", "กำลังโหลดอันดับ…")}</p>;
  if (!table) return <button className="mt-4 min-h-11 text-sm text-red-700 underline" onClick={() => setRetry(n => n + 1)}>
    {t("Standings unavailable. Retry", "排名加载失败，重新加载", "โหลดอันดับไม่สำเร็จ ลองอีกครั้ง")}</button>;
  const { me, season, leaders } = table;
  return <div className="mt-5 border-y border-slate-200 py-4 text-sm tabular-nums">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h2 className="font-bold">{t("Season", "赛季", "ฤดูกาล")} {season}</h2>
      <span>{me.rank ? "#" + me.rank : t("Unranked", "未上榜", "ยังไม่จัดอันดับ")}</span>
      <span className="text-slate-600">{me.wins} {t("W", "胜", "ชนะ")} · {me.losses} {t("L", "负", "แพ้")} · {me.draws} {t("D", "平", "เสมอ")}</span>
      <strong className="text-xl">{me.points} <small className="text-xs font-normal">{t("pts", "分", "คะแนน")}</small>
        {me.delta !== 0 && <small className={me.delta > 0 ? "ml-2 text-sm text-emerald-700" : "ml-2 text-sm text-red-700"}>{me.delta > 0 ? "+" : ""}{me.delta}</small>}
      </strong>
    </div>
    <details className="mt-2">
      <summary className="cursor-pointer py-2 font-semibold text-red-700">{t("Leaderboard", "赛季排行榜", "ตารางอันดับ")} · {table.players}</summary>
      {leaders.length ? <ol className="max-h-60 overflow-y-auto">
        {leaders.map(row => <li key={row.rank} className={"flex gap-3 py-2 " + (row.rank === me.rank ? "bg-red-50 font-semibold" : "")}>
          <span className="w-7 text-center">{row.rank}</span><bdi className="min-w-0 flex-1 truncate">{row.name}</bdi>
          <span>{row.wins} {t("W", "胜", "ชนะ")}</span><b className="w-14 text-right">{row.points}</b>
        </li>)}
      </ol> : <p>{t("No results yet.", "本赛季暂无成绩。", "ยังไม่มีผลการแข่งขัน")}</p>}
      <p className="mt-2 text-xs text-slate-500">{t("Top 50 · Monthly reset at 00:00 UTC · Elo starts at 1500", "展示前 50 名，每月 1 日 UTC 零点重置，初始 Elo 1500 分。", "50 อันดับแรก · รีเซ็ตต้นเดือน 00:00 UTC · Elo เริ่มที่ 1500")}</p>
    </details>
  </div>;
}
