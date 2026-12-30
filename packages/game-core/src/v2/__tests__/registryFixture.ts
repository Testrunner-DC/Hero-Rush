import { bpEvents, setupBpFixture } from "./adversarialBpFixture";
import { pbEvents, setupPbFixture } from "./adversarialPbFixture";
import { readFileSync } from "node:fs";
import type { CardDatabase } from "../../types/card";
import { createGameV2, printedAbilitiesV2, type EffectDefinitionV2, type GameEventV2, type FieldZoneV2, type PlayerIndex } from "../index";

// Use real source definitions and neutral supporting roles so a fixture cannot
// accidentally test a second card's trigger instead of the one under test.
export const { cards } = JSON.parse(readFileSync(new URL("../../../../../public/cards.json", import.meta.url), "utf8")) as CardDatabase;
const characters = [...new Map(cards.filter(card => card.card_type === 1).map(c => [c.card_no, c])).values()];
const mainDeck = [...new Map(characters.map(c => [c.name, c.id])).values()].slice(0, 50);
export const player = { name: "test", mainDeck, rushDeck: Array(9).fill(cards.find(c => c.card_type === 2)!.id) };
const initial = createGameV2({ matchId: "audit", seed: "adversarial", cardDefinitions: cards, players: [player, player] });
export const other = (actor: PlayerIndex): PlayerIndex => actor === 0 ? 1 : 0;
const groups = ["人类", "机械", "复仇者联盟", "蛛网", "共生体", "阿斯加德", "多元", "银河护卫队", "神奇四侠", "神盾局", "变种人"];
const names = ["美国队长 钢铁侠 蜘蛛侠 宿敌 浩克 奥创 纳尔", "黄蜂女 蚁人 洛基 格温 夜魔侠 幽灵蜘蛛 反浩克装甲"];

