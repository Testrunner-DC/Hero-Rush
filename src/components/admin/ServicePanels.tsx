import {useLocale} from "../../i18n/locale";
import {useEffect,useState} from "react";
import {Link} from "react-router-dom";
import EffectReviewPanel from "../review/EffectReviewPanel";
import {loadAdminOperations,loadAdminOverview,type AdminOperations,type AdminOverview} from "../../transport/http/adminApi";

export default function ServicePanels({rules}:{rules:boolean}){
  const [overview,setOverview]=useState<AdminOverview>();
  const [operations,setOperations]=useState<AdminOperations>();
  const [error,fail]=useState("");
  useEffect(()=>{
    let active=true;
    const work=rules?loadAdminOverview().then(r=>active&&setOverview(r)):loadAdminOperations().then(r=>active&&setOperations(r));
    void work.catch(e=>active&&fail(e.message));
    return ()=>{active=false;};
  },[rules]);
  if(error)return <p role="alert">{error}</p>;
  if(operations)return <OperationsPanel operations={operations}/>;
  if(!overview)return <p role="status">…</p>;
  return <><section className="rounded-xl border border-[var(--msa-border)] bg-[var(--msa-surface)] p-4"><div className="flex flex-wrap items-end justify-between gap-2"><div><p className="text-[9px] font-semibold tracking-[0.16em] text-red-500">ATOMIC EFFECTS</p><h2 className="text-lg font-bold">效果原子目录</h2><p className="mt-1 text-xs text-[var(--msa-text-muted)]">每个原子执行后立即检查状态动作，服务器仅暴露描述，不暴露可执行回调。</p></div><Link to="/battle/sandbox" className="rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white">进入规则沙盒</Link></div><div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">{overview.effects.atoms.map((atom) => <article key={atom.kind} className="rounded-lg border border-[var(--msa-border)] bg-[var(--msa-bg-alt)] p-3"><span className="text-[9px] text-red-500">{atom.category}</span><h3 className="mt-1 text-sm font-bold">{atom.label}</h3><code className="text-[9px] text-[var(--msa-text-muted)]">{atom.kind}</code><p className="mt-2 text-[10px] leading-5 text-[var(--msa-text-muted)]">{atom.description}</p></article>)}</div></section><EffectReviewPanel overview={overview}/></>;
}
function OperationsPanel({ operations }: { operations: AdminOperations }) {
  const {t}=useLocale();
  const stats=operations.telemetry.observations;
  const commandDuration = operations.telemetry.observations["commands.duration_ms"];
  const incidents = operations.telemetry.recentIncidents.slice().reverse();
  return <section className="rounded-xl border border-[var(--msa-border)] bg-[var(--msa-surface)] p-4">
    <div className="flex flex-wrap items-end justify-between gap-2"><div><p className="text-[9px] font-semibold tracking-[0.16em] text-red-500">OPERABILITY</p><h2 className="text-lg font-bold">运行态势</h2><p className="mt-1 text-xs text-[var(--msa-text-muted)]">服务、持久化与命令处理的即时快照。</p></div><time className="text-[10px] text-[var(--msa-text-muted)]">采集于 {formatTimestamp(operations.telemetry.generatedAt)}</time></div>
    <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Metric label="观战连接" value={String(operations.service.observers)} detail="只读接收端" />
      <Metric label="待投递事件" value={String(operations.persistence.pendingOutbox)} detail={operations.persistence.oldestPendingOutboxAgeMs === null ? "当前无积压" : `最旧 ${formatDuration(operations.persistence.oldestPendingOutboxAgeMs)}`} good={operations.persistence.pendingOutbox === 0} />
      <Metric label="隔离对局" value={String(operations.persistence.quarantinedMatches)} detail="等待人工处置" good={operations.persistence.quarantinedMatches === 0} />
      <Metric label="命令处理" value={`${operations.telemetry.counters["commands.accepted"] ?? 0}/${operations.telemetry.counters["commands.rejected"] ?? 0}`} detail="接受 / 拒绝" />
    </div>
    <div className="adm-metrics">
      <article>{t("Sample capture · average","每条命令平均采集时间","เวลาบันทึกเฉลี่ย")}<strong>{stats["study.duration_ms"]?.average.toFixed(4)??"—"} ms</strong></article>
      <article>{t("Per-game study · average","每局平均统计体积","ขนาดข้อมูลเฉลี่ย")}<strong>{stats["study.bytes"]?.average.toFixed(0)??"—"} B</strong></article>
      <article>{t("Incomplete games","采集不完整对局","เกมที่ข้อมูลไม่ครบ")}<strong>{operations.telemetry.counters["study.incomplete"]??0}</strong></article>
    </div>
    <div className="mt-3 grid gap-3 lg:grid-cols-2">
      <article className="rounded-lg border border-[var(--msa-border)] bg-[var(--msa-bg-alt)] p-3"><h3 className="text-sm font-bold">命令耗时</h3>{commandDuration ? <div className="mt-3 grid grid-cols-3 gap-2 text-center"><SmallMetric label="次数" value={String(commandDuration.count)} /><SmallMetric label="平均" value={`${commandDuration.average.toFixed(2)} ms`} /><SmallMetric label="最大" value={`${commandDuration.max.toFixed(2)} ms`} /></div> : <p className="mt-3 text-xs text-[var(--msa-text-muted)]">尚无命令样本。</p>}</article>
      <article className="rounded-lg border border-[var(--msa-border)] bg-[var(--msa-bg-alt)] p-3"><h3 className="text-sm font-bold">最近异常</h3>{incidents.length ? <div className="mt-2 max-h-48 space-y-2 overflow-y-auto">{incidents.map((incident, index) => <div key={`${incident.timestamp}:${incident.event}:${index}`} className="rounded border border-[var(--msa-border)] bg-[var(--msa-bg)] p-2 text-[10px]"><div className="flex justify-between gap-2"><b className={incident.level === "error" ? "text-red-600" : "text-amber-600"}>{incident.event}</b><time className="text-[var(--msa-text-muted)]">{formatTimestamp(incident.timestamp)}</time></div>{Object.keys(incident.context).length > 0 && <code className="mt-1 block break-all text-[9px] text-[var(--msa-text-muted)]">{JSON.stringify(incident.context)}</code>}</div>)}</div> : <p className="mt-3 text-xs text-emerald-700">当前没有告警或错误事件。</p>}</article>
    </div>
  </section>;
}

function SmallMetric({ label, value }: { label: string; value: string }) {
  return <div className="rounded bg-[var(--msa-bg)] p-2"><b className="block text-sm">{value}</b><span className="text-[9px] text-[var(--msa-text-muted)]">{label}</span></div>;
}

function formatTimestamp(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("zh-CN", { hour12: false });
}

function formatDuration(milliseconds: number): string {
  if (milliseconds < 1_000) return `${Math.round(milliseconds)}ms`;
  if (milliseconds < 60_000) return `${(milliseconds / 1_000).toFixed(1)}秒`;
  return `${(milliseconds / 60_000).toFixed(1)}分钟`;
}

function Metric({ label, value, detail, good }: { label: string; value: string; detail: string; good?: boolean }) {
  return <article className="rounded-xl border border-[var(--msa-border)] bg-[var(--msa-surface)] p-4"><small className="text-[10px] text-[var(--msa-text-muted)]">{label}</small><b className={`mt-1 block text-2xl ${good ? "text-emerald-600" : "text-[var(--msa-text-primary)]"}`}>{value}</b><span className="text-[10px] text-[var(--msa-text-muted)]">{detail}</span></article>;
}
