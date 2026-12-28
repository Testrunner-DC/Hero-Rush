import { useState } from "react";
import type { BattleDeckOptionV2 } from "../../battle-v2/decksV2";
import type { OnlineSessionStateV2 } from "../../battle-v2/onlineBattleV2Session";
import { battleLabel } from "../../i18n/battle";
import { useLocale } from "../../i18n/locale";

interface Props {
  status: NonNullable<OnlineSessionStateV2["rematch"]>;
  decks: BattleDeckOptionV2[];
  pending: boolean;
  error: string | null;
  onReady: (selection?: { deck: string[]; rushDeck: string[] }) => void;
}

export default function RematchControlsV2({ status, decks, pending, error, onReady }: Props) {
  const { t } = useLocale();
  const [id, setId] = useState("");
  const deck = decks.find(option => option.id === id && !option.problem);
  if (status === "closed") {
    return <p role="status" className="py-2 text-sm text-slate-500">{error ?? t("Rematch unavailable", "再战邀请已失效", "ไม่สามารถเล่นซ้ำได้")}</p>;
  }
  const waiting = status === "waiting";
  const invited = status === "invited";
  return (
    <div className="grid min-w-0 gap-2 py-1">
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {invited && <p role="status" className="text-sm font-medium">{t("Your opponent wants a rematch", "对方邀请你再战", "คู่แข่งชวนเล่นอีกครั้ง")}</p>}
      <select value={id} disabled={pending || waiting} onChange={event => setId(event.target.value)}
        aria-label={t("Rematch deck", "再战卡组", "เด็คสำหรับเล่นอีกครั้ง")}
        className="min-h-11 w-full min-w-0 truncate rounded-md border border-slate-200 bg-white px-3 text-sm">
        <option value="">{t("Use last deck", "沿用上局卡组", "ใช้เด็คเดิม")}</option>
        {decks.filter(option => !option.problem).map(option => (
          <option key={option.id} value={option.id}>{option.source === "mine"
            ? option.name + t(" · Mine", " · 我的", " · ของฉัน")
            : battleLabel(option.name, t) + t(" · Starter", " · 预组", " · เด็คเริ่มต้น")}</option>
        ))}
      </select>
      <button type="button" disabled={pending || waiting || (!!id && !deck)}
        onClick={() => onReady(deck ? { deck: deck.mainDeck, rushDeck: deck.rushDeck } : undefined)}
        className="min-h-11 rounded-md bg-[#d83c30] px-4 text-sm font-semibold text-white hover:bg-[#bd3027] disabled:opacity-60">
        {waiting ? t("Waiting for opponent", "等待对方确认", "รอคู่แข่งยืนยัน")
          : invited ? t("Accept rematch", "接受再战", "ตอบรับคำท้า")
          : t("Rematch", "再来一局", "เล่นอีกครั้ง")}
      </button>
    </div>
  );
}
