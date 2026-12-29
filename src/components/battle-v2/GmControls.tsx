import { useState } from "react";
import { gmKeywords, gmPhases, type GmEdit } from "@hero-rush/protocol";
import type { BattleViewV2, PlayerIndex, VisibleCardV2 } from "@hero-rush/game-core";
import { useLocale } from "../../i18n/locale";
import { battleLabel } from "../../i18n/battle";

type Props = { actor: PlayerIndex; view: BattleViewV2; send: (edit: GmEdit) => void };
export function Count({ label, value, max, min = 0, set }: {
  label: string; value: number; max: number; min?: number; set: (n: number) => void;
}) {
  return <label className="min-w-0">{label}
    <input type="number" min={min} max={max} value={value} onFocus={event => event.target.select()}
      onChange={e => set(Math.floor(Math.max(min, Math.min(max, Number(e.target.value)))))} />
  </label>;
}

export function TurnControls({ view, actor, send }: Props) {
  const { t } = useLocale();
  const [turn, setTurn] = useState(view.turnNumber);
  const [phase, setPhase] = useState<typeof gmPhases[number]>("ACTION");
  const usage = view.actionUsage;
  const [summons, setSummons] = useState(Math.max(0, usage.summonLimit - usage.summonsUsed));
  const [deployments, setDeploy] = useState(1 - usage.baseDeploymentsUsed);
  const [count, setCount] = useState(view.players[actor].timeline.length);
  return <>
    <div className="grid grid-cols-2 items-end gap-2">
      <Count label={t("Turn", "回合", "เทิร์น")} min={1} max={999} value={turn} set={setTurn} />
      <select aria-label={t("Phase", "阶段", "ช่วง")} value={phase} onChange={e => setPhase(e.target.value as typeof phase)}>
        {gmPhases.map(key => <option value={key} key={key}>{battleLabel(key, t)}</option>)}
      </select>
    </div>
    <button data-primary onClick={() => send({ op: "jump", actor, turn, phase })}>
      {t("Set active player & advance", "设为行动方并进入所选阶段", "ตั้งผู้เล่นและเข้าสู่ช่วงที่เลือก")}</button>
    <p>{t("Automatic steps resolve normally.", "回合开始会抽牌，结束效果处理后自动换回合。", "ขั้นตอนอัตโนมัติจะทำงานตามปกติ")}</p>
    {actor === view.activePlayer && <>
      <div className="grid grid-cols-2 gap-2">
        <Count label={t("Calls left", "剩余号召", "เรียกได้")} max={usage.summonLimit} value={summons} set={setSummons} />
        <Count label={t("Deploys left", "剩余基地部署", "วางฐานได้")} max={1} value={deployments} set={setDeploy} />
      </div>
      <button onClick={() => send({ op: "actions", actor, summons, deployments })}>{t("Apply limits", "更新次数", "ใช้จำนวน")}</button>
    </>}
    <Count label={battleLabel("timeline", t) + " / " + t("Rush", "冲击卡组", "รัช") + " · " + count + " / " + (9-count)}
      max={9} value={count} set={setCount} />
    <button onClick={() => send({ op: "timeline", actor, count })}>{t("Apply score", "更新时间线", "อัปเดตคะแนน")}</button>
  </>;
}

export function CardControls({ actor, send, target }: Props & { target: VisibleCardV2 }) {
  const { t } = useLocale();
  const card = target.instanceId;
  const [level, lv] = useState(target.level);
  const [range, r] = useState(target.range);
  const [power, pow] = useState(target.power);
  const [remaining, left] = useState(1);
  const [keyword, choose] = useState<typeof gmKeywords[number]>("combo");
  const names = t("Counter Intercept Combo Assault AirRaid Unique QuickAttack Onslaught",
    "应对 拦截 连击 强袭 空袭 唯一 速攻 猛袭", "ตอบโต้ สกัด คอมโบ โจมตี บุกอากาศ หนึ่งเดียว เร็ว บุกหนัก").split(" ");
  return <>
    <div className="grid grid-cols-3 gap-2">
      <Count label="Lv" max={99} value={level} set={lv} />
      <Count label={t("Power", "战力", "พลัง")} max={999999} value={power} set={pow} />
      <Count label="R" max={99} value={range} set={r} />
    </div>
    <button data-primary onClick={() => send({ op: "values", actor, card, level, power, range })}>
      {t("Set base values", "修改基础数值", "ตั้งค่าพื้นฐาน")}</button>
    <p>{t("Effective", "实际数值", "ค่าปัจจุบัน")} · Lv{target.effectiveLevel} / {target.effectivePower} / R{target.effectiveRange}
      {" "}{target.keywords.map(k => names[gmKeywords.indexOf(k)]).join(" ")}</p>
    <div className="grid grid-cols-2 gap-2">
      <select aria-label={t("Ability", "能力", "ความสามารถ")} className="col-span-2" value={keyword} onChange={e => choose(e.target.value as typeof keyword)}>
        {gmKeywords.map((key, i) => <option key={key} value={key}>{names[i]}</option>)}
      </select>
      {[true, false].map(grant => <button key={String(grant)} onClick={() => send({ op: "keyword", actor, card, keyword, grant })}>
        {grant ? t("Grant this turn", "本回合赋予", "ให้ในเทิร์นนี้") : t("Remove GM grant", "撤销 GM 赋予", "ถอนที่ GM ให้")}</button>)}
      {[true, false].map(blocked => <button key={String(blocked)} onClick={() => send({ op: "movement", actor, card, blocked })}>
        {blocked ? t("Block movement", "禁止战基移动", "ห้ามย้าย") : t("Reset movement", "解除移动限制", "ปลดล็อก")}</button>)}
    </div>
    <Count label={t("Attacks left", "剩余攻击机会", "โจมตีได้")} max={5} value={remaining} set={left} />
    <div className="grid grid-cols-2 gap-2">
      <button onClick={() => send({ op: "attacks", actor, card, remaining })}>{t("Set attacks", "更新攻击机会", "ตั้งการโจมตี")}</button>
      <button onClick={() => send({ op: "attack", actor, card })}>{t("Test attack", "测试攻击", "ทดสอบโจมตี")}</button>
    </div>
    <button onClick={() => send({ op: "reset", actor, card })}>{t("Reset uses", "重置本卡效果次数", "รีเซ็ตเอฟเฟกต์")}</button>
  </>;
}
