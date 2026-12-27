import type { FieldZoneV2, PlayerViewV2 } from "@hero-rush/game-core";

// Layered inks point to the centre of the squad, behind all gameplay indicators.
export function FieldInk() {
  return <svg aria-hidden="true" className="hra-field-ink" viewBox="0 0 1000 450" preserveAspectRatio="none">
    <path fill="currentColor" opacity=".09" d="M0 0H274L138 450H0ZM1000 0H863L753 450H1000Z" />
    <path fill="currentColor" opacity=".15" d="M0 53 371 156 267 135 462 223 72 103 150 139 0 126ZM1000 296 548 212 792 229 736 202 1000 234Z"/>
    <path fill="currentColor" opacity=".16" d="M35 450 453 253 93 448 204 414 170 450ZM962 0 633 166 803 62 757 71 857 0Z"/>
    <path fill="var(--arena-spark)" opacity=".42" d="M0 241 302 209 201 229 272 234 0 273ZM636 252 1000 305 1000 339 934 325 968 353ZM287 0H336L454 137ZM751 448 716 450 600 308Z"/>
    <path fill="none" stroke="currentColor" opacity=".33" d="M0 47 346 156M0 68 281 146M0 217 257 205M80 450 415 280M920 0 611 163M951 0 702 141M1000 332 700 269M1000 339 782 289"/>
    <path fill="currentColor" opacity=".38" d="M180 0H212L146 248ZM217 0H224L202 76ZM830 450H798L864 202ZM793 450H786L808 374Z"/>
  </svg>;
}

// The grid has three columns and four half-rows. These are the four cell centres.
// Only occupied neighbours reinforce the diamond. This decoration has no rules meaning.
export function Formation({ field, mirrored }: { field: PlayerViewV2["field"]; mirrored: boolean }) {
  const front = mirrored ? 3 : 1;
  const points: Record<FieldZoneV2, [number, number]> = {
    vanguard: [3, front], flankLeft: [1, 2], rear: [3, 4 - front], flankRight: [5, 2],
  };
  const loop = ["vanguard", "flankLeft", "rear", "flankRight"] as const;
  return <svg className="hra-formation" aria-hidden="true" viewBox="0 0 6 4" preserveAspectRatio="none">
    <path d="M0 2 3 .22 6 2 3 3.78Z" fill="currentColor" opacity=".095" />
    <path d="M0 2 3 .22 6 2 3 3.78Z" fill="none" stroke="currentColor" opacity=".4" vectorEffect="non-scaling-stroke" />
    <path d="M.1 2 3 .36 5.9 2 3 3.64Z" fill="none" stroke="currentColor" opacity=".24" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
    {loop.map((from, i) => {
      const to = loop[(i + 1) % loop.length];
      const occupied = !!field[from].length && !!field[to].length;
      return <line key={from} x1={points[from][0]} y1={points[from][1]} x2={points[to][0]} y2={points[to][1]}
        data-linked={occupied || undefined} stroke="currentColor" strokeWidth={occupied ? 4 : 1}
        opacity={occupied ? .86 : .35} vectorEffect="non-scaling-stroke" />;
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
