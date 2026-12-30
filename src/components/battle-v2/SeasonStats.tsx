import { useEffect, useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { attributeLabel } from "../../i18n/deck";
import { useLocale } from "../../i18n/locale";
import { loadRankings, type RankedTable, type Standing } from "../../transport/http/rankedApi";

type View = "rankings" | "environment";

export default function SeasonStats({ token, view }: { token: string; view: View }) {
  const [period,select]=useState("");
  const [history,remember]=useState<RankedTable["history"]>([]);
  const month=new Date().toISOString().slice(0,7);
  return <>
    <div className="mb-3 flex flex-wrap items-center gap-3 text-sm">
      <button onClick={()=>select("")}>本赛季</button>
      <button onClick={()=>select("7")}>近 7 天</button>
      <button onClick={()=>select("30")}>近 30 天</button>
      <label>历史赛季 <input type="month" min="2020-01" max={month} value={period.length===7?period:""} onChange={e=>select(e.target.value)}/></label>
      {history.length>0&&<label>人工赛季 <select value={period} onChange={e=>select(e.target.value)}>
        <option value="">按编号选择</option>{history.map(row=><option key={row.id} value={row.id}>{row.id} {row.name}</option>)}
      </select></label>}
      {period.length>0 && period.length<3 && <span>近 {period} 天 · 独立计算，不影响赛季积分</span>}
    </div>
    <PeriodStats key={period} remember={remember} token={token} view={view} period={period}/>
  </>;
}

function PeriodStats({token,view,period,remember}:{token:string;view:View;period:string;remember:(rows:RankedTable["history"])=>void}){
  const { t } = useLocale();
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{ token: string; retry: number; table: RankedTable | null }>();
  useEffect(() => {
    const controller = new AbortController();
    loadRankings(token, controller.signal,period).then(table => {
      if (!controller.signal.aborted) {remember(table.history);setResult({ token, retry, table });}
    }, () => {
      if (!controller.signal.aborted) setResult({ token, retry, table: null });
    });
    return () => controller.abort();
  }, [token, retry, period, remember]);
  const table = result?.token === token && result.retry === retry ? result.table : undefined;
  if (table === undefined) return <p role="status" className="hra-season-status">{t("Loading season data…", "正在读取赛季数据…", "กำลังโหลดข้อมูลฤดูกาล…")}</p>;
  if (!table) return <div className="hra-season-status">
    <p role="alert">{t("Season data could not be loaded.", "赛季数据加载失败。", "โหลดข้อมูลฤดูกาลไม่สำเร็จ")}</p>
    <button type="button" onClick={() => setRetry(n => n + 1)}>{t("Retry", "重试", "ลองอีกครั้ง")}</button>
  </div>;
  return view === "rankings" ? <Standings table={table} /> : <Environment table={table} />;
}

function matches(row: Standing) {
  return row.wins + row.losses + row.draws;
}

function Standings({ table }: { table: RankedTable }) {
  const { locale, t } = useLocale();
  const { me, leaders } = table;
  const number = new Intl.NumberFormat(locale);
  const win = t("W", "胜", "ชนะ"), loss = t("L", "负", "แพ้"), draw = t("D", "平", "เสมอ");
  const record = (row: Standing) => `${row.wins}${win} · ${row.losses}${loss} · ${row.draws}${draw}`;
  return <div className="space-y-4">
    <p className="text-sm">{me.tier} {me.remaining ? "· 还需 "+me.remaining+" 局完成定级":""}
      {table.award && <b> · 赛季荣誉：{table.award.label}</b>}</p>
    <section aria-label={t("My season", "我的赛季", "ฤดูกาลของฉัน")} className="hra-season-score">
      <div><span>{t("My rank", "我的排名", "อันดับของฉัน")}</span>
        <strong>{me.rank ? "#" + number.format(me.rank) : t("Unranked", "未上榜", "ยังไม่จัดอันดับ")}</strong></div>
      <div><span>{t("Elo", "Elo 积分", "คะแนน Elo")}</span><strong>{number.format(me.points)}</strong>
        {me.delta !== 0 && <small>{me.delta > 0 ? "+" : ""}{me.delta} · {t("last match", "上一场排位", "เกมล่าสุด")}</small>}</div>
      <div><span>{t("Season record", "赛季战绩", "สถิติฤดูกาล")}</span><strong>{record(me)}</strong></div>
    </section>
    <section className="hra-season-card" aria-labelledby="season-standings">
      <header>
        <div><h2 id="season-standings">{t("Season standings", "赛季排行榜", "ตารางอันดับฤดูกาล")}</h2>
          <p>{t(`Top 50 · Elo starts at ${table.settings.initial}`, `前 50 名 · 初始 Elo ${table.settings.initial}`, `50 อันดับแรก · Elo เริ่มที่ ${table.settings.initial}`)}</p></div>
        <span>{table.season} {table.settings.name} · {new Date(table.window.startsAt).toLocaleString(locale)}{table.window.endsAt&&" – "+new Date(table.window.endsAt).toLocaleString(locale)} · {number.format(table.players)} {t("players", "名玩家", "ผู้เล่น")}</span>
      </header>
      {leaders.length ? <table className="hra-season-table">
        <thead><tr><th scope="col">{t("Rank", "排名", "อันดับ")}</th><th scope="col">{t("Player", "玩家", "ผู้เล่น")}</th>
          <th scope="col">{t("W / L / D", "胜 / 负 / 平", "ชนะ / แพ้ / เสมอ")}</th><th scope="col">Elo</th></tr></thead>
        <tbody>{leaders.map(row => <tr key={row.rank} data-current={row.rank === me.rank || undefined}>
          <td>#{row.rank}</td><th scope="row"><bdi>{row.name}</bdi>{row.rank === me.rank && <small>{t("You", "你", "คุณ")}</small>}</th>
          <td>{row.wins} / {row.losses} / {row.draws}</td><td><b>{number.format(row.points)}</b></td>
        </tr>)}</tbody>
      </table> : <div className="hra-season-empty">
        <p>{t("No completed ranked games this season.", "本赛季还没有已结算的排位对局。", "ยังไม่มีเกมจัดอันดับที่จบในฤดูกาลนี้")}</p>
        <Link to="/battle">{t("Go to battle lobby", "前往对战大厅", "ไปที่ล็อบบี้")}</Link>
      </div>}
      {me.rank > leaders.length && <p className="hra-season-note">{t(
        `Your rank is #${me.rank} after ${matches(me)} ranked games.`,
        `你已完成 ${matches(me)} 场排位，目前排名第 ${me.rank}。`,
        `คุณอยู่อันดับ #${me.rank} หลังเล่น ${matches(me)} เกม`,
      )}</p>}
    </section>
  </div>;
}

function Environment({ table }: { table: RankedTable }) {
  const { locale, t } = useLocale();
  const { environment: data, attributes } = table;
  const number = new Intl.NumberFormat(locale);
  const ratio = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
  return <section className="hra-season-card" aria-labelledby="season-environment">
    <header>
      <div><h2 id="season-environment">{t("Ranked environment", "排位环境", "เมตาจัดอันดับ")}</h2>
        <p>{t("Archetypes are identified by core and supporting cards, then ordered by play rate.", "按核心卡与配套卡识别卡组体系，再按出场率排序。", "จำแนกสายเด็คด้วยการ์ดหลักและการ์ดสนับสนุน เรียงตามอัตราการใช้")}</p></div>
      <span>{table.season} · {number.format(data.matches)} {t("ranked games", "场排位", "เกมจัดอันดับ")}</span>
    </header>
    {data.rows.length ? <table className="hra-season-table hra-environment-table">
      <thead><tr>
        <th scope="col">{t("Archetype", "卡组体系", "สายเด็ค")}</th>
        <th scope="col">{t("Play rate", "出场率", "อัตราการใช้")}</th>
        <th scope="col">{t("Win rate", "胜率", "อัตราชนะ")}</th>
        <th scope="col">{t("Appearances", "出场数", "จำนวนครั้ง")}</th>
      </tr></thead>
      <tbody>{data.rows.map(row => <tr key={row.id}>
        <th scope="row"><span>{row.name[locale]}</span>
          <span className="hra-season-colors">{row.colorVariants.map(variant => {
            const colors = variant.colors.map(id => attributes[id]);
            return <span key={variant.colors.join("-")} title={`${number.format(variant.appearances)} ${t("appearances", "次出场", "ครั้ง")}`}>
              <span aria-hidden="true">{colors.map((color, index) => <i key={variant.colors[index]} style={{ backgroundColor: color?.color }} />)}</span>
              {colors.map(color => attributeLabel(color?.name ?? "未知", locale)).join(" + ")}
            </span>;
          })}</span>
        </th>
        <td><span className="hra-season-rate">{ratio.format(row.playRate)}
          <i aria-hidden="true" style={{ "--play-rate": `${row.playRate * 100}%` } as CSSProperties} /></span></td>
        <td>{row.winRate === null ? <span title={t("Insufficient sample", "样本不足", "ตัวอย่างไม่พอ")}>—</span> : ratio.format(row.winRate)}
          {row.decided !== row.appearances && <span className="hra-season-decided">{number.format(row.decided)} {t("decided", "有胜负", "มีผลแพ้ชนะ")}</span>}</td>
        <td>{number.format(row.appearances)}</td>
      </tr>)}</tbody>
    </table> : <p className="hra-season-empty">{t("No classifiable ranked decks this season.", "本赛季暂无可统计的排位卡组。", "ยังไม่มีเด็คจัดอันดับที่จำแนกได้ในฤดูกาลนี้")}</p>}
    <p className="hra-season-note">{t(
      `Deck lists available for ${number.format(data.classifiedAppearances)} of ${number.format(data.totalAppearances)} appearances. Each seat counts once. Win rate excludes draws and needs ${data.minimumDecided} decided appearances.`,
      `可分析牌表 ${number.format(data.classifiedAppearances)} / ${number.format(data.totalAppearances)} 次出场。每场计双方各一次。胜率排除平局，至少有 ${data.minimumDecided} 次有胜负的出场才显示。`,
      `มีรายการเด็คให้วิเคราะห์ ${number.format(data.classifiedAppearances)} จาก ${number.format(data.totalAppearances)} ครั้ง นับทั้งสองฝ่าย อัตราชนะไม่นับเสมอและต้องมีผลแพ้ชนะอย่างน้อย ${data.minimumDecided} ครั้ง`,
    )}</p>
  </section>;
}
