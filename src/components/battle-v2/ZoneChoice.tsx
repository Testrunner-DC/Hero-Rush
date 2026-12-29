import { createPortal } from "react-dom";
import { useState, type ReactNode } from "react";
import { useLocale } from "../../i18n/locale";
import { useBattleOverlay } from "./BattleOverlayV2";
import "./zoneChoice.css";

// The draft belongs to BattleScreen. Switching to a field target must not
// submit, reset the draft, or leave a modal backdrop over the board.
export default function ZoneChoice({ title, children, actions, guide, count, boardStep, mixed, inline, showDetail }: {
  title: string; children: ReactNode; actions: ReactNode; guide: ReactNode; count: string;
  showDetail?: () => void; boardStep: boolean; mixed: boolean; inline: (el: React.ReactElement) => React.ReactNode;
}) {
  const { t } = useLocale();
  const [mode, setMode] = useState<"board" | "picker" | "auto">("auto");
  const folded = mode === "board" || (mode === "auto" && boardStep);
  const minimize = () => setMode("board");
  const ref = useBattleOverlay<HTMLDivElement>("decision", !folded, minimize);
  if (folded) return inline(<div className="hra-zone-return">
    <button type="button" data-ui-contract="hero-rush-v2-restore-decision" onClick={() => setMode("picker")}>
      {t("Resume","恢复","กลับไป")} · {title}　{count}
    </button>
    {mixed && <>{guide}{actions}</>}
  </div>);
  return createPortal(<div data-ui-contract="hero-rush-v2-decision-modal" className="hra-zone-shade" onClick={e => { if (e.target === e.currentTarget) minimize(); }}>
    <div ref={ref} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className="hra-zone-choice">
      <header>
        <strong>{title}</strong>
        <span aria-live="polite">{count}</span>
        {showDetail && <button type="button" onClick={showDetail}>{t("Card details","查看卡牌","ดูการ์ด")}</button>}
        <button type="button" onClick={minimize}>
          {mixed ? t("View board", "查看战场", "ดูสนาม") : t("Minimize","最小化","ย่อ")}　−
        </button>
      </header>
      <div className="hra-zone-body scrollbar-thin" onClick={e => {
        if ((e.target as Element).closest("[data-effect-choice-zone]")) setMode("auto");
      }}>{children}</div>
      {actions}
    </div>
  </div>,document.body);
}
