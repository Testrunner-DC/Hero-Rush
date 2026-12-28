import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { useLocale } from "../../i18n/locale";
import { useDecisionOverlay } from "./BattleOverlayV2";
import "./decisionDock.css";

// Keep the decision alive when the layout swaps between rail and bottom bar.
export default function DecisionDock({ host, title, children }: {
  host?: HTMLElement | null;
  title: string;
  children: ReactNode;
}) {
  const { t } = useLocale();
  const { ref, restore, minimize } = useDecisionOverlay(t("Resume", "恢复", "กลับไป") + " · " + title, true);
  if (restore) return restore;
  const content = (
    <div ref={ref} role="region" aria-label={title} className="hra-decision-dock bg-white text-slate-900"
      data-ui-contract="hero-rush-v2-decision-dock">
      <header>
        <strong>{title}</strong>
        <button type="button" onClick={minimize} aria-label={t("Minimize", "最小化", "ย่อ")}>
          <svg aria-hidden="true" width="17" height="17" viewBox="0 0 20 20">
            <path d="m3 7 7 6 7-6" fill="none" stroke="currentColor" strokeWidth="2.4"/>
          </svg>
        </button>
      </header>
      <div className="hra-decision-body scrollbar-thin">{children}</div>
    </div>
  );
  return host === undefined ? content : host && createPortal(content, host);
}