export function fixture(def: EffectDefinitionV2, zone: string, variant = 0) {
  const game = structuredClone(initial);
  const actor = game.activePlayer;
  const enemy = other(actor);
  game.status = "playing";
  game.flow = { kind: "ACTION", actor };
  game.decision = null;
  for (const [index, card] of Object.values(game.cards).entries()) {
    if (card.deckKind !== "main") continue;
    Object.assign(card, { name: names[index % 2], cardNo: "test-" + index, level: 1 + index % 6,
      attribute: 1 + index % 3, features: groups, printedKeywords: [], power: 3000, range: 2, effectText: "AUTO" });
  }
  const side = game.players[actor];
  const foe = game.players[enemy];
  const add = (owner: PlayerIndex, ids: string[], level: number, attribute = 1, power = 3000) => {
    const id = game.players[owner].deck.pop()!;
    Object.assign(game.cards[id], { level, attribute, power });
    ids.push(id);
    return id;
  };
  for (const seat of [actor, enemy]) {
    const p = game.players[seat];
    p.timeline.push(...p.rushDeck.splice(0, 4));
    for (const lv of [1, 1, 2, 3, 4, 5, 6]) add(seat, p.retreat, lv);
    for (const lv of [1, 2, 5]) add(seat, p.void, lv);
    add(seat, p.field.vanguard, seat === enemy ? 3 : 1, variant ? 2 : 3);
    add(seat, p.field.flankRight, 5, variant ? 2 : 1, 5500);
    if (seat === enemy && variant !== 2) add(seat, p.field.rear, 6, 2, 6000);
    if (variant !== 1) {
      add(seat, p.baseCards, 2, 3);
      add(seat, p.baseCards, 4, 1);
      add(seat, p.baseCovered, 1);
      add(seat, p.baseCovered, 3);
    }
    const host = p.field.vanguard[0];
    game.attachments[host] = [];
    add(seat, game.attachments[host], 1);
    add(seat, game.attachments[host], 2);
    p.hand.forEach((id, i) => Object.assign(game.cards[id], { level: i + 1, attribute: i % 3 + 1 }));
  }
  const host = side.field.vanguard[0];
  const sourceZone = zone === "field" ? variant ? side.field.rear : side.field.flankLeft
    : zone === "attachment" ? game.attachments[host] : zone === "base" ? side.baseCards
      : zone === "covered" ? side.baseCovered : zone === "retreat" ? side.retreat : zone === "void" ? side.void : side.hand;
  const original = characters.find(c => c.card_no === def.cardNo)!;
  const source = add(def.cardNo === "SP01-042" && zone === "base" ? enemy : actor, sourceZone, original.cost,
    original.attribute, Number(original.power));
  Object.assign(game.cards[source], { cardNo: original.card_no, definitionId: original.id, name: original.name,
    effectText: original.abilityKinds, features: original.feature_text?.split("/") ?? [], range: original.r ?? 1 });
  game.cards[source].printedKeywords = printedAbilitiesV2(original.abilityKinds ?? "");
  if (zone === "field" || zone === "base") add(actor, game.attachments[source] = [], def.cardNo === "SD01-001" ? 3 : 1);
  game.cards[host].name = names[0];
  game.cards[side.field.flankRight[0]].name = names[0];
  game.cards[side.hand[0]].hasEffectText = false;
  game.cards[side.hand[3]].attribute = 4;
  game.cards[side.retreat[0]].attribute = 2;
  game.cards[side.retreat[1]].name = "战争机器";
  game.cards[side.void[1]].name = names[0];
  game.cards[side.void[1]].level = 3;
  game.cards[foe.field.flankRight[0]].level = 2;
  if (variant) {
    game.cards[host].attribute = 1;
    Object.assign(game.cards[side.field.flankRight[0]], { level: 6, attribute: 3, power: 3000 });
  }
  if (variant === 2) {
    game.cards[host].attribute = 2;
    for (const id of side.baseCards) if (id !== source) game.cards[id].name = names[0];
    add(enemy, foe.field.flankLeft, 1);
  }
  if (zone !== "covered" && def.cardNo.startsWith("SD06-")) {
    Object.assign(game.cards[side.retreat[0]], { attribute: 5, features: ["秘密内阁"] });
    game.cards[side.retreat[1]].features = ["黑暗教团"];
    game.cards[side.void[0]].features = ["秘密内阁"];
    const target = foe.field.vanguard[0];
    if (def.cardNo === "SD06-002" || def.cardNo === "SD06-003") {
      const from = variant ? "rear" : "flankLeft";
      [side.field.vanguard, side.field[from]] = [side.field[from], side.field.vanguard];
      if (def.cardNo === "SD06-002") game.modifiers.push({
        id: "wound", sourceCardId: target, targetCardId: target, type: "power", value: -500, duration: "turn",
      });
      else game.cards[target].range = 0;
    }
    if (def.cardNo === "SD06-018") game.cards[target].effectText = "ACTI";
  }
  if (zone !== "covered" && def.cardNo.startsWith("SD05-")) {
    Object.assign(game.cards[side.retreat[3]], { attribute: 6, level: 3 });
    Object.assign(game.cards[side.deck[0]], { attribute: 6, level: 3 });
    game.cards[side.retreat[0]].name = "海拉";
    game.cards[foe.field.vanguard[0]].level = 3;
  }
  if (zone !== "covered") switch (def.cardNo) {
    // Keep the full three-card branch under the conditional-operation contract.
    case "SD03-007": side.deck.push(side.baseCovered.pop()!); break;
    case "SD02-007":
      add(actor, side.retreat, 1);
      add(actor, side.retreat, 1);
      for (const id of side.retreat) game.cards[id].attribute = 2;
      break;
    case "PB01-002": game.usage.attackedTargetCardIdsThisTurn = Array(2).fill(foe.field.vanguard[0]); break;
    case "PB01-009":
      add(actor, side.baseCovered, 1);
      add(actor, side.baseCovered, 1);
      break;
    case "PB01-010": add(actor, side.baseCovered, 1); break;
    case "SP01-049": add(enemy, foe.field.flankLeft, 1); break;
    case "SP01-040": game.cards[foe.field.vanguard[0]].level = 1; break;
    case "SP01-058": [side.field.vanguard, side.field.flankLeft] = [side.field.flankLeft, side.field.vanguard]; break;
    case "BP01-039":
      add(actor, side.field.rear, 1);
      for (const id of Object.values(side.field).flat()) game.cards[id].attribute = 2;
      break;
    case "BP01-067":
      game.activePlayer = enemy;
      game.flow = { kind: "BATTLE_RESPONSE", actor: enemy, priority: actor };
      game.battle = { attackerId: foe.field.vanguard[0], target: { kind: "character", cardId: host }, priorityPlayer: actor,
        order: ["vanguard"], cursor: 0, attackedCardIds: [], consecutivePasses: 0, responseSummoned: [false, false] };
      break;
    case "BP01-091":
      for (const id of [...side.baseCards, ...Object.values(side.field).flat()]) game.cards[id].attribute = 4;
      break;
    case "BP01-093": game.cards[side.field.flankRight[0]].power = 3000; break;
  }
  const ctx = { game, actor, enemy, host, source, side, foe };
  if (def.cardNo.startsWith("BP02-")) setupBpFixture(def, ctx, zone);
  if (/^(PB|EB|LP)/.test(def.cardNo)) setupPbFixture(def, ctx, zone);
  return ctx;
}

