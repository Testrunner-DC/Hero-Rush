import { readFileSync } from "node:fs";
import { createGameV2, projectBattleViewV2 } from "../../packages/game-core/dist/index.js";

export function fixture() {
  const data = name => JSON.parse(readFileSync(new URL("../../public/" + name + ".json", import.meta.url), "utf8"));
  const deck = { mainDeck: data("precon_sd03").cards, rushDeck: Array(9).fill("SD03-019-U") };
  const game = structuredClone(createGameV2({ matchId: "overlay", seed: "overlay", cardDefinitions: data("cards").cards,
    players: [{ ...deck, name: "A" }, { ...deck, name: "B" }] }));
  const actor = game.activePlayer;
  const opening = projectBattleViewV2(game, actor, "test");
  const side = game.players[actor];
  const enemy = game.players[1 - actor];
  side.field.vanguard.push(side.deck.pop());
  side.field.rear.push(side.deck.pop());
  side.retreat.push(side.deck.pop());
  enemy.field.vanguard.push(enemy.deck.pop());
  const id = side.hand[0];
  Object.assign(game, { status: "playing", decision: null, flow: { kind: "ACTION", actor } });
  const view = structuredClone(projectBattleViewV2(game, actor, "test"));
  const summon = { type: "SUMMON_CHARACTER", cardId: id, destinations: ["base", "flankRight"] };
  const deploy = { type: "DEPLOY_BASE", cardId: id };
  view.legalActions = [summon, deploy];
  return { actor, opening, view, id, summon, deploy, front: side.field.vanguard[0],
    rear: side.field.rear[0], enemy: enemy.field.vanguard[0] };
}
