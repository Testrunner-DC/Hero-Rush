import type { BattleViewV2, ObserverBattleViewV2 } from "@hero-rush/game-core";

// The lower side is a layout anchor only. Never infer a decision, action or
// private card from it. The public flow only carries a phase identifier.
export function spectatorBoard(state: ObserverBattleViewV2): BattleViewV2 {
  const {kind}=state.flow;
  const priority = state.battle?.priorityPlayer ?? state.turnResponse?.priorityPlayer;
  const flow = {kind, ...(priority == null ? {} : {priority})};
  const [a,b]=state.players;
  return {
    ...state, viewer:0, flow:flow as BattleViewV2["flow"],
    players:[{...a,hand:[],baseCovered:[]},{...b,hand:[],baseCovered:[]}],
    pendingDecision:null, decisionCards:[], legalActions:[], availableActions:[],
  };
}
