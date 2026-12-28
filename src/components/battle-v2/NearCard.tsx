import { useLayoutEffect, useRef, type ReactNode } from "react";

// Anchor to the rendered tile (including mirrored seats and stage scaling).
// Prefer the action strip under a hand. Never cover a valid drop target.
export function NearCard({ cardId, seat, children }: { cardId: string; seat: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const menu = ref.current!;
    const region = menu.parentElement!;
    const pitch = region.querySelector("main")!;
    const card = pitch.querySelector<HTMLElement>('[data-seat="' + seat + '"] [data-card-id="' + CSS.escape(cardId) + '"]');
    if (!card) return;
    const place = () => {
      const bounds = region.getBoundingClientRect();
      const tile = card.getBoundingClientRect();
      const scale = bounds.width / region.offsetWidth;
      if (!scale) return;
      const cx = (tile.left + tile.width / 2 - bounds.left) / scale;
      const cy = (tile.top + tile.height / 2 - bounds.top) / scale;
      const w = menu.offsetWidth, h = menu.offsetHeight;
      const maxX = region.offsetWidth - w - 4;
      const x = Math.max(4, Math.min(maxX, cx - w / 2));
      const y = cy - h / 2;
      const below = (tile.bottom - bounds.top) / scale + 6;
      const above = (tile.top - bounds.top) / scale - h - 6;
      const strip = region.offsetHeight - h - 4;
      const onHand = card.closest("[data-hand-edge]");
      const inset = Math.min(185, maxX / 2);
      const stripX = Math.max(inset, Math.min(maxX - inset, x));
      const spots = onHand ? [cy > region.offsetHeight / 2 ? [stripX, strip] : [x, below]] : [
        [cx + tile.width / scale / 2 + 8, y], [cx - tile.width / scale / 2 - w - 8, y], [x, below], [x, above],
      ];
      const avoid = [...pitch.querySelectorAll("[data-card-id], [data-slot=target], [data-zone=base] > button, .hra-phase-strip")]
        .map(node => node.getBoundingClientRect());
      const [left, top] = spots.find(([a,b]) => a >= 0 && a <= maxX && b >= 0 && b <= strip &&
        !avoid.some(rect => rect.right > bounds.left + a * scale && rect.left < bounds.left + (a + w) * scale &&
          rect.bottom > bounds.top + b * scale && rect.top < bounds.top + (b + h) * scale)) ?? [stripX,strip];
      menu.style.left = left + "px";
      menu.style.top = top + "px";
    };
    const resize = new ResizeObserver(place);
    resize.observe(region);
    resize.observe(menu);
    place();
    return () => resize.disconnect();
  }, [cardId, seat]);
  return <div className="hra-near" ref={ref}>{children}</div>;
}
