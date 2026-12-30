import { useState } from "react";
import { battleNumbersV2 } from "@hero-rush/game-core/client";
import { useLocale } from "../i18n/locale";
import { battleLabel } from "../i18n/battle";
import { KEYWORD_LABELS } from "../features/battle/presentation/cardStatus";

const options = ["quickAttack","assault","onslaught"] as const;
type Ability = typeof options[number];

export default function TutorialDuel() {
  const { t } = useLocale();
  const [target,setTarget] = useState<number|null>(3500);
  const [abilities,setAbilities] = useState<Ability[]>([]);
  const breach = t("Breach","破绽","ช่องโหว่");
  const outcome = battleNumbersV2(3500,target,abilities,2);
  const timeline = 7 + outcome.rushCount;
  const summary = target===null ? t("Breach hit","攻破破绽","โจมตีช่องโหว่สำเร็จ") :
    outcome.tied && !outcome.protectedByQuickAttack ? t("Tie · both retire","相杀，双方撤退","เสมอ ทั้งคู่ออกจากสนาม") :
    outcome.won || outcome.protectedByQuickAttack ? t("Defender retires","防守方撤退","ฝ่ายรับออกจากสนาม") :
    t("Attacker retires","攻击方撤退","ฝ่ายโจมตีออกจากสนาม");
  return <div className="hra-guide-diagram hra-duel">
    <div className="hra-duel-result" aria-live="polite">
      <b>3500 vs {target??breach}</b>
      <p>{summary}</p>
      <div aria-hidden="true">{Array.from({length:9},(_,i)=><i key={i} data-scored={i<timeline}/>)}</div>
      <output>{t("Timeline","时间线","ไทม์ไลน์")} {timeline} / 9 {timeline===9 && t("· Victory","· 获胜","· ชนะ")}</output>
    </div>
    <div>
      <h3>{t("Compare battle results","比较战斗结果","เปรียบเทียบผลการต่อสู้")}</h3>
      <p>{t("Start at 7/9 and attack with 3500 power. Change the target and toggle abilities to see what changes.",
        "从时间线 7/9 出发，用战力 3500 的角色攻击。切换目标，试试给攻击者加上不同能力。","เริ่มที่ 7/9 โจมตีด้วยพลัง 3500 เปลี่ยนเป้าหมายและลองเปิดปิดความสามารถของฝ่ายโจมตี")}</p>
      <div className="hra-example-controls" role="group" aria-label={t("Target","攻击目标","เป้าหมาย")}>
        {[3000,3500,4000,null].map(power=><button key={power??"empty"} aria-pressed={power===target} onClick={()=>setTarget(power)}>{power??breach}</button>)}
      </div>
      <div className="hra-example-controls" role="group" aria-label={t("Abilities","攻击者能力","ความสามารถ")}>
        {options.map(id=><button key={id} aria-pressed={abilities.includes(id)}
          onClick={()=>setAbilities(current=>current.includes(id)?current.filter(key=>key!==id):[...current,id])}>
          {battleLabel(KEYWORD_LABELS[id],t)}
        </button>)}
      </div>
      <p>{t("Quick Attack saves the attacker in a tie. Assault scores a breach on a win. Onslaught scores an extra point on a breach.",
        "速攻让攻击方相杀时免于撤退。强袭在战胜时也算攻破。猛袭在攻破时多放 1 张冲击卡。","โจมตีเร็วช่วยฝ่ายโจมตีไม่ต้องออกเมื่อเสมอ จู่โจมนับการชนะเป็นการโจมตีช่องโหว่สำเร็จ บุกหนักเพิ่มการ์ดรัชอีก 1 ใบเมื่อโจมตีช่องโหว่สำเร็จ")}</p>
    </div>
  </div>;
}
