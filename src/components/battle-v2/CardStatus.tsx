import type { cardKeywords, cardMarks, StatusKind } from "../../features/battle/presentation/cardStatus";
import "./cardStatus.css";

const glyph: Record<StatusKind,string> = {
  up: "M4 11 12 4l8 7M4 19l8-7 8 7",
  down: "m4 5 8 7 8-7M4 13l8 7 8-7",
  lock: "M5 10h14v10H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v2",
  noAttack: "m5 19 5-5m-4-2 6 6m0-10 4-4h4v4l-4 4M3 3l18 18",
  silence: "m12 3 2 4 5-1-1 5 3 2-3 2M9 6 4 6l2 5-3 2 4 2v5l5-3 4 3M3 2l18 20",
  attacks: "M4 20 19 5M13 5h6v6M4 5l15 15M4 11V5h6",
  copy: "M4 8h12v12H4zM9 4h11v11",
  extra: "M3 12h18M12 3v18M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2",
  vulnerable: "M8 4 3 12l7 8m6-16 5 8-7 8M12 5v7m0 4v.3",
  noPayment: "M4 9V5h8m5 0h3v11M4 14v5h11M3 3l18 18",
  restricted: "M4 10V4h6m4 0h6v6M4 14v6h6m4 0h6v-6M10 12h4m-2-2v4",
  spent: "M3 12a9 9 0 1 0 9-9 9 9 0 0 0-9 9M8 12l3 3 5-6",
};

export type Status = { words: ReturnType<typeof cardKeywords>; marks: ReturnType<typeof cardMarks> };

export function CardStatus({ words, marks, small, linked }: Status & {
  small: boolean; linked: boolean;
}) {
  if (!words.length && !marks.length) return null;
  const limit = (small ? 3 : 5) - Number(linked);
  const visible = marks.length > limit ? limit - 1 : limit;
  const slots = small ? (linked || words.length > 2 ? 1 : 2) : linked || words.length > 3 ? 2 : 3;
  return <span className="hra-card-status" aria-hidden="true" data-small={small || undefined}
    data-has-attachments={linked || undefined}>
    {marks.length > 0 && <span className="hra-card-marks">
      {marks.slice(0, visible).map(({kind,tone,count}) => <span key={kind} data-mark={kind} data-tone={tone}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.9" strokeLinecap="round" strokeLinejoin="round"><path d={glyph[kind]} /></svg>
        {count !== undefined && <b>{count}</b>}
      </span>)}
      {marks.length > visible && <span>+{marks.length-visible}</span>}
    </span>}
    {words.length > 0 && <span className="hra-card-words">
      {words.slice(0, slots).map(w => <b key={w.key} data-keyword={w.key} data-state={w.state}>
        {w.gained && "+"}{w.badge}
      </b>)}
      {words.length > slots && <b>+{words.length-slots}</b>}
    </span>}
  </span>;
}
