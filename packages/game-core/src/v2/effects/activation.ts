import type { GameStateV2, PlayerIndex } from "../model";
import { commandRejectionV2 } from "../commandPolicy";
import { cardControllerV2, effectSourceZoneV2 } from "../control";
import { getEffectForCardInstanceV2 } from "./registry";
import { isCardEffectSuppressedV2 } from "./suppression";
import { normalizeEffectTargetsV2 } from "./targeting";

/** Inspect timing and targets only. Building and resolving operations belongs to execution. */
export function inspectActivationV2(state: GameStateV2, actor: PlayerIndex, sourceCardId: string, effectId: string) {
  if (state.status !== "playing" || state.decision) return commandRejectionV2("INVALID_FLOW", "当前不能起动效果");
  const card = state.cards[sourceCardId];
  if (!card || cardControllerV2(state, sourceCardId) !== actor) return commandRejectionV2("INVALID_SOURCE", "效果来源不由该玩家控制");
  if (isCardEffectSuppressedV2(state, sourceCardId)) return commandRejectionV2("EFFECT_NOT_AVAILABLE", "该卡当前已失去效果");
  const definition = getEffectForCardInstanceV2(state, sourceCardId, effectId);
  if (!definition) return commandRejectionV2("EFFECT_NOT_IMPLEMENTED", "该卡效果尚未进入 V2 可用卡池");
  // Trigger conditions may require a triggerEvent which a manual command cannot supply.
  if (!definition.activation) return commandRejectionV2("EFFECT_NOT_AVAILABLE", "该效果不能主动起动");
  const sourceZone = effectSourceZoneV2(state, actor, sourceCardId);
  if (!sourceZone) return commandRejectionV2("INVALID_SOURCE", "效果来源不在可起动区域");
  if (definition.sourceZones && !definition.sourceZones.includes(sourceZone)) {
    return commandRejectionV2("EFFECT_NOT_AVAILABLE", "效果来源不在允许的区域");
  }
  if (definition.canActivate && !definition.canActivate(state, actor, sourceCardId)) {
    return commandRejectionV2("EFFECT_NOT_AVAILABLE", "该效果的起动条件尚未满足");
  }
  if (definition.condition && !definition.condition(state, actor, sourceCardId)) {
    return commandRejectionV2("EFFECT_NOT_AVAILABLE", "该效果的规则条件尚未满足");
  }

  // 1.02：应对·起动除应对时机外，也能在控制者自己的行动阶段起动。
  const inAction = state.flow.kind === "ACTION"
    && actor === state.activePlayer
    && (definition.activation === "action" || definition.activation === "response");
  const inBattleResponse = state.flow.kind === "BATTLE_RESPONSE"
    && state.flow.priority === actor
    && state.battle?.priorityPlayer === actor
    && definition.activation === "response";
  const inTurnResponse = state.flow.kind === "TURN_RESPONSE"
    && state.flow.priority === actor
    && state.turnResponse?.priorityPlayer === actor
    && definition.activation === "response";
  if (!inAction && !inBattleResponse && !inTurnResponse) {
    return commandRejectionV2("EFFECT_NOT_AVAILABLE", "该效果不能在当前时点起动");
  }
  const activationFlow = inAction ? "action" as const : inBattleResponse ? "battle_response" as const : "turn_response" as const;
  if (definition.targeting) {
    const targeting = normalizeEffectTargetsV2(state, actor, sourceCardId, definition, definition.targeting(state, actor, sourceCardId));
    if (!targeting) {
      return commandRejectionV2("EFFECT_NOT_AVAILABLE", "效果目标配置无效或没有足够的合法目标");
    }
    if (targeting.max > 0) {
      return { ok: true, activationFlow, targeting } as const;
    }
  }
  return { ok: true, activationFlow, targeting: null } as const;
}
