import { useLayoutEffect, useRef, useState } from "react";

const STAGE_WIDTH = 1440;
export const STAGE_HEIGHT = 900;
const WIDE_STAGE_HEIGHT = STAGE_HEIGHT + 64;
const MOBILE_STAGE_WIDTH = 510;
export const DETAIL_INSET_CSS_VAR = "--hero-rush-v2-detail-inset";

export function useBattleViewport(matchId: string, ownAction: boolean) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [wideWidth, setWideWidth] = useState(STAGE_WIDTH);
  const [compactViewport, setCompactViewport] = useState<boolean>();

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const update = () => {
      const { width, height } = (viewport.parentElement ?? viewport).getBoundingClientRect();
      const compact = width < 1024 || height < 610;
      const nextScale = compact
        ? Math.max(0.62, Math.min(1.14, width / MOBILE_STAGE_WIDTH, (height - 96) / STAGE_HEIGHT))
        : Math.min(width / STAGE_WIDTH, height / WIDE_STAGE_HEIGHT);
      const fittedWidth = compact ? STAGE_WIDTH : Math.min(1800, width / nextScale);
      const stageLeft = compact ? 8 : Math.max(0, (width - fittedWidth * nextScale) / 2);
      const detailRight = stageLeft + 252 * nextScale;
      setWideWidth(fittedWidth);
      setCompactViewport(compact);
      setScale(nextScale);
      document.documentElement.style.setProperty(DETAIL_INSET_CSS_VAR, compact ? "0px" : `${Math.round(detailRight)}px`);
    };
    const observer = new ResizeObserver(update);
    observer.observe(viewport.parentElement ?? viewport);
    update();
    return () => {
      observer.disconnect();
      document.documentElement.style.removeProperty(DETAIL_INSET_CSS_VAR);
    };
  }, []);

  const anchorHand = compactViewport && ownAction;
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const left = compactViewport ? (viewport.scrollWidth - viewport.clientWidth) / 2 : 0;
    const maxScroll = () => Math.max(0, viewport.scrollHeight - viewport.clientHeight);
    let previousBottom = maxScroll();
    viewport.scrollTo({ top: anchorHand ? previousBottom : 0, left });
    if (window.scrollX !== 0 || window.scrollY !== 0) window.scrollTo({ top: 0, left: 0 });
    if (!anchorHand) return;
    // A wrapping toolbar or device rotation can hide the entire bottom hand.
    // Follow the bottom only when the player hasn't scrolled up to inspect the board.
    const observer = new ResizeObserver(() => {
      const bottom = maxScroll();
      if (viewport.scrollTop >= previousBottom - 1) viewport.scrollTop = bottom;
      previousBottom = bottom;
    });
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [compactViewport, scale, matchId, anchorHand]);

  const stageWidth = compactViewport ? MOBILE_STAGE_WIDTH : wideWidth;
  return { stageHeight: compactViewport ? STAGE_HEIGHT : WIDE_STAGE_HEIGHT, viewportRef, compactViewport: compactViewport ?? false, measured: compactViewport !== undefined, scale, stageWidth };
}
