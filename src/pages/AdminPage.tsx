import AdminWorkspace from "../components/admin/AdminWorkspace";
import "../design/workspace.css";
import { useCallback, useEffect, useState } from "react";
import { useLocale } from "../i18n/locale";
import { useAuth } from "../hooks/useAuth";
import { isPreviewOwner } from "../services/authService";
import { Link, useNavigate } from "react-router-dom";
import { openPreviewAdmin, hasAdminSession, loadAdminOverview, loginAdmin, logoutAdmin, type AdminOverview } from "../transport/http/adminApi";

export default function AdminPage() {
  const {session,isLoading,enterPreview}=useAuth();
  if(enterPreview&&isLoading)return null;
  return <AdminConsole key={session?.user.id} localToken={isPreviewOwner(session?.user)?session?.access_token:undefined}/>;
}

function AdminConsole({localToken}:{localToken?:string}) {
  const navigate=useNavigate();
  const { t } = useLocale();
  const [username, setUsername] = useState("Admin");
  const [password, setPassword] = useState("");
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const nextOverview = await loadAdminOverview(true);
      setOverview(nextOverview);
    }
    catch (reason) { setOverview(null); setError(reason instanceof Error ? reason.message : "后台读取失败"); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => {
    if(!localToken){if(hasAdminSession())void refresh();return;}
    const controller=new AbortController();
    void openPreviewAdmin(localToken,controller.signal).then(refresh).catch(reason=>{
      if(!controller.signal.aborted)setError(reason.message);
    });
    return ()=>controller.abort();
  }, [localToken,refresh]);
  useEffect(()=>{
    const expired=()=>{setOverview(null);setError(t("Session expired","会话已过期，请重新登录","เซสชันหมดอายุ"));};
    window.addEventListener("hra-admin-expired",expired);
    return ()=>window.removeEventListener("hra-admin-expired",expired);
  },[t]);
  useEffect(()=>{
    if(!overview?.expiresAt)return;
    const timer=setTimeout(()=>{setOverview(null);void logoutAdmin().catch(()=>{});setError(t("Session expired","会话已过期，请重新登录","เซสชันหมดอายุ"));},Math.max(0,overview.expiresAt-Date.now()));
    return ()=>clearTimeout(timer);
  },[overview,t]);
  const login = async (event: React.FormEvent) => {
    event.preventDefault(); setLoading(true); setError(null);
    try { await loginAdmin(username, password); setPassword(""); await refresh(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "管理员登录失败"); setLoading(false); }
  };
  const logout = async () => { setOverview(null); await logoutAdmin().catch(()=>{}); if(localToken)navigate("/battle"); setOverview(null); setError(null); };

  if(overview)return <AdminWorkspace key={overview.role} overview={overview} refresh={refresh} logout={logout} preview={Boolean(localToken)}/>;
  return (
    <div className="h-full overflow-y-auto bg-[var(--msa-bg)] p-4 scrollbar-thin">
      <div className="mx-auto max-w-6xl space-y-4 pb-12">
        <header className="flex items-start justify-between gap-3"><div><p className="text-[10px] font-semibold tracking-[0.18em] text-red-500">HRA OPERATIONS</p><h1 className="mt-1 text-2xl font-bold">{t("Operations", "管理后台", "จัดการระบบ")}</h1><p className="mt-1 text-xs text-[var(--msa-text-muted)]">{t("V2 service, room and card effect status.", "查看 V2 服务、房间和卡效状态。", "สถานะบริการ V2 ห้องและเอฟเฟกต์การ์ด")}</p></div><Link to="/battle" className="rounded-lg border border-[var(--msa-border)] bg-white px-4 py-2 text-xs">← {t("Lobby", "返回对战大厅", "ล็อบบี้")}</Link></header>

        {!overview && localToken ? <p role="status" className="p-6 text-center">{error??t("Loading…","加载中…","กำลังโหลด…")}</p> : <form onSubmit={login} className="mx-auto mt-16 max-w-sm rounded-xl border border-[var(--msa-border)] bg-[var(--msa-surface)] p-6 shadow-sm"><h2 className="text-lg font-bold">{t("Admin sign-in", "管理员登录", "เข้าสู่ระบบผู้ดูแล")}</h2><p className="mt-1 text-xs text-[var(--msa-text-muted)]">{t("This app does not store your password.", "前端不会保存密码。", "แอปนี้ไม่บันทึกรหัสผ่านของคุณ")}</p><label className="mt-5 block text-xs text-[var(--msa-text-muted)]">{t("Name", "名称", "ชื่อ")}<input value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" className="mt-1 w-full rounded-lg border border-[var(--msa-border-strong)] bg-[var(--msa-bg)] px-3 py-2 text-sm" /></label><label className="mt-3 block text-xs text-[var(--msa-text-muted)]">{t("Password", "密码", "รหัสผ่าน")}<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" className="mt-1 w-full rounded-lg border border-[var(--msa-border-strong)] bg-[var(--msa-bg)] px-3 py-2 text-sm" /></label><button disabled={loading || !username || !password} className="mt-5 w-full rounded-lg bg-red-600 py-2.5 text-sm font-bold text-white disabled:opacity-40">{loading ? t("Checking…", "正在验证…", "กำลังตรวจสอบ…") : t("Sign in", "登录后台", "เข้าสู่ระบบ")}</button>{error && <p className="mt-3 rounded bg-red-50 p-2 text-xs text-red-700">{error}</p>}</form>}
      </div>
    </div>
  );
}
