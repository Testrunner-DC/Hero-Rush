import type { BattleBaseLocationV2, BattleViewV2, Card, GameEventV2, PlayerIndex, VisibleCardV2 } from "@hero-rush/game-core";
import type { useLocale } from "../../../i18n/locale";
import type { useCardText } from "../../../i18n/cardText";
import { battleLabel } from "../../../i18n/battle";
import { KEYWORD_LABELS as keywordNames } from "./cardStatus";
import { authoritativeEffectNameV2, buildAuthoritativeEffectLabelsV2, type AuthoritativeEffectLabelsV2 } from "./authoritativeEffectPresentationV2";

const zoneNames: Record<BattleBaseLocationV2, string> = { base: "基地区", vanguard: "先锋区", flankLeft: "侧翼区", flankRight: "侧翼区", rear: "后卫区" };

function translatedEventText(
  event: GameEventV2,
  view: BattleViewV2,
  definitions: ReadonlyMap<string, Card>,
  instances: ReadonlyMap<string, string>,
  cardText: ReturnType<typeof useCardText>,
  t: ReturnType<typeof useLocale>["t"],
): string {
  const label = event.type === "CARDS_RETREATED" && event.reason === "summon_payment"
    ? t("Retreated for summon", "因号召撤退", "ถอยเพื่ออัญเชิญ")
    : event.type === "CARDS_DISCARDED" ? t("Discarded by effect", "因效果舍弃", "ทิ้งโดยเอฟเฟกต์")
    : battleLabel(event.type, t);
  if (label === event.type) return "";
  const actor = "actor" in event && (event.actor === 0 || event.actor === 1) ? view.players[event.actor].name : "";
  const name = (id?: string) => {
    const card = id && definitions.get(id);
    return card ? cardText(card).name : t("Card", "卡牌", "การ์ด");
  };
  const card = (id: string) => name(instances.get(id));
  let detail = "";
  switch (event.type) {
    case "ATTACK_DECLARED":
    case "ATTACK_TARGET_REDIRECTED":
      detail = `${card(event.attackerId)} → ${event.target.kind === "character" ? card(event.target.cardId) : battleLabel(event.target.zone, t)}`;
      break;
    case "CARDS_REVEALED": detail = event.cards.map(c => name(c.definitionId)).join(", "); break;
    case "EFFECT_PRESENTED": detail = name(event.definitionId); break;
    case "GAME_WON": detail = view.players[event.winner].name; break;
    case "TURN_ENDED": detail = `→ ${view.players[event.nextActor].name}`; break;
    case "CARD_VALUE_CHANGED": detail = `${card(event.targetCardId)} · ${battleLabel(event.valueType, t)} ${event.delta >= 0 ? "+" : ""}${event.delta}`; break;
    case "TURN_CARDS_DRAWN": detail = String(event.count); break;
    case "SUMMON_PAYMENT_REQUESTED": detail = `${card(event.cardId)} · Lv${event.requiredLevel}`; break;
    case "CARDS_PLACED_IN_BASE": detail = event.face === "down" ? t("Face down", "背面", "คว่ำ") + " ×" + event.cardIds.length : event.cardIds.map(card).join(", "); break;
    case "CARDS_COVERED": detail = "×" + event.cardIds.length; break;
    case "TURN_RESPONSE_STARTED": detail = `${t("Priority", "优先权", "สิทธิ์เล่น")} · ${view.players[event.priority].name}`; break;
    case "ATTACK_TARGET_INVALIDATED": detail = event.canReselect ? t("Choose again", "重选", "เลือกใหม่") : t("Attack over", "攻击结束", "จบการโจมตี"); break;
    case "CARD_ATTACHED": detail = `${card(event.cardId)} → ${card(event.hostCardId)}`; break;
    case "KEYWORD_GRANTED": detail = card(event.targetCardId); break;
    case "BREACH_HIT": detail = `${view.players[event.attacker].name} +${event.rushCount ?? 1}`; break;
    case "BASE_DEPLOYED": detail = `${t("Draw", "抽卡", "จั่ว")} × ${event.drawnCount}`; break;
    case "ORDER_CHOSEN": detail = event.actor === event.firstPlayer ? t("First","先攻","เล่นก่อน") : t("Second","后攻","เล่นทีหลัง"); break;
    case "MULLIGAN_SUBMITTED": detail = String(event.replacedCount); break;
    case "CHARACTER_BATTLE_RESOLVED": detail = event.tied ? t("Tie", "平局", "เสมอ") : card(event.winnerCardId ?? event.attackerId); break;
    case "OPTIONAL_EFFECT_CHOSEN": detail = event.resolved ? t("Activate", "发动", "ใช้งาน") : t("Skip", "跳过", "ข้าม"); break;
    default:
      if ("cardIds" in event) detail = event.cardIds.map(card).join(", ");
      else if ("cardId" in event) detail = card(event.cardId);
      else if ("sourceCardId" in event && event.sourceCardId) detail = card(event.sourceCardId);
      else if ("attackerId" in event) detail = card(event.attackerId);
      else if ("count" in event) detail = String(event.count);
  }
  if ("destination" in event) detail += ` → ${battleLabel(event.destination, t)}`;
  if ("keyword" in event) detail += ` · ${battleLabel(keywordNames[event.keyword], t)}`;
  return [actor, label, detail].filter(Boolean).join(" · ");
}

