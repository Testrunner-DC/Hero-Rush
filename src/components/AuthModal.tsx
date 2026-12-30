import { registrationProblem } from '../utils/authIdentifier';
import { RecoveryForm } from "./RecoveryForm";
import "../design/workspace.css";
import { useEffect, useId, useRef, useState } from 'react';
import { useAuth } from '../hooks/useAuth';
import { useLocale } from '../i18n/locale';
import { Link } from 'react-router-dom';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  recovery?: boolean;
}

type Translate = ReturnType<typeof useLocale>['t'];

function authError(message: string, t: Translate) {
  if (message === 'usernameLength') return t('Use 3–16 characters.', '账号名长度为 3–16 位。', 'ใช้ 3–16 ตัวอักษร');
  if (message === 'usernameFormat') return t('Start with A–Z. Use letters and digits, separated only by single _ or -.', '以英文字母开头，只用英文字母和数字，中间可用单个 _ 或 - 分隔。', 'เริ่มด้วย A–Z ใช้ตัวอักษรอังกฤษและตัวเลข คั่นด้วย _ หรือ - ทีละตัว');
  if (message === 'usernameReserved') return t('Reserved name. Choose another.', '这是系统保留名，请换一个。', 'ชื่อนี้สงวนไว้ โปรดใช้ชื่ออื่น');
  if (message === 'missingCredentials') {
    return t('Enter your username and password.', '请填写用户名和密码。', 'กรุณากรอกชื่อผู้ใช้และรหัสผ่าน');
  }
  if (message === 'missingNickname') {
    return t('Enter your nickname.', '请填写昵称。', 'กรุณากรอกชื่อเล่น');
  }
  if (message.startsWith('用户名需为')) {
    return t(
      'Use 3–24 letters (A–Z), numbers, underscores or hyphens. Start with a letter or number.',
      message,
      'ใช้ตัวอักษรภาษาอังกฤษ ตัวเลข ขีดล่าง หรือขีดกลาง 3–24 ตัว โดยขึ้นต้นด้วยตัวอักษรหรือตัวเลข',
    );
  }
  if (/invalid login credentials/i.test(message)) {
    return t('Incorrect username or password.', '用户名或密码有误。', 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
  }
  if (/user already registered/i.test(message)) {
    return t('That account already exists.', '此账号已注册。', 'บัญชีนี้ลงทะเบียนแล้ว');
  }
  if (/email not confirmed/i.test(message)) {
    return t('Confirm your email before signing in.', '请先验证邮箱再登录。', 'กรุณายืนยันอีเมลก่อนเข้าสู่ระบบ');
  }
  if (/password should be at least 6 characters/i.test(message)) {
    return t('Use at least 6 characters for your password.', '密码至少需要 6 个字符。', 'รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร');
  }
  if (/failed to fetch|network error|network request failed|load failed/i.test(message)) {
    return t('Cannot reach the account service. Try again later.', '无法连接账号服务，请稍后再试。', 'เชื่อมต่อบริการบัญชีไม่ได้ โปรดลองอีกครั้งภายหลัง');
  }
  return message;
}

function AuthForm({ onSuccess, onClose, recovery }: { onSuccess: () => void; onClose: () => void; recovery: boolean }) {
  const { signIn, signUp, enterPreview } = useAuth();
  const { t } = useLocale();
  const id = useId();
  const [register, setRegister] = useState(false);
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [nickname, setNickname] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [recoveryLink] = useState(recovery);

  const problem = register && identifier ? registrationProblem(identifier) : null;
  const action = register ? t('Sign up', '注册', 'สมัครสมาชิก') : t('Sign in', '登录', 'เข้าสู่ระบบ');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!identifier.trim() || !password.trim()) {
      setError('missingCredentials');
      return;
    }
    if (problem) return;
    if (register && !nickname.trim()) {
      setError('missingNickname');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const result = register
        ? await signUp(identifier, password, nickname.trim())
        : await signIn(identifier.trim(), password);
      if (result.error) setError(result.error.message);
      else onSuccess();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Network error');
    } finally {
      setSubmitting(false);
    }
  }

  if (import.meta.env.DEV && enterPreview && !recoveryLink) {
    const enter = async (player: "preview" | "rival") => {
      setError(null);
      setSubmitting(true);
      try {
        const result = await enterPreview(player);
        if (result.error) setError(result.error.message);
        else onSuccess();
      } catch (reason) { setError(String(reason)); }
      finally { setSubmitting(false); }
    };
    return <div className="grid gap-3 p-5 text-stone-800">
      <h2 className="text-lg font-bold">{t("Local preview", "本机体验", "ทดลองบนเครื่องนี้")}</h2>
      <p className="text-sm">{t("No registration. Preview account data resets when the server restarts.",
        "无需注册。体验账号的数据会在本机预览服务重启后清空。", "ไม่ต้องสมัคร ข้อมูลบัญชีทดลองจะถูกล้างเมื่อรีสตาร์ตเซิร์ฟเวอร์")}</p>
      {(["preview", "rival"] as const).map((player, i) => <button key={player} type="button" data-preview-login={player}
        disabled={submitting} className="rounded bg-slate-900 px-4 py-3 font-bold text-white" onClick={() => void enter(player)}>
        {i ? t("Play as Rival", "以对手身份体验 · Rival", "เล่นเป็นคู่แข่ง · Rival")
          : t("Play as Admin", "进入体验账号 · Admin", "เล่นเป็น Admin")}
      </button>)}
      {error && <p role="alert">{authError(error,t)}</p>}
      <Link className="rounded border border-slate-400 px-4 py-3 text-center font-bold" to="/admin" replace>
        {t("Local admin sign-in", "登录本地管理后台", "เข้าสู่ระบบผู้ดูแลในเครื่อง")}
      </Link>
      <button type="button" onClick={onClose}>{t("Close", "关闭", "ปิด")}</button>
    </div>;
  }

  return (
    <>
        <div className="flex items-center justify-between px-5 py-4 border-b border-stone-100">
          <h2 className="text-base font-bold text-stone-800">{action}</h2>
          <button
            onClick={onClose}
            aria-label={t('Close', '关闭', 'ปิด')}
            className="w-7 h-7 rounded-full bg-stone-100 text-stone-500 hover:bg-stone-200 hover:text-stone-700"
          >
            ×
          </button>
        </div>
      <div className="p-5">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor={id + '-user'} className="block text-xs font-medium text-stone-600 mb-1">
              {t('Username', '用户名', 'ชื่อผู้ใช้')}
            </label>
            <input
              id={id + '-user'}
              type="text"
              value={identifier}
              onChange={(e) => { setIdentifier(e.target.value); setError(null); }}
              autoCapitalize="none" spellCheck={false}
              aria-invalid={!!problem} aria-describedby={register ? id + '-help' : undefined}
              placeholder={register ? 'Hero_01' : t('Enter username', '请输入账号名', 'กรอกชื่อผู้ใช้')}
              className="auth-input"
              autoComplete="username"
            />
            {register && <div id={id + '-help'} className="mt-1 text-xs leading-relaxed" aria-live="polite">
              {t('3–16 characters · case insensitive', '3–16 位 · 不区分大小写', '3–16 ตัว · ไม่แยกตัวพิมพ์ใหญ่เล็ก')}
              <div className={problem ? 'text-red-500' : ''}>{authError(problem ?? 'usernameFormat', t)}</div>
            </div>}
          </div>

          <div>
            <label htmlFor={id + '-password'} className="block text-xs font-medium text-stone-600 mb-1">
              {t('Password', '密码', 'รหัสผ่าน')}
            </label>
            <input
              id={id + '-password'}
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={t('At least 6 characters', '至少 6 位密码', 'อย่างน้อย 6 ตัวอักษร')}
              className="auth-input"
              autoComplete={register ? 'new-password' : 'current-password'}
            />
          </div>

          {register && (
            <div>
              <label htmlFor={id + '-nickname'} className="block text-xs font-medium text-stone-600 mb-1">
                {t('Nickname', '昵称', 'ชื่อเล่น')}
              </label>
              <input
                id={id + '-nickname'}
                type="text"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder={t('Your in-game name', '你的游戏昵称', 'ชื่อที่ใช้ในเกม')}
                className="auth-input"
                maxLength={30}
              />
            </div>
          )}

          {error && (
            <p role="alert" className="bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-xs text-red-600">
              {authError(error, t)}
            </p>
          )}

          {register && <p className="text-xs leading-5 text-stone-600">
            {t("Before signing up, read: ", "注册前请阅读：", "ก่อนสมัคร โปรดอ่าน ")}
            <a className="underline" target="_blank" rel="noopener noreferrer" href="/terms">{t("Terms of Service","服务条款","ข้อกำหนดการใช้บริการ")}</a>
            {" · "}
            <a className="underline" target="_blank" rel="noopener noreferrer" href="/privacy">{t("Privacy Policy","隐私政策","นโยบายความเป็นส่วนตัว")}</a>
          </p>}
          <button type="submit" disabled={submitting || !!problem} className="auth-btn">
            {submitting ? t('Please wait…', '处理中…', 'โปรดรอสักครู่…') : action}
          </button>
        </form>
        {!register && <RecoveryForm />}

        <div className="mt-4 text-center">
          <button
            onClick={() => { setRegister(!register); setError(null); }}
            className="text-xs text-stone-500 hover:text-msa-600 transition"
          >
            {register
              ? t('Already have an account? Sign in →', '已有账号？去登录 →', 'มีบัญชีแล้ว? เข้าสู่ระบบ →')
              : t('New here? Sign up →', '还没有账号？去注册 →', 'ยังไม่มีบัญชี? สมัครสมาชิก →')}
          </button>
        </div>
      </div>
    </>
  );
}

export default function AuthModal({ open, onClose, onSuccess = onClose, recovery = false }: AuthModalProps) {
  const { t } = useLocale();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (open) element?.showModal();
    return () => element?.close();
  }, [open]);
  if (!open) return null;
  return (
    <dialog ref={dialog} aria-label={t('Account', '账号', 'บัญชี')}
      className="m-auto w-[min(92vw,24rem)] max-h-[92dvh] overflow-y-auto rounded-xl border border-stone-200 bg-white text-stone-900 shadow-xl backdrop:bg-black/50"
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      <div><AuthForm onSuccess={onSuccess} onClose={onClose} recovery={recovery} /></div>
    </dialog>
  );
}
