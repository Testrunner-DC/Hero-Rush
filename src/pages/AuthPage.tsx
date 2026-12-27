import "../design/workspace.css";
import { replayLocation, replayPath } from "../features/battle/presentation/replayLink";
import { useLocation, useNavigate } from 'react-router-dom';
import { AuthForm } from '../components/AuthModal';

export default function AuthPage() {
  const navigate = useNavigate();
  const hash = useLocation().state?.replayHash;
  const replay = typeof hash === "string" ? replayLocation(hash) : null;

  return (
    <div className="h-full flex flex-col items-center overflow-y-auto bg-[#fcfaf7] px-4 py-6">
      <div className="w-full max-w-sm my-auto">
        <div className="text-center mb-6">
          <h1 className="hra-signature"><img src="/hra.svg" width="240" height="105" className="mx-auto" alt="HeroRushArena" /></h1>
        </div>
        <div className="bg-white rounded-xl border border-stone-200 shadow-sm">
          <AuthForm onSuccess={() => navigate(replay ? replayPath(replay) : '/', { replace: true })} />
        </div>
      </div>
    </div>
  );
}
