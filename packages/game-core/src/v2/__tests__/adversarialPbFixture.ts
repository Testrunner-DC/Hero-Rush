import type { EffectDefinitionV2, GameEventV2 } from "../index";
import type { AdversarialFixture } from "./adversarialBpFixture";

export function setupPbFixture(def: EffectDefinitionV2, {game, source, host, side, foe}: AdversarialFixture, zone: string) {
  if (zone === "covered") return;
  const cards = game.cards;
  switch (def.cardNo) {
    case "EB01-014": for (const c of side.retreat) cards[c].features = ["蛛网"]; break;
    case "PB02-001": game.attachments[source].push(side.deck.pop()!); break;
    case "PB02-002": foe.timeline.push(foe.rushDeck.pop()!); break;
    case "PB02-004": cards[host].power = 6500 - cards[side.field.flankRight[0]].power; break;
    case "PB02-011": side.timeline.push(...side.rushDeck.splice(0, 2)); break;
    case "PB02-013": cards[side.retreat[0]].name = "惊奇队长"; break;
    case "PB02-017":
      cards[side.retreat[0]].attribute = 5;
      foe.deck.push(...foe.field.flankRight.splice(0), ...foe.field.rear.splice(0), ...foe.field.flankLeft.splice(0));
      break;
    case "PB02-019":
      side.deck.push(...side.field.vanguard.splice(0), ...game.attachments[host], ...side.field.flankRight.splice(0));
      delete game.attachments[host];
      cards[foe.field.vanguard[0]].level = 1;
      break;
  }
  if (/^PB02-00[138]$/.test(def.cardNo)) cards[side.retreat[0]].features = ["银河护卫队"];
}

export function pbEvents(def: EffectDefinitionV2, {actor, enemy, source, side, foe}: AdversarialFixture): GameEventV2[] {
  const c = side.retreat[0];
  switch (def.cardNo) {
    case "EB01-014": return [
      { type: "CARDS_BANISHED", sourceCardId: source, cardIds: side.retreat.slice(0, 5), fromRetreatCardIds: side.retreat.slice(0, 5) },
      { type: "CARD_PLACED_FIELD_BY_EFFECT", sourceCardId: source, actor, cardId: source, fromZone: "hand", destination: "flankLeft" },
    ];
    case "PB02-001": return [{ type: "CARDS_DISCARDED", sourceCardId: source, cardIds: [c] }];
    case "PB02-003": return [{ type: "CARDS_RETREATED", cardIds: [c], reason: "battle", fromFieldCardIds: [c], fromFieldZones: { [c]: "rear" } }];
    case "PB02-008": return [{ type: "CARDS_DISCARDED", sourceCardId: source, cardIds: side.retreat.slice(0, 3) }];
    case "PB02-011": return [
      { type: "CHARACTER_PLACED", actor: enemy, cardId: foe.field.vanguard[0], placementKind: "effect", destination: "vanguard" },
      { type: "CARDS_BANISHED", sourceCardId: source, cardIds: side.void, fromRetreatCardIds: side.void },
    ];
    case "PB02-012": return [{ type: "ATTACK_DECLARED", actor, attackerId: source, target: { kind: "character", cardId: foe.field.vanguard[0] } }];
    default: return [];
  }
}
