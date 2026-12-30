import { useState } from "react";
import { useLocale } from "../i18n/locale";
import CardImage from "./CardImage";

export default function TutorialCard() {
  const { t } = useLocale();
  const [part,setPart] = useState(0);
  const parts = [
    {label:t("Level & color","等级与颜色","เลเวลและสี"), area:[1,1,17,14],
      text:t("The yellow gem shows the color. At Lv3 this card can be called from hand without retiring characters.",
        "宝石表示黄色，数字表示 Lv3。通常号召这张牌时，不需要撤退场上角色。","อัญมณีบอกสีเหลือง ตัวเลขคือ Lv3 เรียกจากมือได้โดยไม่ต้องนำตัวละครในสนามออก")},
    {label:t("Name & features","名称与特征","ชื่อและคุณลักษณะ"), area:[5,63,90,10],
      text:t("Check the full name, including the title, when counting copies. The features below the name can be checked by effects.",
        "组卡时，称号也算在完整卡名内，同名最多 3 张。名称下方的特征可供效果检定。","ตอนจัดเด็คให้นับชื่อเต็มรวมฉายา ชื่อละไม่เกิน 3 ใบ เอฟเฟกต์อาจตรวจคุณลักษณะที่อยู่ใต้ชื่อ")},
    {label:t("Trigger","触发条件","เงื่อนไข"), area:[6,73,88,16],
      text:t("This triggers when called. Choose an enemy character on the field to prevent it from moving this turn. Moving from base alone does not trigger it.",
        "因号召进场时，让敌方场上 1 张角色本回合不能移动。仅从基地移动到战区不会触发。","เมื่อเรียกลงสนาม เลือกตัวละครฝ่ายตรงข้าม 1 ใบให้ย้ายไม่ได้ในเทิร์นนี้ การย้ายจากฐานสู่สนามไม่ทำให้เกิดเอฟเฟกต์นี้")},
    {label:t("Range","攻击距离","ระยะโจมตี"), area:[52,89,21,8],
      text:t("R1 reaches the enemy vanguard from your vanguard. Try changing positions below.",
        "R1 从我方先锋只能打到敌方先锋。试试在下方换一个站位。","R1 จากแนวหน้าคุณถึงแค่แนวหน้าฝ่ายตรงข้าม ลองเปลี่ยนตำแหน่งด้านล่าง")},
    {label:t("Power","战力","พลัง"), area:[73,89,21,8],
      text:t("At 3500 power this character beats 3000. At equal power, both normally retire.",
        "3500 战力可战胜 3000。若双方战力相同，通常相杀，双方都要撤退。","พลัง 3500 ชนะ 3000 หากพลังเท่ากัน โดยปกติทั้งคู่จะออกจากสนาม")},
  ];
  return <div className="hra-guide-diagram">
    <div className="hra-card-map">
      <CardImage cardId="BP01-050-R" intent="board" loading="lazy" alt="BP01-050"/>
      {parts.map(({label,area:[x,y,w,h]},i)=><button key={i} aria-label={label} aria-pressed={part===i}
        style={{left:x+"%",top:y+"%",width:w+"%",height:h+"%"}} onClick={()=>setPart(i)}/>)}
    </div>
    <div>
      <h3>{t("Tap a part of the card","点选卡面区域","แตะส่วนต่าง ๆ ของการ์ด")}</h3>
      <div className="hra-example-controls">
        {parts.map(({label},i)=><button key={i} aria-pressed={part===i} onClick={()=>setPart(i)}>{label}</button>)}
      </div>
      <p aria-live="polite">{parts[part].text}</p>
    </div>
  </div>;
}
