import { useLayoutEffect, useRef, type RefObject } from "react";
import { playCardSounds, stopCardSounds } from "../../features/battle/presentation/battleSound";
import { CARD_STAGGER_MS } from "../../features/battle/presentation/travelPlan";
import { delta, shuffle, trackMotion } from "../../features/battle/presentation/cardTravel";

export function useOpeningDeal(ref: RefObject<HTMLElement>, seat: number | undefined, motion: boolean, folded: boolean, skipCut = false, soundLevel = 0) {
  const played = useRef(false);
  const level = useRef(soundLevel);
  level.current = soundLevel;
  useLayoutEffect(() => {
    const root = ref.current;
    if (seat == null || !root || folded || played.current) return;
    let cleanup: (() => void) | undefined;
    // Measure after the stage has chosen its compact or desktop layout.
    let frame = 0;
    const begin = () => {
      if (document.hidden || played.current) return;
      const deck = root.closest(".hra-match")?.querySelector<HTMLImageElement>(`article[data-seat="${seat}"] [data-pile="deck"] img`);
      const cards = Array.from(root.querySelectorAll<HTMLElement>(".hra-opening-face"));
      const delays = cards.map((_,i) => (skipCut || !motion ? 0 : 570) + i * CARD_STAGGER_MS);
      if (level.current) void playCardSounds(delays, level.current, true);
      if (!motion || !deck?.animate) { played.current = true; return; }
      played.current = true;
      const origin = deck.getBoundingClientRect();
      const rects = cards.map(card => card.getBoundingClientRect());
      const lite = !!root.closest('[data-motion-quality="lite"]');
      const deals = cards.flatMap((card, i) => {
        const delay = delays[i];
        const { x, y } = delta(origin, rects[i]);
        const scale = Math.max(.3, origin.width / rects[i].width);
        const tilt = x > 0 ? -1 : 1;
        const fly = card.animate([
          { translate: `${x}px ${y}px`, transform: `scale(${scale})`, opacity: 0 },
          { translate: `${x*.93}px ${y*.94-10}px`, transform: `rotate(${tilt*11}deg) scale(.78)`, opacity: 1, offset: .13 },
          { translate: `${x*.48}px ${y*.48-38}px`, transform: `perspective(700px) rotateZ(${tilt*7}deg) rotateY(89deg) scale(1.08)`, opacity: 1, offset: .43 },
          { translate: `${x*.06}px ${y*.06-23}px`, transform: "perspective(700px) rotateZ(0deg) rotateY(0deg) scale(1.16)", opacity: 1, offset: .65, easing:"ease-in" },
          { translate: "0 0", transform: "scale(.97)", opacity: 1, offset: .79 },
          { translate: "0 0", transform: "scale(.97)", opacity: 1, offset: .87 },
          { translate: "0 0", transform: "scale(1)", opacity: 1 },
        ], { duration: 460, delay, fill: "backwards" });
        const reveal = card.firstElementChild?.animate([{opacity:0},{opacity:1}],
          { duration: 6, delay: delay + 195, fill:"backwards" });
        const labels = lite ? [] : Array.from(card.closest("button")?.querySelectorAll(":scope > strong, :scope > span:last-child") ?? []);
        return [fly, ...(reveal ? [reveal] : []), ...labels.map(label =>
          label.animate([{opacity:0},{opacity:1}], {duration:75, delay: delay + 339, fill:"backwards"}))];
      });
      cleanup = trackMotion(skipCut ? deals : [shuffle(deck), ...deals]);
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      if (!document.hidden && !played.current) frame = requestAnimationFrame(begin);
    };
    schedule();
    document.addEventListener("visibilitychange", schedule);
    return () => {
      document.removeEventListener("visibilitychange", schedule);
      cancelAnimationFrame(frame);
      if (played.current && level.current) stopCardSounds();
      cleanup?.();
    };
  }, [seat, ref, motion, folded, skipCut]);
}
