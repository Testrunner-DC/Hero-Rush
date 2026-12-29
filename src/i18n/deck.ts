import type { Card } from "@hero-rush/game-core/card";
import type { Translate } from "./locale";

export function deckImportError(unsupported: string[], t: Translate): string {
  if (!unsupported.length) return t(
    "Check the code and copy limits. No cards were imported.",
    "请检查卡组码和数量上限。本次未导入任何卡牌。",
    "ตรวจสอบรหัสเด็คและจำนวนที่ใส่ได้ ยังไม่ได้นำเข้าการ์ดใด ๆ",
  );
  const ids = unsupported.join(", ");
  return t(
    `Unsupported main-deck cards · ${ids}. No cards were imported.`,
    `主卡组暂不支持以下卡号：${ids}。本次未导入任何卡牌。`,
    `การ์ดที่ยังใช้ในเด็คหลักไม่ได้ · ${ids} ยังไม่ได้นำเข้าการ์ดใด ๆ`,
  );
}

type Locale = "en" | "zh" | "th";
type Glossary = Record<string, readonly [en: string, th: string]>;

// Display-only labels. Rule checks and saved decks always use the original identifiers.
const attributes: Glossary = {
  "红": ["Red", "แดง"], "黄": ["Yellow", "เหลือง"], "蓝": ["Blue", "น้ำเงิน"],
  "绿": ["Green", "เขียว"], "紫": ["Purple", "ม่วง"], "橙": ["Orange", "ส้ม"],
  "通用": ["Neutral", "ไร้สี"], "未知": ["Unknown", "ไม่ทราบ"],
};

const traits: Glossary = {
  "惊奇联盟": ["The Marvels", "เดอะมาร์เวลส์"], "尼福尔海姆": ["Niffleheim", "นิฟล์เฮม"],
  "永恒泰坦": ["Eternal Titan", "ไททันนิรันดร์"], "黑暗教团": ["Black Order", "แบล็กออร์เดอร์"],
  "拉脱维利亚": ["Latveria", "ลัตเวเรีย"], "冠军小队": ["Champions", "แชมเปียนส์"],
  "地狱火俱乐部": ["Hellfire Club", "เฮลไฟร์คลับ"], "噬元兽": ["Flerken", "เฟลอร์เคน"],
  "万达格山骑士团": ["Knights of Wundagore", "อัศวินแห่งวันดากอร์"], "掠夺者": ["Ravagers", "ราเวเจอร์ส"],
  "雷霆特攻队": ["Thunderbolts", "ธันเดอร์โบลต์ส"], "新复仇者联盟": ["New Avengers", "นิวอเวนเจอร์ส"],
  "克里帝国": ["Kree Empire", "จักรวรรดิครี"],
  "秘密内阁": ["The Cabal", "เดอะคาบาล"], "X战警": ["X-Men", "เอ็กซ์เมน"],
  "女巫": ["Witch", "แม่มด"], "齐塔瑞": ["Chitauri", "ชิทอรี"],
  "人类": ["Human", "มนุษย์"], "复仇者联盟": ["Avengers", "อเวนเจอร์ส"],
  "阿斯加德": ["Asgard", "แอสการ์ด"], "瓦坎达": ["Wakanda", "วากานดา"],
  "机械": ["Machine", "เครื่องจักร"], "费恩拉": ["Zenn-La", "เซนน์ลา"],
  "时间犯": ["Variant", "ตัวแปรเวลา"], "神奇四侠": ["Fantastic Four", "แฟนแทสติกโฟร์"],
  "捍卫者联盟": ["Defenders", "ดีเฟนเดอร์ส"], "变种人": ["Mutant", "มนุษย์กลายพันธุ์"],
  "亚特兰蒂斯": ["Atlantis", "แอตแลนติส"], "冲击": ["Rush", "รัช"],
  "银河护卫队": ["Guardians of the Galaxy", "การ์เดียนส์ ออฟ เดอะ กาแล็กซี"],
  "卡玛泰姬": ["Kamar-Taj", "คามาร์ทาจ"], "神盾局": ["S.H.I.E.L.D.", "ชีลด์"],
  "九头蛇": ["Hydra", "ไฮดรา"], "多元": ["Multiverse", "พหุจักรวาล"],
  "共生体": ["Symbiote", "ซิมไบโอต"], "邪恶六人组": ["Sinister Six", "ซินิสเตอร์ซิกซ์"],
  "手合会": ["The Hand", "เดอะแฮนด์"], "蛛网": ["Web", "ใยแมงมุม"],
  "维度领主": ["Dimension Lord", "จ้าวมิติ"], "黑帮": ["Gangster", "แก๊งอาชญากร"],
  "锚定者": ["Anchor Being", "ผู้ยึดโยงจักรวาล"], "动物": ["Animal", "สัตว์"],
  "始源": ["Origin", "ต้นกำเนิด"], "生命基金会": ["Life Foundation", "มูลนิธิไลฟ์"],
  "心魔帮": ["Inner Demons", "อินเนอร์ดีมอนส์"], "恶魔": ["Demon", "ปีศาจ"],
  "反英雄": ["Antihero", "แอนตีฮีโร่"], "吸血鬼": ["Vampire", "แวมไพร์"],
  "斗界": ["Battleworld", "แบทเทิลเวิลด์"],
};

const starters: Glossary = {
  "SD01 现实 预组": ["SD01 Reality Starter", "เด็คเริ่มต้น SD01 เรียลลิตี้"],
  "SD02 心灵 预组": ["SD02 Mind Starter", "เด็คเริ่มต้น SD02 มายด์"],
  "SD03 空间 预组": ["SD03 Space Starter", "เด็คเริ่มต้น SD03 สเปซ"],
  "SD04 时间 预组": ["SD04 Time Starter", "เด็คเริ่มต้น SD04 ไทม์"],
  "SD05 灵魂": ["SD05 Soul · Practice", "SD05 วิญญาณ · ฝึกซ้อม"],
  "SD06 力量": ["SD06 Power · Practice", "SD06 พลัง · ฝึกซ้อม"],
};

function lookup(glossary: Glossary, label: string, locale: Locale): string {
  if (locale === "zh" || !Object.prototype.hasOwnProperty.call(glossary, label)) return label;
  return glossary[label][locale === "en" ? 0 : 1];
}

export const attributeLabel = (name: string, locale: Locale) => lookup(attributes, name, locale);
export const traitLabel = (name: string, locale: Locale) => lookup(traits, name.trim(), locale);
export const deckLabel = (name: string, locale: Locale) =>
  locale === "zh" && (name === "SD05 灵魂" || name === "SD06 力量") ? name + " · 练习构筑" : lookup(starters, name, locale);

export function matchesCardSearch(
  card: Card,
  text: { name: string; effect: string; englishEffect: string },
  keyword: string,
  locale: Locale,
): boolean {
  const features = (card.feature_text || "").split("/").map((trait) => traitLabel(trait, locale));
  return [text.name, card.name, card.card_no, card.package_short, text.effect, text.englishEffect,
    card.effect, card.feature_text, ...features].some((value) => value?.toLocaleLowerCase(locale).includes(keyword));
}
