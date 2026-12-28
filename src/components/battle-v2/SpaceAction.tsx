import { useEffect, useRef, type ReactNode } from "react";
import { useLocale } from "../../i18n/locale";

export default function SpaceAction({ onClick, className, disabled, children, contract }: {
  onClick: () => void; disabled: boolean; className: string; children: ReactNode; contract?: string;
}) {
  const { t } = useLocale();
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (disabled) return;
    const onSpace = (event: KeyboardEvent) => {
      const button = ref.current;
      if (!button || !button.isConnected || button.disabled || event.defaultPrevented || event.isComposing ||
        event.key !== " " || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
        document.hidden || document.querySelector('[role="dialog"],[aria-modal=true],[data-drag-card]')) return;
      const target = event.target;
      if (target instanceof HTMLElement && target !== button) {
        if (target.isContentEditable || target.closest("a,input,textarea,select,summary,[role=textbox]")) return;
        // An attack leaves the card or the breach button focused. Space now
        // belongs to the new priority window, not to the previous target.
        const control = target.closest("button,[role=button]");
        if (control && !control.matches(".hra-pitch [data-card-id], .hra-pitch [data-zone] > button")) return;
      }
      event.preventDefault();
      if (!event.repeat) button.click();
    };
    document.addEventListener("keydown", onSpace);
    return () => document.removeEventListener("keydown", onSpace);
  }, [disabled]);
  return <button type="button" ref={ref} disabled={disabled} aria-keyshortcuts="Space"
    className={className} data-ui-contract={contract} onClick={onClick}>
    {children} <kbd aria-hidden="true" className="hra-space-hint">{t("Space", "空格", "เว้นวรรค")}</kbd>
  </button>;
}
