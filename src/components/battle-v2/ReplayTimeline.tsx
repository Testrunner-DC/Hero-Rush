import { useMatchFeedback } from "./MatchFeedback";
import { ReplayTools } from "./ReplayTools";
import { positionForLocation, replayPath, type ReplayLocation } from "../../features/battle/presentation/replayLink";
import { replayReport } from "../../features/battle/presentation/replayReport";
import PublicBoardV2 from "./PublicBoardV2";
import { useEffect, useMemo, useState } from "react";
import { replayTimeline } from "../../features/battle/presentation/replayTimeline";
import { useLocale } from "../../i18n/locale";
import type { ReplayDocumentV2 } from "../../transport/http/replayApi";

export default function ReplayTimeline({ replay, target, token, file }: { file?:{position:number;marks:number[]}; token?: string; replay: ReplayDocumentV2; target?: ReplayLocation | null }) {
  const { t } = useLocale();
  const { rows, turns } = useMemo(() => replayTimeline(replay, t), [replay, t]);
  const initial = useMemo(() => positionForLocation(rows, target), [rows, target]);
  const [position, setPosition] = useState(file?.position ?? initial ?? 0);
  const [copy, setCopy] = useState<{ position: number; fallback?: string; report?: boolean } | null>(null);
  const [speed, setSpeed] = useState(1);
  const [playing, setPlaying] = useState(false);
  const end = rows.length;
  const currentTurn = rows[position - 1]?.turn ?? 1;
  const seek = (value: number) => { setPlaying(false); setCopy(null); setPosition(value); };
  useEffect(() => {
    if (!playing) return;
    if (position >= end) { setPlaying(false); return; }
    const timer = window.setTimeout(() => setPosition(n => Math.min(n + 1, end)), 1100 / speed);
    return () => window.clearTimeout(timer);
  }, [playing, position, end, speed]);

  // One command can emit several events. All rows in that group show the
  // same verified post-command board. Never fill gaps with the final state.
  const step = rows[position - 1]?.step ?? 0;
  const feedback = useMatchFeedback(replay.fact.matchId, token ? () => "Bearer " + token : undefined,
    { step, event: rows[position - 1]?.event ?? 0 }, () => setPlaying(false), replay);
  const frame = replay.frames?.length === replay.events.length + 1
    ? replay.frames[step] : undefined;
  const board = frame && frame.step === step ? <PublicBoardV2 board={frame}
    names={replay.fact.players.map(player => player.displayName)} onInspect={() => setPlaying(false)} /> : null;
  async function copyPosition(report = false) {
    setPlaying(false);
    const point = { match: replay.fact.matchId, step, event: rows[position - 1]?.event ?? 0, turn: currentTurn };
    const value = report ? replayReport(window.location.origin, replay.fact, point, t)
      : new URL(replayPath(point), window.location.origin).href;
    try {
      await navigator.clipboard.writeText(value);
      setCopy({ position, report });
    } catch {
      setCopy({ position, report, fallback: value });
    }
  }
  const sharing = <div className="my-2 flex flex-wrap items-center gap-x-4 text-xs text-stone-500">
    {feedback.panel}{feedback.button}
    <button type="button" className="min-h-9 font-semibold text-red-700 hover:underline" onClick={() => copyPosition()}>
      {t("Copy link to this step", "复制当前步骤链接", "คัดลอกลิงก์ขั้นตอนนี้")}
    </button>
    <button type="button" className="min-h-9 font-semibold text-stone-700 hover:underline" onClick={() => copyPosition(true)}>
      {t("Copy issue template", "复制问题模板", "คัดลอกแบบฟอร์มปัญหา")}
    </button>
    <span role="status">{copy?.position === position && !copy.fallback
      ? copy.report ? t("Template copied. Add the expected and actual results before sharing.", "模板已复制，请补充预期和实际结果后自行分享。", "คัดลอกแล้ว โปรดเติมผลที่คาดไว้และผลที่เกิดขึ้นก่อนแชร์")
        : t("Copied", "已复制", "คัดลอกแล้ว")
      : t("Replay access required", "仅有回放权限的人可查看", "เฉพาะผู้มีสิทธิ์ดูรีเพลย์")}</span>
    {copy?.position === position && copy.fallback && (copy.report
      ? <textarea aria-label={t("Issue template", "问题模板", "แบบฟอร์มปัญหา")} rows={8} readOnly value={copy.fallback}
          onFocus={e => e.currentTarget.select()} autoFocus className="w-full min-w-0 rounded border p-2" />
      : <input aria-label={t("Replay link", "回放链接", "ลิงก์รีเพลย์")} readOnly value={copy.fallback}
          onFocus={e => e.currentTarget.select()} autoFocus className="w-full min-w-0 rounded border p-2" />)}
  </div>;
  const missing = initial === null && position === 0 && <p role="status" className="text-sm text-amber-700">
    {t("Step unavailable. Showing the start.", "该步骤不可用，已定位至开局。", "ไม่พบขั้นตอนนี้ จึงแสดงจุดเริ่มเกม")}
  </p>;
  if (!end) return <>{missing}{sharing}{board}<p className="my-8 text-center text-sm">{t("No public actions recorded.", "本局没有公开操作记录。", "ไม่มีการกระทำสาธารณะที่บันทึกไว้")}</p></>;
  const control = "rounded bg-stone-100 px-3 py-2 text-xs font-medium disabled:opacity-40";
  const turnName = (n: number) => t("Turn " + n, "第 " + n + " 回合", "เทิร์น " + n);
  return <div className="mt-4">
    {missing}
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={() => {
        setCopy(null);
        if (position === end) setPosition(0);
        setPlaying(!playing);
      }} className="rounded bg-red-700 px-3 py-2 text-xs font-semibold text-white">
        {playing ? t("Pause", "暂停", "หยุดชั่วคราว") : position === end ? t("Restart", "重播", "เล่นใหม่") : t("Play", "播放", "เล่น")}
      </button>
      <button className={control} disabled={!position} onClick={() => seek(position - 1)}>{t("Back", "上一步", "ก่อนหน้า")}</button>
      <button className={control} disabled={position === end} onClick={() => seek(position + 1)}>{t("Next", "下一步", "ถัดไป")}</button>
      <select aria-label={t("Playback speed", "播放速度", "ความเร็วการเล่น")} className={control}
        value={speed} onChange={event => setSpeed(Number(event.target.value))}>
        {[0.5, 1, 1.5, 2].map(rate => <option key={rate} value={rate}>{rate}×</option>)}
      </select>
      {replay.viewpoint === "admin" && <select className={control + " max-w-full"} value={position}
        aria-label={t("Go to action", "定位操作", "ไปยังการกระทำ")} onChange={e => seek(Number(e.target.value))}>
        <option value={0}>{t("Opening", "开局", "เริ่มเกม")}</option>
        {rows.map((row,i) => <option key={i} value={i + 1}>{row.step}.{row.event} · {turnName(row.turn)} · {row.actor} {row.label}</option>)}
      </select>}
      <select className={control + " ml-auto"} aria-label={t("Jump to turn", "跳转回合", "ไปยังเทิร์น")}
        value={currentTurn} onChange={e => seek(turns.find(item => item.turn === Number(e.target.value))?.position ?? 0)}>
        {turns.map(({ turn }) => <option key={turn} value={turn}>{turnName(turn)}</option>)}
      </select>
    </div>
    <div className="my-4 flex items-center gap-3">
      <input aria-label={t("Replay position", "回放进度", "ตำแหน่งรีเพลย์")} type="range" min={0} max={end}
        value={position} onChange={e => seek(Number(e.target.value))} className="min-w-0 flex-1 accent-red-700" />
      <span className="text-xs tabular-nums text-stone-500">{position} / {end}</span>
    </div>
    {!file && sharing}
    {(file || replay.viewpoint==="player") && <ReplayTools doc={replay} at={position} end={end} seek={seek} initial={file?.marks}/>}
    {board}
    {!board && <p className="py-2 text-xs text-stone-500">{t("Action log only", "本局仅提供操作记录", "มีเฉพาะบันทึกการเล่น")}</p>}
    {!position && !board && <p className="mt-10 text-center text-sm text-stone-500">{t("Start of match", "起始状态", "เริ่มเกม")}</p>}
    <ol reversed start={position} className="divide-y divide-stone-100 text-sm">
      {rows.slice(Math.max(0, position - 12), position).reverse().map((row, index) =>
        <li key={position - index} aria-current={!index ? "step" : undefined}
          className="flex flex-wrap items-center gap-2 px-2 py-3 first:bg-red-50 first:font-semibold">
          <span className="text-xs text-stone-500">{turnName(row.turn)}</span>
          <span className="max-w-40 truncate">{row.actor}</span>
          <span>{row.label}</span>
          <span className="ml-auto text-xs text-stone-600">{row.detail}</span>
        </li>)}
    </ol>
  </div>;
}
