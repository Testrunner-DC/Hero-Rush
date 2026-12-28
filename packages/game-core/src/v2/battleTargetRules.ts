import { cardHasEffectIdentityV2 } from "./effects/copying";
import { isCardEffectSuppressedV2, isCardProtectedFromCharacterEffectV2 } from "./effects/suppression";
import type { AttackTargetV2, FieldZoneV2, GameStateV2, PlayerIndex } from "./model";

import { effectiveValueV2 } from "./effects/effectiveValues";
import { battleFieldZonesV2, locateBattleFieldCardV2, zoneCardsV2 } from "./fieldSelectors";
export { battleFieldZonesV2, locateBattleFieldCardV2 } from "./fieldSelectors";

// 301.51 records becoming a target, regardless of how the target was chosen.
export function recordAttackTargetV2(usage: GameStateV2["usage"], target: AttackTargetV2) {
  return target.kind === "character"
    ? { ...usage, attackedTargetCardIdsThisTurn: [...usage.attackedTargetCardIdsThisTurn, target.cardId] }
    : usage;
}

function battleRankV2(owner: PlayerIndex, zone: FieldZoneV2, activePlayer: PlayerIndex): number {
  const own = owner === activePlayer;
  if (own && zone === "rear") return 0;
  if (own && zone === "vanguard") return 2;
  if (zone === "flankLeft" || zone === "flankRight") return own ? 1 : 4;
  if (zone === "vanguard") return 3;
  return 5;
}

export function battleDistanceV2(
  activePlayer: PlayerIndex,
  attackerZone: FieldZoneV2,
  targetOwner: PlayerIndex,
  targetZone: FieldZoneV2,
): number {
  return Math.abs(
    battleRankV2(activePlayer, attackerZone, activePlayer)
      - battleRankV2(targetOwner, targetZone, activePlayer),
  );
}

/** BP01-049 changes only this character pair's distance. Rear breaches use the board distance. */
export function attackDistanceV2(
  state: GameStateV2, actor: PlayerIndex, attackerId: string, attackerZone: FieldZoneV2,
  target: AttackTargetV2, targetZone: FieldZoneV2,
): number {
  const defender = actor === 0 ? 1 : 0;
  if (state.activePlayer === actor && target.kind === "character" && targetZone === "rear"
    && cardHasEffectIdentityV2(state, attackerId, "BP01-049") && !isCardEffectSuppressedV2(state, attackerId)) return 1;
  if (state.battle && state.activePlayer === actor && target.kind === "character" && attackerZone === "vanguard"
    && active(state, target.cardId, "BP02-058")) return 3;
  return battleDistanceV2(actor, attackerZone, defender, targetZone);
}

export function effectiveBattleDistanceV2(state: GameStateV2, attackerId: string, defenderId: string): number {
  const actor = state.activePlayer;
  const enemy = actor === 0 ? 1 : 0;
  if (locateBattleFieldCardV2(state.players[enemy], attackerId)) [attackerId, defenderId] = [defenderId, attackerId];
  const from = locateBattleFieldCardV2(state.players[actor], attackerId);
  const to = locateBattleFieldCardV2(state.players[enemy], defenderId);
  return from && to ? attackDistanceV2(state, actor, attackerId, from, { kind: "character", cardId: defenderId }, to) : Infinity;
}

function active(state: GameStateV2, id: string, no: string) {
  return cardHasEffectIdentityV2(state, id, no) && !isCardEffectSuppressedV2(state, id);
}

function rearLocked(state: GameStateV2, id: string) {
  return state.players.some((side, seat) => {
    if (!side.field.rear.includes(id)) return false;
    const enemies = Object.values(state.players[seat === 0 ? 1 : 0].field).flat();
    return zoneCardsV2(state, enemies).some(source => active(state, source, "PB02-007")
      && !isCardProtectedFromCharacterEffectV2(state, id, source, c => effectiveValueV2(state, c, "level"))
      && enemies.some(other => other !== source && state.cards[other].features.some(f => f.includes("银河护卫队"))));
  });
}

export function movementBlockedV2(state: GameStateV2, id: string) {
  return state.usage.movementBlockedCardIds.includes(id) || rearLocked(state, id)
    || (active(state, id, "PB02-007") && state.players.some(p => zoneCardsV2(state, Object.values(p.field).flat()).includes(id)));
}

