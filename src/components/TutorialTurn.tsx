import { useState } from "react";
import { useLocale } from "../i18n/locale";

export default function TutorialTurn() {
  const { t } = useLocale();
  const [phase, setPhase] = useState(0);
  const phases = [t("Start","回合开始","เริ่มเทิร์น"), t("Draw","抽卡","จั่ว"), t("Action","行动","แอ็กชัน"),
    t("Battle","战斗","ต่อสู้"), t("Counter","应对","ตอบโต้"), t("End","回合结束","จบเทิร์น")];
  return <>
    <h2>{t("Try each phase","体验回合流程","ลองเล่นแต่ละช่วง")}</h2>
    <div className="hra-turn" role="group" aria-label={t("Turn phases","回合阶段","ช่วงของเทิร์น")}>
      {phases.map((label,i)=><button key={i} onClick={()=>setPhase(i)} aria-pressed={i===phase}>{label}</button>)}
    </div>
    <PhaseExample key={phase} phase={phase} next={()=>setPhase((phase+1)%phases.length)} nextLabel={phases[(phase+1)%phases.length]}/>
  </>;
}

// Independent examples. Leave deck, commands and progress to the actual practice table.
function PhaseExample({phase,next,nextLabel}:{phase:number; next:()=>void; nextLabel:string}) {
  const { t } = useLocale();
  const [moves,setMoves] = useState<number[]>([]);
  const n = moves.length;
  const hand = t("Hand","手牌","มือ");
  const pass = t("Pass","跳过应对","ผ่าน");
  const player = n%2 === 0 ? t("Opponent","对方","คู่แข่ง") : t("You","我方","คุณ");
  const passed = moves.slice(-2).filter(i=>i===0).length;
  const stock = t("Base","基地","ฐาน");
  const examples = [
    {
      rule:t("Resolve all start-of-turn triggers before drawing. Try resolving this one.",
        "先结算全部回合开始时的触发效果，再进入抽卡阶段。这里有一个待结算效果。","จัดการเอฟเฟกต์เริ่มเทิร์นทั้งหมดก่อนจั่ว ลองจัดการเอฟเฟกต์ที่รออยู่"),
      actions:[t("Resolve trigger","结算触发效果","จัดการเอฟเฟกต์")],
      result:n ? t("Ready to draw","可以进入抽卡阶段","พร้อมจั่ว") : t("Pending × 1","待结算 × 1","รออยู่ × 1"),
    },{
      rule:t("Start with six cards after the mulligan. Draw two, even on the first turn.",
        "调度后有 6 张起手牌。先攻首回合也要抽 2 张。","หลังเปลี่ยนการ์ดมี 6 ใบ ผู้เล่นคนแรกก็จั่ว 2 ใบในเทิร์นแรก"),
      actions:[t("Draw 2","抽 2 张","จั่ว 2 ใบ")], result:hand+" "+(6+2*n)+" · "+t("Deck","主卡组","เด็ค")+" "+(44-2*n),
    },{
      rule:t("On your first turn going first, try a deployment and one Lv3 call in either order. Deployment replaces the card you set.",
        "模拟先攻首回合，试试用任意顺序完成一次基地部署和一次 Lv3 号召。盖放部署后会补抽 1 张。","ลองวางฐานและเรียก Lv3 อย่างละครั้งในเทิร์นแรกของผู้เล่นคนแรก ทำอะไรก่อนก็ได้ วางฐานแล้วจั่วคืน 1 ใบ"),
      actions:[t("Deploy","基地部署","วางฐาน"),t("Call Lv3","号召 Lv3","เรียก Lv3")],
      result:hand+" "+(moves.includes(1)?7:8)+" · "+stock+" "+Number(moves.includes(0))+" / 6 · "+t("Calls left","剩余号召","สิทธิ์เรียก")+" "+Number(!moves.includes(1)),
    },{
      rule:t("Skip battle on the first turn of the game. On a later turn, try attacking with everyone. Vanguard first, either flank next, rear last.",
        "先攻首回合跳过战斗。换到之后的回合，试着让四名角色依次攻击。先锋先攻，两侧翼顺序任选，最后是后卫。","ข้ามการต่อสู้ในเทิร์นแรกของเกม ลองโจมตีในเทิร์นถัดไป เริ่มที่แนวหน้า ตามด้วยปีกสองข้างสลับกันได้ แล้วค่อยแนวหลัง"),
      actions:[t("Vanguard","先锋","แนวหน้า"),t("Left flank","左翼","ปีกซ้าย"),t("Right flank","右翼","ปีกขวา"),t("Rear","后卫","แนวหลัง")],
      result:t("Attacked","已攻击","โจมตีแล้ว")+" "+n+" / 4",
    },{
      rule:t("After battle, the opponent acts first. Two consecutive passes end this phase. Taking an action breaks the streak.",
        "战斗阶段之后还有独立的应对阶段。对方先行动，双方连续跳过才结束。试试中间发动一次效果。","หลังการต่อสู้จะมีช่วงตอบโต้แยก คู่แข่งเริ่มก่อน ต้องผ่านติดกันสองครั้ง ถ้าใช้เอฟเฟกต์ให้นับใหม่"),
      actions:[pass,t("Activate a counter","发动应对效果","ใช้เอฟเฟกต์ตอบโต้")],
      result:(passed===2 ? t("Phase finished","阶段结束","จบช่วง") : player)+" · "+t("Consecutive passes","连续跳过","ผ่านติดกัน")+" "+passed+" / 2",
    },{
      rule:t("After end triggers and expiring effects, discard down to nine. Choose two of these eleven cards to discard.",
        "先结算回合结束的触发效果，再结束本回合生效的效果。最后把 11 张手牌舍弃至 9 张，点选要舍弃的两张牌。","จัดการเอฟเฟกต์จบเทิร์นแล้วสิ้นสุดผลที่มีในเทิร์นนี้ เลือกทิ้งการ์ดจาก 11 ใบให้เหลือ 9 ใบ"),
      actions:Array.from({length:11},(_,i)=>String(i+1)), result:hand+" "+(11-n)+" / 9",
    },
  ];
  const {rule,actions,result} = examples[phase];
  const complete = phase===4 ? passed===2 : n===(phase===5?2:actions.length);
  return <div className="hra-phase-example">
    <p>{rule}</p>
    <div className="hra-example-controls">
      {actions.map((label,i)=>{
        const used = phase!==4 && moves.includes(i);
        const waiting = phase===3 && (i===3 ? n<3 : i!==0 && !n);
        return <button key={i} disabled={complete||used||waiting} data-used={used} onClick={()=>setMoves([...moves,i])}>
          {used ? "✓ " : ""}{label}
        </button>;
      })}
    </div>
    <output aria-live="polite" data-complete={complete}>{complete && "✓ "}{result}</output>
    <div className="hra-lesson-actions">
      <button onClick={()=>setMoves([])}>↺ {t("Reset","重试","ลองใหม่")}</button>
      <button onClick={next}>{nextLabel} →</button>
    </div>
  </div>;
}
