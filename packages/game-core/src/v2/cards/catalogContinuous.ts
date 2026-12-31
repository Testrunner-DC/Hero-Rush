import type { GameStateV2, OfficialKeywordV2, PlayerIndex } from "../model";
import { cardControllerV2, controlledFaceUpCardsV2 } from "../control";
import { cardHasEffectIdentityV2, effectCardNosForInstanceV2 } from "../effects/copying";
import { isCardEffectSuppressedV2, isCardProtectedFromCharacterEffectV2 } from "../effects/suppression";
import type { ContinuousSink, Stat } from "../effects/continuousValues";
import { hasDoom } from "./bp02/names";
import { autoLocationV2, zoneCardsV2 } from "../fieldSelectors";

const battle = (s: GameStateV2, a: PlayerIndex) => Object.values(s.players[a].field).flat();
const gaps = (s: GameStateV2, a: PlayerIndex) => Object.values(s.players[a].field).filter(ids => !ids.length).length;
const feature = (s: GameStateV2, id: string, f: string) => s.cards[id].features.some(x => x.includes(f));
const named = (s: GameStateV2, ids: string[], name: string) => ids.filter(id => s.cards[id].name.includes(name));

export function catalogContinuousV2(s: GameStateV2, id: string, stat: Stat, value: (id: string, type: Stat) => number, sink: ContinuousSink) {
  const a = cardControllerV2(s, id);
  if (a === null) return;
  const p = s.players[a], b = a === 0 ? 1 : 0;
  const location = autoLocationV2(s, a, id);
  if (!location) return;
  const allies = battle(s, a), inBattle = location !== "base";
  const power = stat === "power", range = stat === "range", level = stat === "level";
  const attachments = s.attachments[id] ?? [];
  if (!isCardEffectSuppressedV2(s, id)) {
    for (const no of effectCardNosForInstanceV2(s, id)) {
      const add = (x: number) => sink.add(id, no, x);
      const scale = (x: number) => add(power ? x * 1000 : range ? x : 0);
      switch (no) {
        case "BP02-011":
        case "BP02-044": if (power) add(attachments.length * 1000); break;
        case "BP02-013": if (power && location === "vanguard") add(controlledFaceUpCardsV2(s, a).filter(c => feature(s, c, "机械")).length * 1000); break;
        case "BP02-046":
          if (power && inBattle && named(s, p.retreat, "绯红女巫").length) {
            add([...allies, ...p.baseCards].reduce((sum, c) => sum + (id !== c && feature(s, c, "变种人") ? value(c, "power") : 0), 0));
          }
          break;
        case "BP02-052": if (power && inBattle) add(p.baseCards.length * 1000); break;
        case "BP02-056": if (level) sink.replace(id, no, 0); break;
        case "BP02-071": if (!power) add(attachments.length); break;
        case "BP02-032":
        case "BP02-072": if (level && location === "base") add(2); break;
        case "BP02-078": if (!level) scale(gaps(s, a) + gaps(s, b)); break;
        case "BP02-090": if (!level) scale(controlledFaceUpCardsV2(s, a).filter(c => hasDoom(s.cards[c].name)).length); break;
        case "PB02-003": if (inBattle && !level) scale(attachments.reduce((sum, c) => sum + value(c, "level"), 0)); break;
        case "PB02-013": if (power) add(named(s, p.retreat, "惊奇队长").length * 1000); break;
      }
    }
  }
  for (const att of attachments) {
    if (isCardEffectSuppressedV2(s, att) || isCardProtectedFromCharacterEffectV2(s, id, att, source => value(source, "level"))) continue;
    for (const no of effectCardNosForInstanceV2(s, att)) {
      if (no === "BP02-007" && power) sink.add(att, no, named(s, allies, "奥创").length * 1000);
      if (no === "BP02-022" && s.battle && !level) sink.add(att, no, power ? 2000 : 1);
      if (no === "BP02-030" && level) sink.add(att, no, 4);
      if (no === "BP02-053") sink.add(att, no, power ? 1000 : 1);
      if (no === "BP02-082" && power) sink.add(att, no, 2000);
    }
  }
  if (!allies.includes(id)) return; // Only characters can receive the following grants.
  if (!level && p.hand.length < s.players[b].hand.length && s.cards[id].name.includes("浩克")) {
    for (const c of controlledFaceUpCardsV2(s, a)) {
      if (cardHasEffectIdentityV2(s, c, "BP02-018") && !isCardEffectSuppressedV2(s, c) && !isCardProtectedFromCharacterEffectV2(s, id, c, source => value(source, "level"))) sink.add(c, "BP02-018", power ? 1000 : 1);
    }
  }
  const rear = !range && p.field.rear.includes(id) && feature(s, id, "人类");
  if (!rear && !(range && p.field.vanguard.includes(id))) return;
  const enemies = battle(s, b);
  for (const c of zoneCardsV2(s, enemies)) {
    if (rear ? !cardHasEffectIdentityV2(s, c, "BP02-010")
      : !cardHasEffectIdentityV2(s, c, "BP02-054") && !cardHasEffectIdentityV2(s, c, "PB02-010")) continue;
    if (isCardEffectSuppressedV2(s, c)) continue;
    if (attachments.length && isCardProtectedFromCharacterEffectV2(s, id, c, source => value(source, "level"))) continue;
    if (rear && cardHasEffectIdentityV2(s, c, "BP02-010")) sink.add(c, "BP02-010", power ? 2500 : -3);
    if (range && cardHasEffectIdentityV2(s, c, "BP02-054")) sink.add(c, "BP02-054", -gaps(s, b));
    if (range && cardHasEffectIdentityV2(s, c, "PB02-010")) sink.add(c, "PB02-010", named(s, [...enemies, ...s.players[b].baseCards], "星爵").length ? 1 : -1);
  }
}

export function catalogKeywordsV2(s: GameStateV2, id: string, effective: Set<OfficialKeywordV2>, level: (source: string) => number) {
  const a = cardControllerV2(s, id);
  if (a === null) return;
  const p = s.players[a];
  if (p.hand.includes(id) && cardHasEffectIdentityV2(s, id, "PB02-002")
    && p.void.some(c => /尼克·弗瑞|惊奇队长/.test(s.cards[c].name))) effective.add("counter");
  if (cardHasEffectIdentityV2(s, id, "BP02-046") && zoneCardsV2(s, battle(s, a)).includes(id)
    && named(s, p.retreat, "幻视").length) effective.add("airRaid");
  if (p.field.vanguard.includes(id) && feature(s, id, "银河护卫队") && zoneCardsV2(s, p.field.rear).some(c =>
    cardHasEffectIdentityV2(s, c, "PB02-005") && !isCardEffectSuppressedV2(s, c) && !isCardProtectedFromCharacterEffectV2(s, id, c, level))) effective.add("airRaid");
}
