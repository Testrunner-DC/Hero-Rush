import type { EffectDefinitionV2, GameEventV2, GameStateV2, PlayerIndex } from "../index";

export interface AdversarialFixture {
  game: GameStateV2;
  actor: PlayerIndex;
  enemy: PlayerIndex;
  host: string;
  source: string;
  side: GameStateV2["players"][number];
  foe: GameStateV2["players"][number];
}

export function setupBpFixture(def: EffectDefinitionV2, ctx: AdversarialFixture, zone: string) {
  const { game, source, host, side, foe, enemy } = ctx;
  const cards = game.cards;
  const target = foe.field.vanguard[0];
  switch (def.cardNo) {
    case "BP02-001": cards[target].power = 1000; break;
    case "BP02-003":
      Object.assign(cards[host], { cardNo: "BP02-005", features: ["雷霆特攻队"] });
      break;
    case "BP02-008": Object.assign(cards[target], { level: 1, printedKeywords: ["intercept"] }); break;
    case "BP02-014": side.baseCards.push(side.deck.pop()!); break;
    case "BP02-015": cards[side.retreat[0]].name = "浩克"; break;
    case "BP02-016": Object.assign(cards[host], { level: 3, attribute: 2 }); break;
    case "BP02-017": cards[host].attribute = 2; break;
    case "BP02-023": if (zone === "hand") side.field.rear.push(...side.field.vanguard.splice(0)); break;
    case "BP02-024":
      if (zone === "hand") side.deck.push(...side.hand.splice(0, side.hand.length - 4));
      cards[host].level = 4;
      break;
    case "BP02-027":
      if (zone === "field" && !side.field.rear.length) side.field.rear.push(...side.field.flankLeft.splice(0));
      break;
    case "BP02-029": cards[host].level = 4; break;
    case "BP02-031": if (def.effectId === "asgard-fallen") side.deck.push(...(game.attachments[source] ?? []).splice(0)); break;
    case "BP02-032": cards[side.hand[0]].name = "毁灭机器人"; break;
    case "BP02-040": cards[side.hand[0]].features = ["瓦坎达"]; break;
    case "BP02-041":
      if (zone === "hand") foe.deck.push(...foe.baseCovered.splice(0));
      cards[host].level = 12;
      break;
    case "BP02-043": cards[side.deck[0]].name = "新角色"; break;
    case "BP02-047": if (side.baseCovered.length) cards[side.baseCovered[0]].level = side.baseCards.length + side.baseCovered.length + (game.attachments[source]?.length ?? 0); break;
    case "BP02-055": cards[side.retreat[5]].attribute = 6; break;
    case "BP02-056": cards[host].features = ["X战警"]; break;
    case "BP02-057": cards[target].range = 4; break;
    case "BP02-061": while (side.void.length < 6) side.void.push(side.deck.pop()!); break;
    case "BP02-064": cards[host].name = "神奇先生 隐形女"; break;
    case "BP02-065": cards[target].range = 0; break;
    case "BP02-070": cards[side.retreat[6]].name = "美国队长"; break;
    case "BP02-071": for (const card of side.hand) cards[card].name = "反浩克装甲"; break;
    case "BP02-072": cards[target].level = 12; break;
    case "BP02-073": cards[side.retreat[0]].name = "惊奇队长"; break;
    case "BP02-074": cards[host].features = cards[side.void[0]].features = ["黑暗教团"]; break;
    case "BP02-075":
      while (side.void.length < 5) {
        const card = side.deck.pop()!;
        side.void.push(card);
        Object.assign(cards[card], { level: 1, attribute: 1, power: 3000 });
      }
      break;
    case "BP02-076": cards[host].name = "毁灭机器人"; break;
    case "BP02-077":
      if (def.trigger !== "END_TRIGGERS_PROCESSED") {
        game.activePlayer = enemy;
        game.flow = { kind: "ACTION", actor: enemy };
        cards[side.retreat[0]].name = "毁灭机器人";
      } else if (zone === "base") cards[host].name = "毁灭机器人";
      break;
    case "BP02-080": cards[side.retreat[0]].name = "海拉"; break;
    case "BP02-081":
      cards[side.hand[0]].name = "毁灭机器人";
      side.deck.push(side.hand.pop()!);
      break;
    case "BP02-082": foe.deck.push(...foe.field.rear.splice(0)); break;
    case "BP02-091": case "BP02-092":
      for (const id of side.retreat.slice(0, 3)) cards[id].name = "「原型机」毁灭机器人";
      break;
  }
}

export function bpEvents(def: EffectDefinitionV2, ctx: AdversarialFixture): GameEventV2[] {
  const { actor, game, side, source } = ctx;
  const type = def.trigger;
  if (type === "CARDS_BANISHED") {
    const card = def.cardNo === "BP02-050" || def.cardNo === "BP02-054" ? source : side.void[0];
    return [{ type, sourceCardId: source, cardIds: [card], ...(def.cardNo === "BP02-054" ? { fromRetreatCardIds: [card] } : { fromFieldCardIds: [card] }) }];
  }
  if (type === "CARDS_REVEALED") {
    const instanceId = def.cardNo === "BP02-026" ? source : def.cardNo === "BP02-027" ? side.hand[3] : def.cardNo === "BP02-043" ? side.deck[0] : side.hand[0];
    return [{ type, sourceCardId: source, cards: [{ instanceId, definitionId: game.cards[instanceId].definitionId }],
      ...(side.hand.includes(instanceId) ? { fromHandCardIds: [instanceId] } : {}) }];
  }
  if (type === "CARDS_RETURNED_TO_HAND") return [{ type, sourceCardId: source, cardIds: [side.hand[0]] }];
  if (type === "CARD_MOVED_TO_DECK_BOTTOM") return [{ type, actor, sourceCardId: source, cardId: side.deck.at(-1)! }];
  if (type === "CARD_PLACED_FIELD_BY_EFFECT" && def.cardNo === "BP02-077") {
    return [{ type, actor, cardId: ctx.host, sourceCardId: source, fromZone: "retreat", destination: "vanguard", contextValue: 1 }];
  }
  if (type === "CARDS_RETREATED") {
    const card = def.cardNo === "BP02-063" ? side.retreat[6] : def.cardNo === "BP02-085" ? source : side.retreat[0];
    return [{ type, cardIds: [card], reason: "battle", fromFieldCardIds: [card], fromFieldZones: { [card]: "vanguard" } }];
  }
  return [];
}
