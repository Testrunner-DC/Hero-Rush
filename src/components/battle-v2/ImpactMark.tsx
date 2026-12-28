import type { CSSProperties } from "react";
import { cueDuration, type StageMark } from "../../features/battle/presentation/battleMotion";

// Artwork stays outside the card tile. Its centre is the projected landing point.
// All paths share a 200 × 200 drawing canvas, including compact and touch modes.
function Ink({ kind, activation, paired }: Pick<StageMark, "kind" | "activation"> & {paired?: boolean}) {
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
          {paired && <path fill="#fff3cd" stroke="#111929" strokeWidth="2" d="M5 6 92 80 87 65 192 190 102 110 116 135Z" />}
          {kind === "breach" && <path stroke="#ffdf69" strokeWidth="7" fill="none" d="M23 81 49 31 91 18M127 21 172 59 181 88M181 114 148 164 111 182M79 179 30 140 19 113"/>}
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
        <path d="M57 59 100 47 143 59 137 91Q132 115 100 135 68 115 63 91Z" fill="#0b253b" fillOpacity=".65" stroke="currentColor" strokeWidth="5"/>
        <path d="M68 66 100 57 132 66M74 89Q79 111 100 123 121 111 126 89" stroke="#fff" strokeWidth="3" fill="none"/>
        <path d="M80 79 95 84 100 65 105 84 120 79 100 108Z" fill="white" />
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
      if (activation === "action") return <g className="hra-thrust" stroke="#141b32" strokeWidth="2">
        <path d="M12 129 40 25 92 8 49 37ZM191 66 163 177 112 191 151 166Z"/>
        <path fill="#fff" d="M19 82 26 30 57 10 32 36ZM184 113 180 167 145 190 173 156Z"/>
      </g>;
      if (activation === "response") return <g className="hra-brace" fill="none" strokeWidth="7">
        <path d="M76 20 22 52 22 142 73 180M124 20 178 52 178 142 127 180" stroke="currentColor"/>
        <path d="M54 50 32 64 32 130 56 148M146 50 168 64 168 130 144 148" stroke="#fff" strokeWidth="3"/>
      </g>;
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

export function ImpactMark({ mark, paired, onFinish }: { mark: StageMark; paired?: boolean; onFinish?: () => void }) {
  const { kind, trail } = mark;
  const directed = (kind === "attack" || kind === "intercept") && trail;
  const direction = directed ? directed.angle * 180 / Math.PI + 90 : mark.rotation;
  return <div className="hra-pulse" data-arena-cue={kind} data-impact={mark.impact?.tier} data-activation={mark.activation} data-side={mark.rotation ? "opponent" : "self"}
    data-strike={mark.strike} data-breach={mark.breach} data-tint={mark.tint}
    style={{
      left: mark.x + "%", top: mark.y + "%",
      "--force": mark.impact?.size ?? 1, "--edge": mark.edge && mark.edge + "px",
      "--beat": cueDuration(mark) + "ms", "--cue-lag": (mark.delayMs ?? 0) + "ms",
    } as CSSProperties}
    onAnimationEnd={event => { if (event.target === event.currentTarget) onFinish?.(); }}>
    {trail && <div className="hra-trail" style={{ width: trail.length, transform: `rotate(${trail.angle}rad)` }}>
      <span/>
    </div>}
    {mark.strike === "airRaid" && trail && <div className="hra-vector" style={{width:trail.length,transform:`rotate(${trail.angle}rad)`}}>
      <svg className="hra-flyover" viewBox="0 0 300 100" preserveAspectRatio="none" fill="none">
        <path stroke="#121b30" strokeWidth="10" d="M0 96Q155 -66 298 96"/>
        <path stroke="currentColor" strokeWidth="6" d="M0 96Q155 -66 298 96"/>
        <path stroke="white" strokeWidth="2" d="M4 81Q155 -64 298 96"/>
      </svg>
    </div>}
    {directed && <div className="hra-vector" style={{width: directed.length, transform: `rotate(${directed.angle}rad)`}}>
      <svg viewBox="0 0 180 136" className="hra-contact" fill="currentColor">
        <g className="hra-shock-shell" transform="rotate(-22 114 68)" fill="none">
          <path stroke="#090d1f" strokeWidth="9" d="M98 18C124-6 152 17 151 62M149 81C141 137 92 154 80 89"/>
          <path stroke="currentColor" strokeWidth="6" d="M97 20C118-6 151 6 151 64M149 82C143 129 96 155 80 88"/>
          <path stroke="#fff4cf" strokeWidth="3" d="M84 46C100-1 142-9 148 55M145 88C134 135 90 142 82 82"/>
          <path stroke="currentColor" strokeWidth="2" d="M141 9Q170 43 154 91M77 60Q68 96 93 126"/>
        </g>
        <path fill="#0a1021" d="M3 78 104 56 91 44 119 55 164 18 131 59 173 58 130 71 155 104 121 82 77 122 104 80 34 97 93 74Z"/>
        <path d="M1 72 114 59 170 15 129 62 178 57 130 69 143 86 119 77 71 120 106 75 24 90 93 69ZM135 99 139 122 146 112ZM158 80 177 89 162 77ZM83 40 32 17 69 37ZM129 31 133 7 127 14Z"/>
        <path fill="#fffce5" d="M3 70 106 63 90 42 116 60 151 33 125 64 168 59 123 70 132 82 116 72 90 98 111 71 49 83 104 69ZM79 36 49 10 68 31ZM125 94 131 119 133 104ZM154 83 174 103 163 87Z"/>
      </svg>
    </div>}
    {mark.impact && (mark.impact.tier === "heavy" || mark.impact.tier === "massive") && (
      <div className="hra-pressure" aria-hidden="true">
        <svg viewBox="0 0 200 140" fill="none" stroke="currentColor">
          <path d="M7 74Q21 30 91 25M110 26Q173 25 194 61M193 78Q168 111 116 114M89 115Q24 112 7 83" strokeWidth="4"/>
          <path d="M19 62Q39 11 130 25M176 93Q118 138 25 97" stroke="#fff9d7" strokeWidth="3"/>
          <path d="M25 57 2 21 16 29ZM152 36 174 2 169 26ZM178 92 199 121 183 114ZM44 104 27 137 43 126Z" fill="currentColor" stroke="#11172c"/>
        </svg>
      </div>
    )}
    <svg viewBox="0 0 200 200" fill="currentColor" style={{ transform: `rotate(${direction}deg)` }}>
      <Ink paired={paired} kind={kind} activation={mark.activation}/>
      {mark.breach === "through" && <path className="hra-pierce" stroke="#121934" strokeWidth="2" fill="#fff6c8"
        d="M91 0 108 0 107 132 137 93 100 200 63 93 93 132Z"/>}
      {mark.breach === "double" && <g className="hra-reverb" stroke="#fff6c8" strokeWidth="5" fill="none">
        <path d="M15 120 41 167 100 190 159 166 187 120M12 80 41 31 100 11 161 33 187 80"/>
        <path d="M7 126 33 173 100 199 165 172 193 124M4 73 35 22 100 2 166 26 195 79" stroke="currentColor"/>
      </g>}
    </svg>
  </div>;
}
