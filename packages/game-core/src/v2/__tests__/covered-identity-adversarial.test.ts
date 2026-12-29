import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import type { CardDatabase } from "../../types/card";
import { applyAtomicOperationsV2, createGameV2, executeCommandV2, projectBattleViewV2 } from "../index";
import { effectSourceZoneV2 } from "../control";
import { summonPaymentValueV2 } from "../summonRules";

const { cards } = JSON.parse(readFileSync(new URL("../../../../../public/cards.json", import.meta.url), "utf8")) as CardDatabase;
const prints = cards.filter(card => card.card_type === 1);
const fillers = [...new Map(prints.filter(card => card.attribute === 1).map(card => [card.name, card])).values()];
const rushDeck = Array(9).fill(cards.find(card => card.card_type === 2)!.id);

// 301.21, 301.22 and 303.2.a.3.1.3. Probe the face-down identity in isolation,
// including alternate prints. Expected permissions never come from the action list.
it.each(prints)("$id 盖放后无角色移动和效果权限，号召素材只按 1 计算", print => {
  const mainDeck = [print.id, ...fillers.filter(card => card.name !== print.name).slice(0, 49).map(card => card.id)];
  const player = { name: "probe", mainDeck, rushDeck };
  const state = createGameV2({ matchId: "covered", seed: print.id, players: [player, player], cardDefinitions: cards });
  const actor = state.activePlayer;
  state.status = "playing";
  state.decision = null;
  state.flow = { kind: "ACTION", actor };
  for (const seat of state.players) seat.deck.push(...seat.hand.splice(0));
  const own = state.players[actor];
  const index = own.deck.findIndex(id => state.cards[id].definitionId === print.id);
  expect(index).toBeGreaterThanOrEqual(0);
  const [cardId] = own.deck.splice(index, 1);
  own.baseCovered.push(cardId);

  expect(effectSourceZoneV2(state, actor, cardId)).toBeNull();
  expect(summonPaymentValueV2(state, actor, cardId)).toBe(1);
  expect(projectBattleViewV2(state, actor, "probe").legalActions).toEqual([]);
  expect(projectBattleViewV2(state, actor === 0 ? 1 : 0, "probe").players[actor])
    .toMatchObject({ baseCovered: [], baseCoveredCount: 1 });
  expect(executeCommandV2(state, {
    actor, commandId: "forged", expectedRevision: state.revision,
    command: { type: "MOVE_BATTLE_BASE", cardId, from: "base", destination: "vanguard" },
  })).toMatchObject({ ok: false, code: "INVALID_SOURCE" });
  const result = applyAtomicOperationsV2(state, [{ kind: "MOVE_BATTLE_BASE", cardId, destination: "rear" }]);
  expect(result.events).toEqual([]);
  expect(result.state.players[actor].baseCovered).toEqual([cardId]);
  expect(result.state.players[actor].field.rear).toEqual([]);
});
