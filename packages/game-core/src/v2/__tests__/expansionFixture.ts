import { readFileSync } from "node:fs";
import { expect } from "vitest";
import type { CardDatabase } from "../../types/card";
import {
  createGameV2,
  collectTriggeredEffectsV2,
  prepareTriggerResolutionV2,
  type GameEventV2,
  effectiveValueV2,
  printedAbilitiesV2,
  executeAuthoritativeCommandV2,
  type GameStateV2,
  type GameCommandV2,
} from "../index";

const { cards } = JSON.parse(readFileSync(new URL("../../../../../public/cards.json", import.meta.url), "utf8")) as CardDatabase;
const deck = { name: "probe", mainDeck: [...new Map(cards.filter(c => c.card_type === 1).map(c => [c.name, c.id])).values()].slice(0, 50),
  rushDeck: Array(9).fill(cards.find(c => c.card_type === 2)!.id) };
export function fixture() {
  const state = createGameV2({ matchId: "auto", seed: "cross", players: [deck, deck], cardDefinitions: cards });
  const actor = state.activePlayer;
  const own = state.players[actor];
  const foe = state.players[actor === 0 ? 1 : 0];
  state.status = "playing";
  state.decision = null;
  state.flow = { kind: "ACTION", actor };
  for (const seat of state.players) seat.deck.push(...seat.hand.splice(0));
  function put(zone: string[], cardNo = "neutral", owner = own) {
    const id = owner.deck.pop()!;
    zone.push(id);
    Object.assign(state.cards[id], { cardNo, name: cardNo, printedKeywords: printedAbilitiesV2(cards.find(c => c.card_no === cardNo)?.abilityKinds ?? ""), range: 3, level: 4,
      power: 5000, features: ["人类", "机械", "蛛网"], attribute: 1 });
    return id;
  }
  function putPrinted(zone: string[], cardNo: string, owner = own) {
    const card = cards.find(c => c.card_no === cardNo && c.card_type === 1);
    if (!card) throw new Error("Unknown character " + cardNo);
    const id = put(zone, cardNo, owner);
    Object.assign(state.cards[id], {
      definitionId: card.id, name: card.name, level: card.cost, range: card.r, power: Number(card.power),
      features: card.feature_text?.split("/") ?? [], attribute: card.attribute,
      hasEffectText: !!card.abilityKinds, effectText: card.abilityKinds ?? "",
    });
    return id;
  }
  return { state, actor, own, foe, put, putPrinted, stat: (id: string, type: "power" | "level" | "range") => effectiveValueV2(state, id, type) };
}

export function play(state: GameStateV2, command: GameCommandV2) {
  const result = executeAuthoritativeCommandV2(state, {
    actor: state.activePlayer, commandId: "test-" + state.revision, expectedRevision: state.revision, command,
  });
  if (!result.ok) throw Error(result.message);
  return result.state;
}

export function answer(state: GameStateV2, ...cardIds: string[]) {
  expect(state.decision?.kind).toBe("EFFECT_TARGETS");
  return play(state, { type: "ANSWER_DECISION", decisionId: state.decision!.id, cardIds });
}

export function trigger(state: GameStateV2, event: GameEventV2) {
  return prepareTriggerResolutionV2(state, collectTriggeredEffectsV2(state, [event])).state;
}

export function accept(state: GameStateV2) {
  expect(state.decision?.kind).toBe("OPTIONAL_EFFECT");
  return play(state, { type: "ANSWER_DECISION", decisionId: state.decision!.id, cardIds: ["resolve"] });
}
