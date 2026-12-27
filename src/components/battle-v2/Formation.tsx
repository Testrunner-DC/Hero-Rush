import type { FieldZoneV2, PlayerViewV2 } from "@hero-rush/game-core";

// The grid has three columns and four half-rows. These are the four cell centres.
// Only occupied neighbours reinforce the diamond. This decoration has no rules meaning.
export function Formation({ field, mirrored }: { field: PlayerViewV2["field"]; mirrored: boolean }) {
  const front = mirrored ? 3 : 1;
  const points: Record<FieldZoneV2, [number, number]> = {
    vanguard: [3, front], flankLeft: [1, 2], rear: [3, 4 - front], flankRight: [5, 2],
  };
  const loop = ["vanguard", "flankLeft", "rear", "flankRight"] as const;
  return <svg className="hra-formation" aria-hidden="true" viewBox="0 0 6 4" preserveAspectRatio="none">
    <path d="M0 2 3 .22 6 2 3 3.78Z" fill="currentColor" opacity=".04" />
    <path d="M.1 2 3 .36 5.9 2 3 3.64Z" fill="none" stroke="currentColor" opacity=".17" vectorEffect="non-scaling-stroke" />
    {loop.map((from, i) => {
      const to = loop[(i + 1) % loop.length];
      const occupied = !!field[from].length && !!field[to].length;
      return <line key={from} x1={points[from][0]} y1={points[from][1]} x2={points[to][0]} y2={points[to][1]}
        data-linked={occupied || undefined} stroke="currentColor" strokeWidth={occupied ? 3 : 1}
        opacity={occupied ? .48 : .22} vectorEffect="non-scaling-stroke" />;
    })}
  </svg>;
}

const insignia: Record<FieldZoneV2, string> = {
  vanguard: "M5 13 16 4l11 9M5 22l11-9 11 9M16 14v13",
  flankLeft: "M26 9 4 5l7 15 9 6 6-17ZM9 14l10 2",
  flankRight: "M6 9 28 5l-7 15-9 6L6 9Zm17 5-10 2",
  rear: "M16 4 5 8v7q0 8 11 13 11-5 11-13V8ZM16 11v10M11 16h10",
};

export function PositionMark({ zone }: { zone: FieldZoneV2 }) {
  return <svg aria-hidden="true" viewBox="0 0 32 32" width="32" height="32" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round">
    <path d={insignia[zone]} />
  </svg>;
}
