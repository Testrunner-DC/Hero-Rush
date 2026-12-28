import type { OfficialKeywordV2 } from "../model";

export type KeywordRuleAtomV2 =
  | { kind: "PERMIT_RESPONSE_SUMMON" }
  | { kind: "REDIRECT_ATTACK_TARGET"; usage: "turn_once" }
  | { kind: "SET_ATTACK_OPPORTUNITY_LIMIT"; count: 2 }
  | { kind: "BREACH_AFTER_BATTLE_WIN" }
  | { kind: "PERMIT_OCCUPIED_BREACH" }
  | { kind: "PREVENT_ATTACKER_TIE_RETREAT" }
  | { kind: "EXTRA_RUSH_ON_BREACH" }
  | { kind: "PREVENT_SAME_NAME_ON_FIELD"; removable: false };

export interface OfficialKeywordDescriptorV2 {
  keyword: OfficialKeywordV2;
  label: string;
  aliases: string[];
  ruleRef: string;
  activeZone: "hand" | "battle" | "field";
  atom: KeywordRuleAtomV2;
  description: string;
}

/** 1.04 规则书能力的唯一机器可读目录。卡牌文本只负责声明能力，不重复实现语义。 */
export const OFFICIAL_KEYWORD_CATALOG_V2: readonly OfficialKeywordDescriptorV2[] = [
  { keyword: "counter", label: "应对", aliases: [], ruleRef: "305.1", activeZone: "hand", atom: { kind: "PERMIT_RESPONSE_SUMMON" }, description: "允许手牌中的角色在战斗应对步骤或回合应对阶段进行应对号召。" },
  { keyword: "intercept", label: "拦截", aliases: [], ruleRef: "305.2", activeZone: "battle", atom: { kind: "REDIRECT_ATTACK_TARGET", usage: "turn_once" }, description: "持有应对优先权时，把合法的当前攻击目标变更为此卡。" },
  { keyword: "combo", label: "连击", aliases: ["追击"], ruleRef: "305.3", activeZone: "field", atom: { kind: "SET_ATTACK_OPPORTUNITY_LIMIT", count: 2 }, description: "该角色在同一战斗阶段拥有第二次攻击机会。" },
  { keyword: "assault", label: "强袭", aliases: [], ruleRef: "305.4", activeZone: "field", atom: { kind: "BREACH_AFTER_BATTLE_WIN" }, description: "该角色通过攻击战胜敌方角色时，同时判定成功攻击破绽。" },
  { keyword: "airRaid", label: "空袭", aliases: [], ruleRef: "305.5", activeZone: "field", atom: { kind: "PERMIT_OCCUPIED_BREACH" }, description: "即使敌方战区存在角色，也可把该战区作为破绽攻击。" },
  { keyword: "unique", label: "唯一", aliases: [], ruleRef: "305.6", activeZone: "field", atom: { kind: "PREVENT_SAME_NAME_ON_FIELD", removable: false }, description: "己方场上不能存在其他同名卡牌，且该能力不能失去。" },
  { keyword: "quickAttack", label: "速攻", aliases: [], ruleRef: "305.7", activeZone: "battle", atom: { kind: "PREVENT_ATTACKER_TIE_RETREAT" }, description: "己方回合，此卡不会因相杀撤退。" },
  { keyword: "onslaught", label: "猛袭", aliases: [], ruleRef: "305.8", activeZone: "battle", atom: { kind: "EXTRA_RUSH_ON_BREACH" }, description: "成功攻击破绽时，放置进时间线的卡牌数加一。" },
] as const;

export const keywordOrder = OFFICIAL_KEYWORD_CATALOG_V2.map((item) => item.keyword);

/** Structured EN headings only. COUNTER·ACTI is an activation, not a printed COUNTER. */
export function printedAbilitiesV2(kinds: string): OfficialKeywordV2[] {
  const headings = new Set(kinds.split(",").flatMap(line => line.startsWith("UNIQUE ") ? ["UNIQUE", line.slice(7)] : [line]));
  const printed: Record<OfficialKeywordV2, string> = {
    counter: "COUNTER", intercept: "BLOCK", combo: "DOUBLE ATTACK",
    assault: "ASSAULT", airRaid: "AIR STRIKE", unique: "UNIQUE", quickAttack: "QUICK ATTACK", onslaught: "ONSLAUGHT",
  };
  return keywordOrder.filter(keyword => headings.has(printed[keyword]));
}

/**
 * 只提取卡面直接印刷的能力行；“获得能力【强袭】”等动态效果必须通过
 * GRANT_KEYWORD 原子进入状态，不能被误判为永久印刷能力。
 */
export function extractPrintedKeywordsV2(effectText: string): OfficialKeywordV2[] {
  const lines = effectText.replace(/\r/g, "").split("\n").map((line) => line.trim()).filter(Boolean);
  const found = new Set<OfficialKeywordV2>();
  for (const line of lines) {
    if (/^应对（常驻【手牌】/.test(line)) found.add("counter");
    if (/^唯一(?:\s|（|$)/.test(line)) found.add("unique");
    if (/^(?:唯一\s+)?拦截(?:\s|（|$)/.test(line)) found.add("intercept");
    if (/^(?:连击|追击)(?:\s|（|$)/.test(line)) found.add("combo");
    if (/^强袭(?:\s|（|$)/.test(line)) found.add("assault");
    if (/^速攻(?:\s|（|$)/.test(line)) found.add("quickAttack");
    if (/^猛袭(?:\s|（|$)/.test(line)) found.add("onslaught");
    if (/^空袭(?:\s|（|$)/.test(line)) found.add("airRaid");
  }
  return keywordOrder.filter((keyword) => found.has(keyword));
}
