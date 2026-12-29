import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { BattleViewV2 } from "@hero-rush/game-core";
import { useLocale } from "../../i18n/locale";
import "./turnStartNotice.css";

export default function TurnStartNotice({ view, neutral, deferred, facingSeat }: {
  view: BattleViewV2; neutral: boolean; deferred: boolean; facingSeat: BattleViewV2["viewer"];
}) {
  const { t } = useLocale();
  const previous = useRef(view);
  const [notice, setNotice] = useState<{ turn: number; seat: BattleViewV2["activePlayer"] }>();
  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = view;
    if (before.matchId !== view.matchId || view.revision < before.revision || view.status !== "playing" || view.turnNumber < before.turnNumber) {
      setNotice(undefined);
    } else if (view.revision > before.revision && (before.status === "setup" || view.turnNumber === before.turnNumber + 1)) {
      setNotice({ turn: view.turnNumber, seat: view.activePlayer });
    }
  }, [view]);
  useEffect(() => {
    if (!notice || deferred) return;
    const timer = window.setTimeout(() => setNotice(undefined), 1400);
    return () => window.clearTimeout(timer);
  }, [notice, deferred]);

  const own = notice?.seat === facingSeat;
  return <div className="hra-turn-notices" role="status" aria-atomic="true">
    {notice && !deferred && <div key={notice.turn} className="hra-turn-notice" data-turn={notice.turn} data-own={own}>
      <i aria-hidden="true"/><div><b>{neutral ? view.players[notice.seat].name : own ? t("Your turn", "你的回合", "ตาของคุณ") : t("Opponent's turn", "对方回合", "ตาของคู่แข่ง")}</b>
      <span>{t(`Turn ${notice.turn} begins`, `第 ${notice.turn} 回合开始`, `เริ่มเทิร์นที่ ${notice.turn}`)}</span></div><i aria-hidden="true"/>
    </div>}
  </div>;
}