function battleEventText(input: unknown, view: BattleViewV2, definitions: ReadonlyMap<string, Card>, instances: ReadonlyMap<string, string>, labels: AuthoritativeEffectLabelsV2): string {
  const cardName = (id: string) => definitions.get(instances.get(id) ?? "")?.name ?? "一张卡牌";
  const cardList = (ids: readonly string[]) => {
    if (!ids.length) return "卡牌";
    const names = ids.map(cardName);
    return names.every((name) => name === "一张卡牌") ? `${ids.length} 张卡牌` : names.join("、");
  };
  const effectName = (id: string, effect: string) => authoritativeEffectNameV2(labels, id, effect, cardName(id));
  if (!input || typeof input !== "object" || typeof (input as { type?: unknown }).type !== "string") return "";
  const event = input as GameEventV2;
  const actorName = (actor: PlayerIndex) => view.players[actor].name;
  switch (event.type) {
    case "ORDER_CHOSEN": return actorName(event.actor) + "获得选择权，选择" + (event.actor === event.firstPlayer ? "先攻" : "后攻");
    case "MULLIGAN_SUBMITTED": return `${actorName(event.actor)}完成起始手牌调度，换回 ${event.replacedCount} 张卡牌`;
    case "TURN_CARDS_DRAWN": return `${actorName(event.actor)}抽取 ${event.count} 张卡牌`;
    case "CARDS_DISCARDED": return `${cardList(event.cardIds)}因效果舍弃`;
    case "CARDS_RETREATED": return event.reason === "summon_payment"
      ? `${cardList(event.cardIds)}因号召撤退` : `${cardList(event.cardIds)}进入撤退区`;
    case "CARDS_BANISHED": return `${cardList(event.cardIds)}被裁剪至虚空区`;
    case "CARDS_REVEALED": return `展示了${event.cards.map((item) => definitions.get(item.definitionId)?.name ?? "一张卡牌").join("、")}`;
    case "CARDS_COVERED": return `${event.cardIds.length} 张卡牌被盖伏`;
    case "BASE_CARD_FLIPPED": return `${actorName(event.actor)}翻开基地中的${cardName(event.cardId)}`;
    case "CARDS_PLACED_IN_BASE": return `${actorName(event.actor)}将${event.face === "down" ? event.cardIds.length+" 张卡牌背面" : cardList(event.cardIds)+"正面"}放入基地区`;
    case "CARD_PLACED_FIELD_BY_EFFECT": return `${actorName(event.actor)}通过效果将${cardName(event.cardId)}放入${zoneNames[event.destination]}`;
    case "CARD_MOVED_TO_DECK_BOTTOM": return `${actorName(event.actor)}将${cardName(event.cardId)}移至主卡组底`;
    case "CARDS_RETURNED_TO_HAND": return `${cardList(event.cardIds)}返回手牌`;
    case "CARD_VALUE_CHANGED": {
      const valueName = event.valueType === "power" ? "战力" : event.valueType === "range" ? "距离" : "等级";
      return `${cardName(event.targetCardId)}的${valueName}${event.delta >= 0 ? "提高" : "降低"} ${Math.abs(event.delta)}`;
    }
    case "BASE_DEPLOYED": return `${actorName(event.actor)}背面部署 1 张基地卡，并抽取 ${event.drawnCount} 张卡牌`;
    case "SUMMON_PAYMENT_REQUESTED": return `${actorName(event.actor)}准备号召${cardName(event.cardId)}，需要选择合计 Lv${event.requiredLevel} 的撤退素材`;
    case "SUMMON_DESTINATION_REQUESTED": return `${actorName(event.actor)}已完成高等级号召支付，正在选择${cardName(event.cardId)}的入场位置`;
    case "SUMMON_PAYMENT_CANCELLED": return `${actorName(event.actor)}取消号召${cardName(event.cardId)}`;
    case "CHARACTER_SUMMONED": return `${actorName(event.actor)}将${cardName(event.cardId)}号召至${zoneNames[event.destination]}`;
    case "CHARACTER_PLACED": return `${cardName(event.cardId)}进入${zoneNames[event.destination]}`;
    case "BATTLE_BASE_MOVED": return `${actorName(event.actor)}将${cardName(event.cardId)}从${zoneNames[event.from]}移动至${zoneNames[event.destination]}`;
    case "ACTION_PHASE_ENDED": return `${actorName(event.actor)}结束行动阶段`;
    case "BATTLE_PHASE_STARTED": return `${actorName(event.actor)}进入战斗阶段`;
    case "BATTLE_LAYOUT_SUBMITTED": return `${actorName(event.actor)}完成战区调整`;
    case "FLANK_ATTACKER_CHOSEN": return `${actorName(event.actor)}选择当前侧翼角色先攻击`;
    case "ATTACK_OPPORTUNITY_PASSED": return `${actorName(event.actor)}让${cardName(event.attackerId)}放弃本次攻击机会`;
    case "ATTACK_DECLARED": return `${actorName(event.actor)}令${cardName(event.attackerId)}攻击${event.target.kind === "character" ? cardName(event.target.cardId) : `${zoneNames[event.target.zone]}的破绽`}`;
    case "ATTACK_TARGET_REDIRECTED": return `${cardName(event.attackerId)}改为攻击${event.target.kind === "character" ? cardName(event.target.cardId) : `${zoneNames[event.target.zone]}的破绽`}`;
    case "ATTACK_TARGET_INVALIDATED": return `${cardName(event.attackerId)}原本的攻击目标已经无效${event.canReselect ? "，请重新选择目标" : "，本次攻击结束"}`;
    case "PRIORITY_PASSED": return `${actorName(event.actor)}放弃${event.scope === "battle" ? "本次战斗" : "回合结束前"}的应对`;
    case "CHARACTERS_RETREATED_BY_BATTLE": return `${cardList(event.cardIds)}因战斗进入撤退区`;
    case "CHARACTER_BATTLE_RESOLVED": return event.tied ? `${cardName(event.attackerId)}与${cardName(event.targetId)}战力相同，战斗结算完毕` : `${cardName(event.winnerCardId ?? event.attackerId)}赢得本次角色战斗`;
    case "BREACH_HIT": return `${actorName(event.attacker)}进攻破绽成功，获得 ${event.rushCount ?? 1} 张冲击卡`;
    case "BATTLE_PHASE_ENDED": return `${actorName(event.actor)}结束战斗阶段`;
    case "TURN_RESPONSE_STARTED": return `进入${actorName(event.actor)}的回合结束应对，${actorName(event.priority)}先获得应对机会`;
    case "END_TRIGGERS_PROCESSED": return `${actorName(event.actor)}正在处理己方回合结束时效果`;
    case "TURN_EFFECTS_EXPIRED": return `${actorName(event.actor)}本回合的临时效果结束`;
    case "DISCARD_TO_LIMIT_REQUESTED": return `${actorName(event.actor)}手牌超过上限，需要舍弃 ${event.count} 张卡牌`;
    case "CARDS_DISCARDED_TO_LIMIT": return `${actorName(event.actor)}将手牌调整至上限，舍弃了${cardList(event.cardIds)}`;
    case "TURN_ENDED": return `${actorName(event.actor)}结束回合，轮到${actorName(event.nextActor)}`;
    case "EFFECT_PRESENTED": return `${actorName(event.actor)}发动「${event.effectLabel}」`;
    case "EFFECT_TARGETS_REQUESTED": return `${actorName(event.actor)}正在为${effectName(event.sourceCardId, event.effectId)}选择目标`;
    case "EFFECT_TARGETS_SELECTED": return `${actorName(event.actor)}为${effectName(event.sourceCardId, event.effectId)}选定目标`;
    case "EFFECT_TARGETS_CANCELLED": return `${actorName(event.actor)}取消发动${effectName(event.sourceCardId, event.effectId)}`;
    case "TRIGGER_ORDER_REQUESTED": return `${actorName(event.actor)}有多个效果同时触发，正在选择处理顺序`;
    case "TRIGGERS_ORDERED": return `${actorName(event.actor)}确定了同时触发效果的处理顺序`;
    case "OPTIONAL_EFFECT_REQUESTED": return `${actorName(event.actor)}正在决定是否发动触发效果`;
    case "OPTIONAL_EFFECT_CHOSEN": return `${actorName(event.actor)}${event.resolved ? "选择发动" : "选择不发动"}触发效果`;
    case "STATE_BASED_RETREAT": return `${cardList(event.cardIds)}因战力归零进入撤退区`;
    case "CARD_ATTACHED": return `${cardName(event.cardId)}结附到${cardName(event.hostCardId)}`;
    case "CARD_MOVED_BY_EFFECT": return `${actorName(event.actor)}通过效果将${cardName(event.cardId)}从${zoneNames[event.from]}移动至${zoneNames[event.destination]}`;
    case "CARD_DETACHED": return `${cardName(event.cardId)}解除结附并进入${event.destination === "hand" ? "手牌" : event.destination === "retreat" ? "撤退区" : "基地区"}`;
    case "KEYWORD_GRANTED": return `${cardName(event.targetCardId)}获得【${keywordNames[event.keyword]}】`;
    case "KEYWORD_REMOVED": return `角色失去【${keywordNames[event.keyword]}】`;
    case "KEYWORD_ACTIVATED": return `${actorName(event.actor)}令${cardName(event.sourceCardId)}发动【${keywordNames[event.keyword]}】`;
    case "GAME_WON": return `${actorName(event.winner)}获得胜利`;
    default: return "";
  }
}

