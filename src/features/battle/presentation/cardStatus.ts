import type { OfficialKeywordV2, VisibleCardV2 } from "@hero-rush/game-core";
import type { Translate } from "../../../i18n/locale";
import { battleLabel } from "../../../i18n/battle";

export const KEYWORD_LABELS: Record<OfficialKeywordV2, string> = {
  counter: "应对", intercept: "拦截", combo: "连击", assault: "强袭",
  airRaid: "空袭", unique: "唯一", quickAttack: "速攻", onslaught: "猛袭",
};

const priority = { gained: 0, printed: 1, disabled: 2, inactive: 3 };
// Both English and Thai cards use the initials of the printed English abilities.
const shortNames: Record<OfficialKeywordV2, string> = {
  counter: "C", intercept: "B", combo: "DA", assault: "A",
  airRaid: "AS", unique: "U", quickAttack: "QA", onslaught: "O",
};
export function cardKeywords(card: VisibleCardV2, t: Translate) {
  return [...card.keywords, ...(card.disabledKeywords ?? [])].map(key => {
    const name = battleLabel(KEYWORD_LABELS[key], t);
    const gained = card.gainedKeywords.includes(key);
    const disabled = card.disabledKeywords?.includes(key);
    const inactive = card.inactiveKeywords?.includes(key);
    const state: keyof typeof priority = disabled ? "disabled" : inactive ? "inactive" : gained ? "gained" : "printed";
    const label = (gained ? "+ " : "") + name + (disabled ? t(" (lost)", "（已失去）", " (สูญเสีย)")
      : inactive ? t(" (inactive here)", "（此区域不生效）", " (ไม่ทำงานในพื้นที่นี้)") : "");
    const abbreviation = shortNames[key];
    return { key, badge: t(abbreviation, name, abbreviation), state, label, gained };
  }).sort((a,b) => priority[a.state] - priority[b.state]);
}

export function statChanges(card: VisibleCardV2) {
  const stats = [
    ["power", card.power, card.effectivePower],
    ["range", card.range, card.effectiveRange],
    ["level", card.level, card.effectiveLevel],
  ] as const;
  return stats.filter(([, before, now]) => before !== now);
}

export type StatusKind = "up" | "down" | "noAttack" | "lock" | "silence" | "attacks" | "copy" |
  "extra" | "vulnerable" | "noPayment" | "restricted" | "spent";
type Mark = { kind: StatusKind; tone: "good" | "bad" | "info"; label: string; count?: number };

export function cardMarks(card: VisibleCardV2, t: Translate) {
  const marks: Mark[] = [];
  const f = card.traits;
  if (f?.suppressed) marks.push({kind:"silence",tone:"bad",label:t("Effects suppressed","效果失效","เอฟเฟกต์ถูกระงับ")});
  if (f?.noAttack) marks.push({kind:"noAttack",tone:"bad",label:t("Cannot attack","不能攻击","โจมตีไม่ได้")});
  if (f?.noMove) marks.push({kind:"lock",tone:"bad",label:t("Movement blocked","禁止移动","ห้ามเคลื่อนที่")});
  if (f?.remaining !== undefined || f?.extraAttack) marks.push({kind:"attacks",tone:f.remaining===0 ? "info" : "good",
    label:f.remaining===undefined ? t("Extra attack","额外攻击机会","โจมตีเพิ่ม") :
      t("Attacks left","剩余攻击次数","โจมตีได้อีก")+" "+f.remaining, count:f.remaining});
  const changes = statChanges(card);
  for (const up of [true,false]) {
    const label = changes.filter(([,a,b]) => (b>a)===up)
      .map(([key,a,b]) => battleLabel(key,t)+" "+(up ? "+" : "")+(b-a)).join(" · ");
    if (label) marks.push({kind:up ? "up":"down",tone:up ? "good":"bad",label});
  }
  if (f?.lossBonus) marks.push({kind:"vulnerable",tone:"bad",label:t("Extra power loss","战力额外减少","เสียพลังเพิ่ม")+" "+f.lossBonus});
  if (f?.copied) marks.push({kind:"copy",tone:"info",label:t("Copied effect","复制效果","คัดลอกเอฟเฟกต์")});
  if (f?.extraActivation) marks.push({kind:"extra",tone:"good",label:t("Extra activation","额外起动机会","ใช้เอฟเฟกต์เพิ่ม")});
  if (f?.noPayment) marks.push({kind:"noPayment",tone:"bad",label:t("Cannot pay for a call","不可作号召素材","ใช้จ่ายค่าเรียกไม่ได้")});
  if (f?.characterOnlyExtra) marks.push({kind:"restricted",tone:"info",label:t("Extra attacks target characters only","追加攻击仅限角色","การโจมตีเพิ่มเล็งได้เฉพาะตัวละคร")});
  if (f?.used) marks.push({kind:"spent",tone:"info",label:t("Limited effect used","本回合已用限次效果","ใช้เอฟเฟกต์จำกัดครั้งแล้ว")});
  return marks;
}
