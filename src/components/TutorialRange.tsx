import { useState } from "react";
import { battleDistanceV2 } from "@hero-rush/game-core/client";
import { useLocale } from "../i18n/locale";

const zones = ["vanguard", "flankLeft", "flankRight", "rear"] as const;

export default function TutorialRange() {
  const { t } = useLocale();
  const [range, setRange] = useState(2);
  type Zone = typeof zones[number];
  const [origin,setOrigin] = useState<Zone>("vanguard");
  const [target,setTarget] = useState<Zone>("vanguard");
  const distance = (zone:Zone)=>battleDistanceV2(0,origin,1,zone);
  const names = { vanguard: t("Vanguard","先锋","หน้า"), flankLeft: t("Left flank","左翼","ปีกซ้าย"), flankRight: t("Right flank","右翼","ปีกขวา"), rear: t("Rear","后卫","หลัง") };
  const reachable = zones.filter(zone => distance(zone) <= range);
  return <div className="hra-guide-diagram">
    <div>
      <div className="hra-mini-field" aria-label={t("Enemy positions", "敌方战区", "สนามฝ่ายตรงข้าม")} role="group">
        {zones.map(zone => <button key={zone} onClick={()=>setTarget(zone)} aria-pressed={zone===target} data-reachable={reachable.includes(zone)}>
          {names[zone]}<b>{reachable.includes(zone) && "✓ "}{distance(zone)}</b>
        </button>)}
      </div>
      <div className="hra-range-choice" role="group" aria-label={t("Attack range","攻击距离","ระยะโจมตี")}>
        {[1,2,3].map(r => <button key={r} type="button" aria-pressed={r === range} onClick={() => setRange(r)}>R{r}</button>)}
      </div>
    </div>
    <div>
      <h3>{t("Test an attack","试试攻击距离","ทดลองโจมตี")}</h3>
      <p>{t("Pick your position, set R and tap an enemy slot. Each holds one character. Only distance is tested here.",
        "先选我方站位，切换射程，再点敌方格子试射。每格只能放 1 张角色，这里只考虑距离。","เลือกตำแหน่งคุณ ตั้งระยะ R แล้วแตะช่องศัตรู แต่ละช่องวางตัวละครได้ 1 ใบ ตัวอย่างนี้คิดแค่ระยะ")}</p>
      <div className="hra-example-controls" role="group" aria-label={t("Your position","我方站位","ตำแหน่งคุณ")}>
        {zones.map(zone=><button key={zone} aria-pressed={origin===zone} onClick={()=>setOrigin(zone)}>{names[zone]}</button>)}
      </div>
      <output aria-live="polite">{names[origin]} → {names[target]} · {t("Distance","距离","ระยะ")} {distance(target)} · R{range}
        {reachable.includes(target) ? t(" · In range"," · 可以攻击"," · ถึง") : t(" · Out of range"," · 射程不足"," · ไม่ถึง")}
      </output>
    </div>
  </div>;
}