const internalEvents = new Set(["EFFECT_USE_MARKED", "EFFECT_QUEUED", "EFFECT_RESOLVED", "END_TRIGGERS_PROCESSED"]);

export function battleFeed(
  events: readonly unknown[],
  view: BattleViewV2,
  visible: readonly VisibleCardV2[],
  cardByDefinitionId: ReadonlyMap<string, Card>,
  cardText: ReturnType<typeof useCardText>,
  { locale, t }: Pick<ReturnType<typeof useLocale>, "locale" | "t">,
){
  // Index this seat's projection once. No hidden cards are added for the log.
  const privateIds = new Set(view.players.flatMap(p => [...(p.hand ?? []), ...(p.baseCovered ?? [])].map(c => c.instanceId)));
  const publicCards = visible.filter(c => !privateIds.has(c.instanceId));
  const instances = new Map(publicCards.map(card => [card.instanceId, card.definitionId]));
  const recent = events.slice(-80).reverse().filter((item): item is GameEventV2 =>
    !!item && typeof item === "object" && "type" in item && typeof item.type === "string"
      && !internalEvents.has(item.type)
      // Committed hand effects already have a localized EFFECT_PRESENTED row.
      && !(item.type === "CARDS_REVEALED" && "presentationOnly" in item && item.presentationOnly === true));
  const labels = buildAuthoritativeEffectLabelsV2(recent.slice().reverse());
  const byId = new Map(publicCards.map(card=>[card.instanceId,card]));
  const name = (id:string) => {
    const def = cardByDefinitionId.get(instances.get(id) ?? "");
    return def && cardText(def).name;
  };
  return recent.flatMap((event, index) => {
    const nearby = recent.slice(Math.max(0,index-2),index+3);
    if (event.type==="CHARACTER_PLACED" && event.placementKind==="summon" &&
      nearby.some(e=>e.type==="CHARACTER_SUMMONED" && e.cardId===event.cardId && e.destination===event.destination)) return [];
    const previous = recent[index + 1];
    if (event.type === "CHARACTER_PLACED" && event.placementKind === "effect" &&
      ((previous?.type === "CARD_PLACED_FIELD_BY_EFFECT" && previous.cardId === event.cardId && previous.destination === event.destination) ||
       (previous?.type === "CARDS_PLACED_IN_BASE" && previous.face === "up" && previous.cardIds.includes(event.cardId) && event.destination === "base"))) return [];
    if (event.type === "CHARACTERS_RETREATED_BY_BATTLE" && !event.cardIds.length) return [];
    if (event.type === "CARDS_RETREATED" && event.reason === "battle" &&
        nearby.some(e => e.type === "CHARACTERS_RETREATED_BY_BATTLE" && event.cardIds.every(id => e.cardIds.includes(id)))) return [];
    if (event.type==="CARDS_RETREATED" && event.reason==="state" &&
      nearby.some(e=>e.type==="STATE_BASED_RETREAT" && event.cardIds.every(id=>e.cardIds.includes(id)))) return [];
    const text = locale==="zh" ? battleEventText(event, view, cardByDefinitionId, instances, labels) :
      translatedEventText(event, view, cardByDefinitionId, instances, cardText, t);
    if (!text) return [];
    const concealed = event.type==="BASE_DEPLOYED" || event.type==="CARDS_COVERED" ||
      (event.type==="CARDS_PLACED_IN_BASE" && event.face==="down");
    const id = concealed ? undefined : event.type==="BREACH_HIT" ? event.attackerCardId :
      event.type==="CHARACTER_BATTLE_RESOLVED" ? event.winnerCardId :
      "attackerId" in event ? event.attackerId : "targetCardId" in event ? event.targetCardId :
      "cardId" in event ? event.cardId : "cardIds" in event ? (event.cardIds?.length===1 ? event.cardIds[0] : undefined) :
      "sourceCardId" in event ? event.sourceCardId : undefined;
    const payment = event.type==="CHARACTER_SUMMONED" ? event.paymentCardIds ?? [] : [];
    const detail = payment.length ? t("Materials","号召素材","การ์ดที่ใช้")+" ×"+payment.length+" · "+
      payment.map(id=>name(id) ?? t("Card","卡牌","การ์ด")).join("、") : undefined;
    return [{event,text,card: id ? byId.get(id) : undefined,detail}];
  });
}

export function formatBattleLog(...args: Parameters<typeof battleFeed>) {
  return battleFeed(...args).map(entry=>entry.text);
}