/** Check both entry into the attack sequence and the current target window. */
export function attackBlockedV2(state: GameStateV2, id: string): boolean {
  return state.usage.attackBlockedCardIds.includes(id) || rearLocked(state, id)
    || (active(state, id, "BP02-020") && state.players.some(p => locateBattleFieldCardV2(p, id)
      && Object.values(p.field).flat().some(other => other !== id && state.cards[other].name === state.cards[id].name)))
    || (cardHasEffectIdentityV2(state, id, "SD05-007") && !isCardEffectSuppressedV2(state, id));
}

export type AttackTargetRuleIssueV2 =
  | { code: "CARD_CANNOT_ATTACK"; message: string }
  | { code: "INVALID_TARGET"; message: string }
  | { code: "ATTACK_OUT_OF_RANGE"; message: string };

/** Pure attack-target rule shared by commands, effects and atomic target redirection. */
export function attackTargetRuleIssueV2(
  state: GameStateV2,
  actor: PlayerIndex,
  attackerId: string,
  target: AttackTargetV2,
  effectiveRange: (cardId: string) => number,
  hasKeyword: (cardId: string, keyword: "airRaid") => boolean,
  additionalRestriction: (attackerId: string, target: AttackTargetV2) => string | null = () => null,
): AttackTargetRuleIssueV2 | null {
  // A prohibition can be applied after a character has already been given
  // its attack opportunity, including during the response window.
  if (attackBlockedV2(state, attackerId)) {
    return { code: "CARD_CANNOT_ATTACK", message: "该角色本回合不能攻击" };
  }
  const attackerZone = locateBattleFieldCardV2(state.players[actor], attackerId);
  const attacker = state.cards[attackerId];
  const range = effectiveRange(attackerId);
  if (!attackerZone || !attacker || range <= 0) return { code: "CARD_CANNOT_ATTACK", message: "攻击角色不在战区或 R 为 0" };
  if (target.kind === "breach" && state.usage.characterOnlyAdditionalAttackCardIds?.includes(attackerId)) {
    // DECLARE_ATTACK records this opportunity before responses, including any later retargeting.
    const includesCurrent = state.flow.kind === "BATTLE_RESPONSE" || state.flow.kind === "BATTLE_TARGET";
    const used = state.battle?.attackedCardIds.filter(id => id === attackerId).length ?? 0;
    if (used > (includesCurrent ? 1 : 0)) {
      return { code: "INVALID_TARGET", message: "该角色获得的第 2 次攻击机会只能攻击敌方角色" };
    }
  }
  const defender: PlayerIndex = actor === 0 ? 1 : 0;
  let targetZone: FieldZoneV2;
  if (target.kind === "character") {
    const located = locateBattleFieldCardV2(state.players[defender], target.cardId);
    if (!located) return { code: "INVALID_TARGET", message: "目标角色不在敌方战区" };
    targetZone = located;
  } else {
    targetZone = target.zone;
    if (state.players[defender].field[targetZone].length > 0 && !hasKeyword(attackerId, "airRaid")) {
      return { code: "INVALID_TARGET", message: "该战区不是破绽；只有【空袭】可以攻击有角色的战区破绽" };
    }
  }
  const additionalIssue = additionalRestriction(attackerId, target);
  if (additionalIssue) return { code: "INVALID_TARGET", message: additionalIssue };
  return attackDistanceV2(state, actor, attackerId, attackerZone, target, targetZone) > range
    ? { code: "ATTACK_OUT_OF_RANGE", message: "目标超出攻击者 R 范围" }
    : null;
}

export function legalAttackTargetsV2(
  state: GameStateV2,
  actor: PlayerIndex,
  attackerId: string,
  effectiveRange: (cardId: string) => number,
  hasKeyword: (cardId: string, keyword: "airRaid") => boolean,
  additionalRestriction: (attackerId: string, target: AttackTargetV2) => string | null = () => null,
): AttackTargetV2[] {
  const defender: PlayerIndex = actor === 0 ? 1 : 0;
  return battleFieldZonesV2.flatMap((zone): AttackTargetV2[] => {
    const targetId = state.players[defender].field[zone][0];
    return [...(targetId ? [{ kind: "character" as const, cardId: targetId }] : []), { kind: "breach" as const, zone }];
  }).filter((target) => attackTargetRuleIssueV2(state, actor, attackerId, target, effectiveRange, hasKeyword, additionalRestriction) === null);
}
