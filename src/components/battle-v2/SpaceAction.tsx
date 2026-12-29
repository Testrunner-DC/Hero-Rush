import { useEffect, useRef, type ReactNode } from "react";
import { useLocale } from "../../i18n/locale";

export default function SpaceAction({ onClick, className, disabled, children, contract, label, confirmEffect, shortcut = true }: {
  onClick: () => void; disabled: boolean; className: string; children: ReactNode; shortcut?: boolean; confirmEffect?: boolean; contract?: string; label?: string;
}) {
  const { t } = useLocale();
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!shortcut) return;
    if (disabled && !ref.current?.closest('[data-payment-tray]')) return;
    const onSpace = (event: KeyboardEvent) => {
      const button = ref.current;
      if (!button || !button.isConnected || event.defaultPrevented || event.isComposing ||
        event.key !== " " || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
        document.hidden || document.querySelector("[data-drag-card]")) return;
      const dialog = button.closest('[role="dialog"]');
      if ([...document.querySelectorAll('[role="dialog"],[aria-modal=true],dialog[open]')]
        .some(el => el !== dialog && !el.contains(button))) return;
      const target = event.target;
      if (target instanceof HTMLElement && target !== button) {
        if (target.isContentEditable || target.closest("a,input,textarea,select,summary,[role=textbox]")) return;
        // An attack leaves the card or the breach button focused. Space now
        // belongs to the new priority window, not to the previous target.
        const control = target.closest("button,[role=button]");
        if (control && !control.matches(".hra-pitch [data-card-id], .hra-pitch [data-zone] > button, .hra-opening-cards button, [data-effect-choice-zone], [data-placement], [data-effect-option], [data-cost-remove]")) return;
      }
      event.preventDefault();
      if (!button.disabled && !event.repeat) button.click();
    };
    document.addEventListener("keydown", onSpace);
    return () => document.removeEventListener("keydown", onSpace);
  }, [disabled, shortcut]);
  return <button type="button" ref={ref} aria-label={label} disabled={disabled} aria-keyshortcuts={shortcut ? "Space" : undefined}
    className={className} data-confirm-effect={confirmEffect || undefined} data-ui-contract={contract} onClick={onClick}>
    {children} {shortcut && <kbd aria-hidden="true" className="hra-space-hint">{t("Space", "空格", "เว้นวรรค")}</kbd>}
  </button>;
}
