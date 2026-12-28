import { useId } from "react";
import type { Point } from "./battleAimGeometry";

// One arc for preview and committed combat. All coordinates are relative to
// its caller's viewBox so zoom, mirrored seats and different card sizes agree.
export default function BattleLink({ from, to, color, locked = false }: {
  from: Point; to: Point; color: string; locked?: boolean;
}) {
  const id = useId().replace(/:/g, "");
  const dx = to.x - from.x, dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (length < 16) return null;
  const bend = Math.min(30, length * .085) / length;
  const x = (from.x + to.x) * .5 - dy * bend;
  const y = (from.y + to.y) * .5 + dx * bend;
  const d = `M ${from.x} ${from.y} Q ${x} ${y} ${to.x} ${to.y}`;
  return <g fill="none" color={color} className="hra-link">
    <defs>
      <linearGradient id={id} x1={from.x} y1={from.y} x2={to.x} y2={to.y} gradientUnits="userSpaceOnUse">
        <stop stopColor="currentColor" stopOpacity=".1"/>
        <stop offset=".23" stopColor="currentColor"/>
        <stop offset=".81" stopColor="currentColor"/>
        <stop offset="1" stopColor="white"/>
      </linearGradient>
      <marker id={id+"-tip"} markerUnits="userSpaceOnUse" markerWidth="26" markerHeight="14" refX="24" refY="7" orient="auto">
        <path d="M1 1 24 7 1 13 9 7Z" fill="currentColor" stroke="#101727" strokeWidth=".9"/>
        <path d="M5 3 22 7H11Z" fill="#fff" opacity=".95"/>
      </marker>
    </defs>
    <path d={d} stroke="#080d24" strokeOpacity=".59" strokeWidth={locked ? 5 : 4}/>
    <path d={d} stroke="currentColor" strokeOpacity=".17" strokeWidth={locked ? 10 : 8}/>
    <path d={d} stroke={"url(#"+id+")"} strokeWidth={locked ? 3.4 : 2.6}/>
    <path d={d} stroke="white" strokeOpacity=".95" strokeWidth="1" markerEnd={"url(#"+id+"-tip)"}/>
    <circle cx={to.x} cy={to.y} r="11" stroke="currentColor" strokeWidth="1.4"
      strokeDasharray="9.3 7.98" transform={`rotate(21 ${to.x} ${to.y})`}/>
    {locked && <path d={d} pathLength="100" stroke="#fff" strokeWidth="2.5" strokeDasharray="16 100" className="hra-link-flare"/>}
  </g>;
}
