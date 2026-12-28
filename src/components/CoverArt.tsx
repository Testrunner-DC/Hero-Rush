import { useLayoutEffect, useRef, useState } from "react";
import "./coverArt.css";
import CardImage from "./CardImage";

// One observer and pixel-density listener for all visible pages of covers.
const watchers = new Map<Element, () => void>();
let observer: ResizeObserver | undefined;
function refreshSizes() {
  watchers.forEach(measure => measure());
}

function watchSize(node: Element, measure: () => void) {
  if (!observer) {
    observer = new ResizeObserver(entries => {
      for (const entry of entries) watchers.get(entry.target)?.();
    });
    window.addEventListener("resize", refreshSizes);
  }
  watchers.set(node, measure);
  observer.observe(node);
  measure();
  return () => {
    watchers.delete(node);
    observer?.unobserve(node);
    if (!watchers.size) {
      observer?.disconnect();
      observer = undefined;
      window.removeEventListener("resize", refreshSizes);
    }
  };
}

// Measure the uncropped image, not the narrow visible slice. Wait for the
// first size so high-density devices don't also download the smaller print.
export default function CoverArt({ cardId, legacyUrl, alt, lazy = false }: {
  cardId: string; legacyUrl?: string; alt: string; lazy?: boolean;
}) {
  const frame = useRef<HTMLSpanElement>(null);
  const [intent, setIntent] = useState<"board" | "detail">();
  useLayoutEffect(() => {
    const node = frame.current;
    if (!node) return;
    return watchSize(node, () => setIntent(node.offsetWidth * window.devicePixelRatio > 480 ? "detail" : "board"));
  }, []);
  return <span ref={frame} className="hra-cover-slice">
    {intent ? <CardImage cardId={cardId} legacyUrl={legacyUrl} alt={alt} draggable={false} intent={intent}
      loading={lazy ? "lazy" : "eager"} className="block w-full" /> : <img alt={alt} data-face-pending="" className="invisible" />}
  </span>;
}
