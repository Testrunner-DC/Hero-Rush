import { useId, useState } from 'react';
import { useAuth } from '../hooks/useAuth';
import { useLocale } from '../i18n/locale';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
}

type Translate = ReturnType<typeof useLocale>['t'];

function authError(message: string, t: Translate) {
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

// Keep validation, translation and submission identical on /login and in the deck plaza.
export function AuthForm({ onSuccess, onClose }: { onSuccess: () => void; onClose?: () => void }) {
  const { signIn, signUp, enterPreview } = useAuth();
  const { t } = useLocale();
  const id = useId();
  const [register, setRegister] = useState(false);
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [nickname, setNickname] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const action = register ? t('Sign up', '注册', 'สมัครสมาชิก') : t('Sign in', '登录', 'เข้าสู่ระบบ');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!identifier.trim() || !password.trim()) {
      setError('missingCredentials');
      return;
    }
    if (register && !nickname.trim()) {
      setError('missingNickname');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const result = register
        ? await signUp(identifier.trim(), password, nickname.trim())
        : await signIn(identifier.trim(), password);
      if (result.error) setError(result.error.message);
      else onSuccess();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Network error');
    } finally {
      setSubmitting(false);
    }
  }

  if (import.meta.env.DEV && enterPreview) {
    const enter = async (player: "preview" | "rival") => {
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
          : t("Play as Hero", "进入体验账号 · Hero", "เล่นเป็นฮีโร่ · Hero")}
      </button>)}
      {error && <p role="alert">{error}</p>}
      {onClose && <button type="button" onClick={onClose}>{t("Close", "关闭", "ปิด")}</button>}
    </div>;
  }

  return (
    <>
      {onClose ? (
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
      ) : (
        <h2 className="pt-5 text-center font-semibold text-stone-700">
          {register
            ? t('Create an account', '创建新账号', 'สร้างบัญชีใหม่')
            : t('Sign in to your account', '登录你的账号', 'เข้าสู่ระบบบัญชีของคุณ')}
        </h2>
      )}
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
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder={t('3–24 characters', '3–24 位用户名', '3–24 ตัวอักษร')}
              className="auth-input"
              autoComplete="username"
              maxLength={64}
            />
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

          <button type="submit" disabled={submitting} className="auth-btn">
            {submitting ? t('Please wait…', '处理中…', 'โปรดรอสักครู่…') : action}
          </button>
        </form>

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

export default function AuthModal({ open, onClose }: AuthModalProps) {
  const { t } = useLocale();
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div
        role="dialog" aria-modal="true" aria-label={t('Account', '账号', 'บัญชี')}
        className="relative z-10 w-full max-w-sm max-h-[95dvh] overflow-y-auto mx-4 bg-white rounded-xl border border-stone-200 shadow-xl animate-slideUp"
      >
        <AuthForm onSuccess={onClose} onClose={onClose} />
      </div>
    </div>
  );
}