// Construct individual examples of each timing without simulating an entire
// preceding turn. The collected candidate still follows the actual resolver.
export function events({ game, source, host, actor, enemy }: ReturnType<typeof fixture>, type: GameEventV2["type"]) {
  const side = game.players[actor];
  const foe = game.players[enemy];
  const opponent = foe.field.vanguard[0];
  const ally = side.field.flankRight[0];
  const result: GameEventV2[] = [];
  const add = (event: GameEventV2) => result.push(event);
  for (const [seat, id] of [[actor, source], [actor, host], [actor, ally], [enemy, opponent], [enemy, foe.field.rear[0]], [enemy, foe.field.flankRight[0]]] as const) {
    if (!id) continue;
    const target = seat === actor ? opponent : host;
    const rear = foe.field.rear[0] ?? foe.field.flankRight[0];
    const field = game.players[seat].field;
    const location = game.players[seat].baseCards.includes(id) ? "base"
      : (Object.keys(field) as FieldZoneV2[]).find(zone => field[zone].includes(id)) ?? "vanguard";
    switch (type) {
      case "CHARACTER_SUMMONED": add({ type, actor: seat, cardId: id, destination: location, paymentCardIds: side.retreat.slice(0, 2), summonKind: "action" }); break;
      case "CHARACTER_PLACED":
        for (const placementKind of ["effect", "summon"] as const) add({ type, actor: seat, cardId: id, destination: location, placementKind });
        break;
      case "BATTLE_BASE_MOVED": add({ type, actor: seat, sourceCardId: source, cardId: id, from: location === "base" ? "rear" : "base", destination: location }); break;
      case "ATTACK_DECLARED":
        add({ type, actor: seat, attackerId: id, target: { kind: "character", cardId: target } });
        add({ type, actor: seat, attackerId: id, target: { kind: "character", cardId: seat === actor ? rear : source } });
        add({ type, actor: seat, attackerId: id, target: { kind: "breach", zone: "rear" } });
        break;
      case "CHARACTER_BATTLE_RESOLVED":
        if (side.retreat.length) add({ type, attackerId: opponent, targetId: side.retreat[0], winnerCardId: opponent,
          defeatedCardIds: [side.retreat[0]], tied: false });
        for (const winnerCardId of [id, target, null]) add({ type, attackerId: id, targetId: target, winnerCardId,
          defeatedCardIds: [id, target].filter(value => value !== winnerCardId), tied: !winnerCardId });
        break;
      case "CARD_VALUE_CHANGED":
        add({ type, sourceCardId: opponent, targetCardId: host, valueType: "power", delta: -500 });
        for (const delta of [-1000, 1000]) add({ type, sourceCardId: source, targetCardId: id, valueType: "power", delta });
        break;
      case "CARD_ATTACHED": add({ type, previousAttachmentCount: 2, cardId: id, hostCardId: id === source ? host : source, sourceCardId: source }); break;
      case "CARD_PLACED_FIELD_BY_EFFECT":
        for (const fromZone of ["retreat", "hand"] as const) add({ type, cardId: id, actor: seat, destination: "rear", fromZone, sourceCardId: source });
        break;
      case "CARDS_PLACED_IN_BASE":
        for (const face of ["down", "up"] as const) add({ type, actor: seat, cardIds: [id], face, sourceCardId: source });
        break;
      case "CARD_MOVED_TO_DECK_BOTTOM": add({ type, actor: seat, cardId: id }); break;
      case "TURN_STARTED":
      case "END_TRIGGERS_PROCESSED": add({ type, actor: seat }); break;
      case "BREACH_HIT": add({ type, attacker: seat, attackerCardId: id, defender: other(seat), rushCardId: game.players[seat].timeline[0] }); break;
      case "TURN_CARDS_DRAWN": add({ type, actor: seat, count: 2 }); add({ type, actor: seat, count: 1, sourceCardId: source, contextValue: 1 }); break;
      case "CARDS_DISCARDED":
        add({ type, sourceCardId: source, cardIds: side.retreat.slice(0, 3) });
        if (side.retreat.includes(source)) add({ type, sourceCardId: source, cardIds: [source] });
        add({ type, cardIds: [...new Set([id, ...side.retreat.slice(0, 1)])] });
        add({ type, sourceCardId: source, cardIds: [side.retreat[0]] });
        add({ type, sourceCardId: source, cardIds: side.retreat.slice(0, 2), contextValue: 3 });
        break;
      case "CARDS_RETREATED":
        add({ type, reason: "effect", cardIds: [id], fromFieldCardIds: [id], sourceCardId: source });
        add({ type, reason: "state", cardIds: [side.retreat[0]], fromFieldCardIds: [side.retreat[0]], sourceCardId: source, directTargetId: side.retreat[0] });
        if (side.retreat.length) add({ type, reason: "battle", cardIds: [side.retreat[0]], fromFieldCardIds: [side.retreat[0]], fromFieldZones: { [side.retreat[0]]: "rear" } });
        for (const reason of ["effect", "battle", "summon_payment", "state"] as const) add({ type, reason, cardIds: [id],
          fromFieldCardIds: [id], fromFieldZones: { [id]: "vanguard" }, followedAttachmentCardIds: [id], sourceCardId: source });
        break;
      case "CARDS_BANISHED":
        if (side.void.length) add({ type, cardIds: [side.void[0]], sourceCardId: source });
        add({ type, cardIds: side.void.slice(0, 3), sourceCardId: source });
        add({ type, cardIds: [...new Set([id, ...side.void.slice(0, 1)])], fromRetreatCardIds: [id], sourceCardId: source }); break;
      case "CARDS_RETURNED_TO_HAND": add({ type, sourceCardId: source, cardIds: [side.hand[0]] }); break;
      case "CARDS_REVEALED": add({ type, cards: game.players[seat].deck.slice(0, 3).map(instanceId => ({ instanceId,
        definitionId: game.cards[instanceId].definitionId })), sourceCardId: source }); break;
      default: throw new Error("Add event samples for " + type);
    }
  }
  return result;
}


export function triggerSamples(def: EffectDefinitionV2, context: ReturnType<typeof fixture>) {
  const extras = def.cardNo.startsWith("BP02-") ? bpEvents(def, context) : /^(PB|EB|LP)/.test(def.cardNo) ? pbEvents(def, context) : [];
  return [...extras, ...events(context, def.trigger!)];
}
