import type { CSSProperties } from "react";
import { durationMs, type BoardMotion, type StageMark } from "../../features/battle/presentation/battleMotion";

// Artwork stays outside the card tile. Its centre is the projected landing point.
// All paths share a 200 × 200 drawing canvas, including compact and touch modes.
function Ink({ kind }: { kind: BoardMotion }) {
  switch (kind) {
    case "attack":
      return <g className="hra-thrust">
        <path fill="#121421" d="M28 186 65 12 56 92 48 117 50 132ZM141 132 155 4 159 72 153 69Z"/>
        <path d="M35 163 61 13 50 121ZM143 179 154 19 155 71ZM18 183 35 102 33 133ZM168 117 185 38 181 91Z"/>
        <path fill="white" d="M63 112 68 43 71 62ZM126 117 136 24 133 81Z"/>
      </g>;
    case "hit":
    case "breach":
      return <>
        <g className="hra-fracture">
          <path d="M17 191 88 105 77 108 106 80 98 80 176 10 119 81 132 77 90 112 107 104Z" fill="#101626"/>
          <path d="M10 188 88 102 72 105 110 76 97 79 188 3 108 86 118 82 86 106 100 102Z"/>
          <path d="M39 155 98 95 85 98 159 30 107 85 116 82Z" fill="#fff"/>
          <path d="M97 91 60 74 42 77 7 52 45 73 62 69ZM91 109 124 119 137 134 173 140 196 163 168 144 135 137 121 123Z" fill="#111929"/>
          {kind === "breach" && <path d="M99 95 73 51 68 27 56 34 43 6 57 29 72 23 78 51ZM98 101 120 142 125 129 136 169 165 194 131 171 123 145 120 151Z" />}
        </g>
        <g className="hra-splinters">
          <path d="M43 113 16 96 49 108ZM167 54 179 35 174 51ZM123 70 126 40 132 58ZM149 97 199 80 174 95ZM53 132 18 166 26 149Z"/>
          <path d="M67 56 54 20 69 44ZM149 130 188 154 161 142ZM93 146 98 168 86 185ZM145 65 159 53 154 65ZM21 109 31 120 22 117Z" fill="var(--ink-chip)"/>
        </g>
      </>;
    case "summon":
    case "deploy":
      return <>
        <path className="hra-fall" d="M25 22 61 158 33 77ZM153 144 176 6 171 86ZM58 24 67 96 57 61ZM140 36 137 86 129 117Z" />
        <g className="hra-landing">
          <path d="M7 149 82 157 43 166 92 164 56 175 134 166 103 164 200 155 133 156 178 143 106 155Z" fill="#131829"/>
          <path d="M1 157 67 155 30 139 78 154 139 156 175 142 155 154 200 158 107 161 78 168 81 161Z"/>
          <path d="M32 158 96 155 170 158 102 160Z" fill="white"/>
        </g>
      </>;
    case "intercept":
      return <g className="hra-brace" strokeLinejoin="bevel">
        <path d="M19 90 44 46 100 33 156 46 181 90 158 81 145 62 100 51 55 62 42 81Z" fill="currentColor" stroke="#101829" strokeWidth="4"/>
        <path d="M24 90 47 51 100 40 153 51 176 90M38 107 27 129 58 168M162 107 173 129 142 168" fill="none" stroke="white" strokeWidth="3"/>
        <path d="M3 69 31 39 26 58ZM156 24 172 15 171 33ZM158 42 181 37 200 52Z"/>
      </g>;
    case "retreat":
      return <g className="hra-disperse">
        <path fill="var(--ink-chip)" d="M53 69 77 26 65 111ZM93 105 156 30 123 91ZM35 138 48 120 76 113ZM106 158 143 104 147 123 124 154ZM77 156 84 142 83 168ZM132 174 155 142 153 159Z"/>
        <path d="M53 111 101 58 68 116ZM94 131 162 55 110 123Z"/>
      </g>;
    case "effect":
      return <g className="hra-brace">
        <path d="M15 108 46 23 92 23 53 31ZM185 92 154 177 108 177 147 169Z" stroke="#111629" strokeWidth="2"/>
        <path d="M23 88 26 71 39 49ZM177 112 174 129 161 151Z" fill="white"/>
      </g>;
    default:
      return <g className="hra-pass">
        <path fill="var(--ink-chip)" d="M4 88 141 82 129 91 196 97 31 118 77 105 13 106Z"/>
        <path d="M3 80 148 89 108 91 199 94 14 124 95 98 8 103Z"/>
        <path d="M20 92 154 95 88 101 94 98Z" fill="#fff"/>
      </g>;
  }
}

export function ImpactMark({ mark, onFinish }: { mark: StageMark; onFinish: () => void }) {
  const { kind, trail } = mark;
  return <div className="hra-pulse" data-arena-cue={kind} data-side={mark.rotation ? "opponent" : "self"}
    style={{ left: mark.x + "%", top: mark.y + "%", "--beat": durationMs[kind] + "ms" } as CSSProperties}
    onAnimationEnd={event => { if (event.target === event.currentTarget) onFinish(); }}>
    {trail && <div className="hra-trail" style={{ width: trail.length, transform: `rotate(${trail.angle}rad)` }}>
      <span/>
    </div>}
    <svg viewBox="0 0 200 200" fill="currentColor" style={{ transform: `rotate(${mark.rotation}deg)` }}>
      <Ink kind={kind}/>
    </svg>
  </div>;
}
