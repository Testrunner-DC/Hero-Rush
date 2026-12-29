import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useLocale } from "../i18n/locale";
import { getAccessToken } from "../services/authService";
import { battleV2HttpOrigin } from "../transport/http/battleV2Http";

export function RecoveryForm({ issue = false }: {issue?:boolean}) {
  const { t } = useLocale();
  const { pathname, search, hash, state } = useLocation();
  const navigate = useNavigate();
  const [token,setToken] = useState(() => !issue && typeof window !== "undefined"
    ? new URLSearchParams(window.location.hash.slice(1)).get("recover") ?? "" : "");
  const [open,toggle] = useState(!!token);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [result,setResult] = useState("");
  useEffect(()=>{
    if (issue || !hash.startsWith("#recover=")) return;
    const params = new URLSearchParams(search);
    params.set("login", "recovery");
    navigate({ pathname, search: params.toString(), hash: "" }, { replace: true, state });
  }, [hash, issue, navigate, pathname, search, state]);
  const heading = issue ? t("Create recovery link","生成恢复链接","สร้างลิงก์กู้คืน")
    : t("Forgot username or password?","忘记用户名或密码？","ลืมชื่อผู้ใช้หรือรหัสผ่าน?");
  return <div className="my-3 text-xs leading-relaxed text-stone-600">
    <button type="button" aria-expanded={open} className="font-semibold text-red-700" onClick={()=>toggle(!open)}>{heading}</button>
    {open && <form className="mt-2 grid gap-2 rounded-lg bg-stone-50 p-3" onSubmit={async e=>{
      e.preventDefault();
      if (busy) return;
      const form = e.currentTarget;
      const data = new FormData(form);
      const password = String(data.get("password"));
      setError("");
      if (!issue && password !== data.get("repeat")) return setError(t("Passwords differ","两次密码不一致","รหัสผ่านไม่ตรงกัน"));
      setBusy(true);
      try {
        const auth = issue ? await getAccessToken() : undefined;
        const response = await fetch(battleV2HttpOrigin()+"/api/recovery/"+(issue?"issue":"reset"),{
          method:"POST",redirect:"error",headers:{"Content-Type":"application/json",...(auth?{Authorization:"Bearer "+auth}:{})},
          body:JSON.stringify({password,token:token.trim()})
        });
        const body = await response.json();
        if (!response.ok) throw Error(body.error);
        form.reset(); setToken("");
        setResult(issue ? location.origin+"/?login=1#recover="+body.token : body.username);
      } catch (reason) { setError(reason instanceof Error ? reason.message : "请求未完成"); }
      finally {setBusy(false);}
    }}>
      {result ? issue ? <>
        <strong>{t("Save privately. Anyone with this link can reset your password.","请私下保存，持有此链接即可重设密码。","โปรดเก็บเป็นความลับ ผู้มีลิงก์นี้รีเซ็ตรหัสผ่านได้")}</strong>
        <textarea readOnly rows={3} className="rounded border p-2" value={result} onFocus={e=>e.target.select()}/>
      </> : <p role="status">{t("Password reset. Sign in as ","密码已重设，请用此用户名登录：","ตั้งรหัสผ่านแล้ว เข้าสู่ระบบด้วย ")}<b>{result}</b></p> : <>
        {issue ? <p>{t("Valid for 90 days, once. Replaces your previous link.","有效期 90 天，仅可使用一次。生成新链接会使旧链接失效。","ใช้ได้ครั้งเดียวภายใน 90 วัน แทนที่ลิงก์เดิม")}</p>
          : <label>{t("Paste your saved recovery link or code.","粘贴之前在个人页保存的恢复链接或凭证。","วางลิงก์หรือรหัสที่บันทึกจากโปรไฟล์")}
            <input type="password" autoComplete="off" className="auth-input" required value={token}
              onChange={e=>setToken(e.target.value.split("#recover=").pop()??"")}/></label>}
        <label>{issue?t("Current password","当前密码","รหัสผ่านปัจจุบัน"):t("New password (10–128 characters)","新密码（10–128 位）","รหัสผ่านใหม่ (10–128 ตัว)")}
          <input name="password" type="password" required minLength={issue?1:10} maxLength={issue?1024:128} autoComplete={issue?"current-password":"new-password"} className="auth-input"/></label>
        {!issue && <label>{t("Repeat password","重复新密码","ยืนยันรหัสผ่าน")}<input className="auth-input" type="password" name="repeat" required autoComplete="new-password"/></label>}
        {error && <p role="alert" className="text-red-700">{error}</p>}
        <button disabled={busy} className="auth-btn">{busy?"…":issue?heading:t("Reset password","重设密码","รีเซ็ตรหัสผ่าน")}</button>
      </>}
    </form>}
  </div>;
}
