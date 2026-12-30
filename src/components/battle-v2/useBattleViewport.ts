import { useLayoutEffect, useRef, useState } from "react";

const STAGE_WIDTH = 1440;
export const STAGE_HEIGHT = 900;
const WIDE_STAGE_HEIGHT = STAGE_HEIGHT + 64;
const MOBILE_STAGE_WIDTH = 510;
export const DETAIL_INSET_CSS_VAR = "--hero-rush-v2-detail-inset";

// Two fixed 430-unit sides and a 34-unit phase rail. HUD never participates in fit.
const MOBILE_STAGE_HEIGHT = 430 * 2 + 34;
const LANDSCAPE_HEIGHT = 222 * 2 + 34;
const LANDSCAPE_WIDTH = 1080;
const TOUCH_CHROME = 48 + 86;
export function useBattleViewport(matchId: string, bottomHand: boolean) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [stageWidth, setStageWidth] = useState(STAGE_WIDTH);
  const [landscape, setLandscape] = useState(false);
  const [compactViewport, setCompactViewport] = useState<boolean>();

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const update = () => {
      const { width, height } = (viewport.parentElement ?? viewport).getBoundingClientRect();
      const compact = width < 1024 || height < 610;
      const available = height - TOUCH_CHROME;
      const horizontal = compact && height < 610 && width >= 530 && width > available * 1.65;
      const minWidth = horizontal ? LANDSCAPE_WIDTH : MOBILE_STAGE_WIDTH;
      const stageHeight = horizontal ? LANDSCAPE_HEIGHT : MOBILE_STAGE_HEIGHT;
      const nextScale = compact
        ? Math.max(horizontal ? 0.45 : 0.48, Math.min(1.14, width / minWidth, available / stageHeight))
        : Math.min(width / STAGE_WIDTH, height / WIDE_STAGE_HEIGHT);
      // Extra width goes to lanes and hand slots, never stretch a card.
      const fittedWidth = compact
        ? Math.max(minWidth, Math.min(horizontal ? 1480 : 720, width / nextScale))
        : Math.min(1800, width / nextScale);
      setLandscape(horizontal);
      const stageLeft = compact ? 8 : Math.max(0, (width - fittedWidth * nextScale) / 2);
      const detailRight = stageLeft + 252 * nextScale;
      setStageWidth(fittedWidth);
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

  // Keep a manual scroll position through phase and selection changes. Only
  // reposition on entering a room or rotating the device.
  const initialBottom=useRef(bottomHand);
  initialBottom.current=bottomHand;
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const left = compactViewport ? (viewport.scrollWidth - viewport.clientWidth) / 2 : 0;
    viewport.scrollTo({ top: compactViewport && initialBottom.current ? viewport.scrollHeight : 0, left });
  }, [compactViewport, landscape, scale, matchId]);

  const stageHeight = landscape ? LANDSCAPE_HEIGHT : compactViewport ? MOBILE_STAGE_HEIGHT : WIDE_STAGE_HEIGHT;
  return { stageHeight, landscape, viewportRef, compactViewport: compactViewport ?? false, measured: compactViewport !== undefined, scale, stageWidth };
}
