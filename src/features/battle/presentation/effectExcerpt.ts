import type { Translate } from "../../../i18n/locale";
import { abilityCaption } from "./abilityCaption";

// Printed order, independent of registration, choice order and translation.
// Only repeated headings need an ordinal. A continuation uses its parent clause.
const secondClause = new Set([
  "evolution-load-rear-recover", "base-discovery", "void-riposte", "base-conceal",
  "ambush-discard", "asgard-assault", "legion-recall", "wreckage-recycle",
  "mystic-reversal-retreat", "spider-nemesis-carnage-pressure", "top-assassin-elektra-legacy",
  "destiny-pull-web-placement-mill", "web-of-destiny-return", "phantom-strike-victory-swap",
  "gunfire-negotiation-summon-search", "spider-companion-black-cat-random-cover",
  "responsibility-inheritance-attach", "multiverse-sense-void-return", "spider-nemesis-shocker-base",
]);
const heading = /(?:应对·起动|起动|触发|常驻)(?=【|（)|(?:COUNTER\s*·\s*ACTI|ACTI|TRIG|AUTO|COUNTER)\s*(?=\[)/g;

export function effectExcerpt(text: string, id: string, t: Translate) {
  if (id === "intercept" || id === "keyword-intercept") return t(
    "[Battle zone, once per turn] Change the attack target to this character if it is a legal target.",
    "【战区/回合1次】若此卡可以作为攻击目标，将攻击目标变更为此卡。",
    "[สนามรบ เทิร์นละครั้ง] หากการ์ดนี้เป็นเป้าหมายการโจมตีได้ ให้เปลี่ยนเป้าหมายเป็นการ์ดนี้");
  const headings = Array.from(text.matchAll(heading));
  const clauses = headings.flatMap(({ 0: tag, index }, i) => {
    if (!/起动|触发|ACTI|TRIG/.test(tag)) return [];
    return [{ manual: /起动|ACTI/.test(tag), body: text.slice(index + tag.length, headings[i + 1]?.index).trim() }];
  });
  const caption = abilityCaption(id, t);
  if (clauses.length === 1) return clauses[0].body;
  const manual = !!caption || id === "fantastic-counter-return" || id === "web-reinforce-place" || id === "web-reinforce-retreat";
  const matches = clauses.filter(c => c.manual === manual);
  if (matches.length < 2) return matches[0]?.body ?? caption;
  // These two prints have both an action and a counter-action.
  const second = secondClause.has(id) || id === "watch-beloved-hand-swap" || id === "symbiote-god-knull-copy";
  return matches[second ? 1 : 0].body;
}
