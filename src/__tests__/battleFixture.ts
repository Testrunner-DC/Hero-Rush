import type { BattleViewV2, PlayerViewV2 } from "@hero-rush/game-core";

export function effectView(pendingDecision: BattleViewV2["pendingDecision"] = null): BattleViewV2 {
  const player: PlayerViewV2 = {
    name: "A", hand: [], handCount: 0, deckCount: 1, rushDeckCount: 1,
    baseCards: [], baseCovered: [], baseCoveredCount: 0, timeline: [], retreat: [], void: [], attached: [],
    field: { vanguard: [], flankLeft: [], flankRight: [], rear: [] }, attackedCardIds: [], exhaustedCardIds: [],
  };
  return {
    matchId: "match", rulesetVersion: "1.04", engineVersion: "test", revision: 1, stateHash: "test",
    status: "playing", winner: null, viewer: 0, firstPlayer: 0, activePlayer: 0, turnNumber: 1,
    actionUsage: { summonsUsed: 0, summonLimit: 1, baseDeploymentsUsed: 0, baseDeploymentLimit: 1 },
    players: [player, structuredClone(player)], flow: { kind: "ACTION", actor: 0 }, decisionCards: [], pendingDecision,
    battle: null, turnResponse: null, attachments: {}, availableActions: [], legalActions: [], combat: null,
  };
}
