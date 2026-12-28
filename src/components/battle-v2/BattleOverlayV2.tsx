import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

// Match the visual stack. A desktop hover preview should never swallow Escape
// intended for a dialog. Compact details are an explicit, higher layer.
const priority = { preview: 0, log: 1, decision: 2, zone: 3, detail: 4, result: 5 };
type Layer = keyof typeof priority;
type Entry = { layer: Layer; handle: (event: KeyboardEvent) => void };
const layers: Entry[] = [];

function handleKey(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || (event.key !== "Escape" && event.key !== "Tab")) return;
  const top = layers.reduce<Entry | undefined>((best, next) =>
    !best || priority[next.layer] >= priority[best.layer] ? next : best, undefined);
  top?.handle(event);
}

export function useBattleOverlay<T extends HTMLElement>(layer: Layer, active: boolean, dismiss: () => void, modal = true) {
  const ref = useRef<T>(null);
  const close = useRef(dismiss);
  useEffect(() => { close.current = dismiss; }, [dismiss]);
  useEffect(() => {
    if (!active) return;
    const panel = ref.current;
    const previous = document.activeElement;
    const entry: Entry = { layer, handle(event) {
      if (event.key === "Escape") {
        event.preventDefault();
        if (!event.repeat) close.current();
        return;
      }
      // Payment and mixed choices must leave the board keyboard-accessible.
      if (!modal || !panel) return;
      const controls = Array.from(panel.querySelectorAll<HTMLElement>(
        'button:enabled, a[href], input:enabled, select:enabled, textarea:enabled, [tabindex="0"]'
      )).filter(el => el.getClientRects().length);
      const current = controls.indexOf(document.activeElement as HTMLElement);
      if (current < 0 || (event.shiftKey ? current === 0 : current === controls.length - 1)) {
        event.preventDefault();
        (event.shiftKey ? controls[controls.length - 1] : controls[0])?.focus();
      }
    } };
    layers.push(entry);
    if (layers.length === 1) document.addEventListener("keydown", handleKey);
    if (modal && panel && !panel.contains(previous)) panel.focus({ preventScroll: true });
    return () => {
      layers.splice(layers.indexOf(entry), 1);
      if (!layers.length) document.removeEventListener("keydown", handleKey);
      if (modal && previous instanceof HTMLElement && previous.isConnected &&
          (document.activeElement === document.body || panel?.contains(document.activeElement))) {
        previous.focus({ preventScroll: true });
      }
    };
  }, [active, layer, modal]);
  return ref;
}

// Minimizing never answers a decision. Draft ownership stays with its keyed
// parent. A replacement decision gets a fresh panel even with the same title.
export function useDecisionOverlay(resume: string, boardInteractive = false, enabled = true) {
  const [minimized, setMinimized] = useState(false);
  const minimize = () => setMinimized(true);
  const ref = useBattleOverlay<HTMLDivElement>("decision", enabled && !minimized, minimize, !boardInteractive);
  const restore = enabled && minimized && createPortal(
    <button autoFocus type="button" onClick={() => setMinimized(false)}
      className="fixed bottom-4 right-4 z-[125] min-h-10 rounded-lg bg-[#d73723] px-4 text-[13px] font-semibold text-white shadow-md hover:bg-[#b72b1a]"
      data-ui-contract="hero-rush-v2-restore-decision">
      {resume}
    </button>, document.body,
  );
  return { ref, minimize, restore };
}
