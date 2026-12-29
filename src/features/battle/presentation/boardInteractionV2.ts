import type { BattleViewV2, FieldZoneV2 } from "@hero-rush/game-core";
import type { GameCommandV2Message } from "@hero-rush/protocol";

type ClickIntent = "select" | "adjust" | GameCommandV2Message | null;

// Highlights and clicks consume the same recipient projection. A pending
// choice owns the click even if the surrounding response step is still visible.
export function boardInteraction(view: BattleViewV2) {
  const { viewer, pendingDecision, flow, activePlayer, availableActions } = view;
  const player = view.players[viewer];
  const actions = pendingDecision ? [] : view.legalActions;
  const attackAction = actions.find(action => action.type === "DECLARE_ATTACK");
  const legalSourceIds = new Set(actions.flatMap(action => {
    if (action.type === "DECLARE_ATTACK") return [action.attackerId];
    if ("cardId" in action) return [action.cardId];
    if ("sourceCardId" in action) return [action.sourceCardId];
    return [];
  }));
  const attackTargetCardIds = new Set(attackAction?.targets.flatMap(target =>
    target.kind === "character" ? [target.cardId] : []) ?? []);
  const responsePriority = flow.kind === "BATTLE_RESPONSE" || flow.kind === "TURN_RESPONSE" ? flow.priority : null;
  const adjustingBattleLayout = !pendingDecision && flow.kind === "BATTLE_ADJUST"
    && activePlayer === viewer && availableActions.includes("SUBMIT_BATTLE_LAYOUT");

  function selectableCards() {
    if (pendingDecision) {
      return new Set<string>(pendingDecision.actor === viewer && pendingDecision.kind !== "MULLIGAN"
        && availableActions.includes("ANSWER_DECISION") ? pendingDecision.choices : []);
    }
    if (adjustingBattleLayout) return new Set(Object.values(player.field).flat().map(card => card.instanceId));
    if (flow.kind === "BATTLE_FLANK_CHOICE") {
      return new Set(activePlayer === viewer && availableActions.includes("CHOOSE_FLANK_ATTACKER")
        ? flow.choices.flatMap(zone => player.field[zone].map(card => card.instanceId)) : []);
    }
    return new Set([...legalSourceIds, ...attackTargetCardIds]);
  }

  const selectable = selectableCards();
  function click(instanceId: string, attackerSelected = false): ClickIntent {
    if (!selectable.has(instanceId)) return null;
    if (pendingDecision) return "select";
    if (adjustingBattleLayout) return "adjust";
    if (flow.kind === "BATTLE_FLANK_CHOICE") {
      const zone = flow.choices.find(candidate => player.field[candidate].some(card => card.instanceId === instanceId));
      return zone ? { type: "CHOOSE_FLANK_ATTACKER", zone } : null;
    }
    const target = attackAction?.targets.find(t => t.kind === "character" && t.cardId === instanceId);
    return target && attackAction ? attackerSelected ? { type: "DECLARE_ATTACK", attackerId: attackAction.attackerId, target } : null : "select";
  }

  function breach(zone: FieldZoneV2): GameCommandV2Message | null {
    const target = attackAction?.targets.find(t => t.kind === "breach" && t.zone === zone);
    return target && attackAction ? { type: "DECLARE_ATTACK", attackerId: attackAction.attackerId, target } : null;
  }

  return { selectable, legalSourceIds, attackAction, attackTargetCardIds, responsePriority, adjustingBattleLayout, click, breach };
}

export function canAutoPass(view: BattleViewV2) {
  const { flow, viewer, availableActions, legalActions, pendingDecision, status } = view;
  return status === "playing" && !pendingDecision && (flow.kind === "BATTLE_RESPONSE" || flow.kind === "TURN_RESPONSE")
    && flow.priority === viewer && availableActions.includes("PASS_PRIORITY") && !legalActions.length;
}
