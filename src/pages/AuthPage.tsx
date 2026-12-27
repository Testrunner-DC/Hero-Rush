import { replayLocation, replayPath } from "../features/battle/presentation/replayLink";
import { useLocation, useNavigate } from 'react-router-dom';
import { AuthForm } from '../components/AuthModal';
import { useLocale } from '../i18n/locale';

export default function AuthPage() {
  const navigate = useNavigate();
  const hash = useLocation().state?.replayHash;
  const replay = typeof hash === "string" ? replayLocation(hash) : null;
  const { t } = useLocale();

  return (
    <div className="h-full flex flex-col items-center overflow-y-auto bg-[#fcfaf7] px-4 py-6">
      <div className="w-full max-w-sm my-auto">
        <div className="text-center mb-6">
          <img src="/logo.png" alt="" className="mx-auto w-20 h-20 rounded-2xl bg-[#be1b2a] p-2 object-contain" />
          <h1 className="mt-3 text-xl font-black text-stone-800">{t('HeroRushArena', '斗界竞技场', 'HeroRushArena')}</h1>
        </div>
        <div className="bg-white rounded-xl border border-stone-200 shadow-sm">
          <AuthForm onSuccess={() => navigate(replay ? replayPath(replay) : '/', { replace: true })} />
        </div>
      </div>
    </div>
  );
}
