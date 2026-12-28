import { attachmentIssueV2 } from "../../effects/attachmentRules";
import { eventOf, faceUpRoles, hasFeature, useKey } from "../../effects/selectors";
import { turnModifier } from "../../effects/combinations";
import type { GameStateV2, PlayerIndex } from "../../model";
import { type EffectDefinitionV2 } from "../../effects/registry";

export function attachmentCards(state: GameStateV2, actor: PlayerIndex): string[] {
  return faceUpRoles(state, actor).flatMap((host) => state.attachments[host] ?? []);
}

export function allFaceUpCards(state: GameStateV2, actor: PlayerIndex): string[] {
  return [...faceUpRoles(state, actor), ...attachmentCards(state, actor)];
}

export const modifier = turnModifier("promo", "delta");

export type TriggerFilter = NonNullable<EffectDefinitionV2["eventFilter"]>;

export const sourceAttached: TriggerFilter = (_state, _actor, source, context) =>
  eventOf(context, "CARD_ATTACHED")?.cardId === source;

export const followedHostToRetreat: TriggerFilter = (_state, _actor, source, context) =>
  eventOf(context, "CARDS_RETREATED")?.followedAttachmentCardIds?.includes(source) ?? false;

export const hostAttacked: TriggerFilter = (state, _actor, source, context) => {
  const host = Object.entries(state.attachments).find(([, cards]) => cards.includes(source))?.[0];
  return Boolean(host && eventOf(context, "ATTACK_DECLARED")?.attackerId === host);
};

export const sourceSummoned: TriggerFilter = (_state, _actor, source, context) =>
  eventOf(context, "CHARACTER_SUMMONED")?.cardId === source;

export const ownWebPlaced: TriggerFilter = (state, actor, _source, context) => {
  const event = eventOf(context, "CHARACTER_PLACED");
  return Boolean(event?.actor === actor && hasFeature(state, event.cardId, "蛛网"));
};

// SP01-021 reads "card"; SP01-063 reads "character" and uses ownWebPlaced only.
export const ownWebCardPlaced: TriggerFilter = (state, actor, source, context) => {
  const attached = eventOf(context, "CARD_ATTACHED");
  return attached ? attached.enteredFor === actor && hasFeature(state, attached.cardId, "蛛网")
    : ownWebPlaced(state, actor, source, context);
};

// Both printed triggers finish their optional first step before selecting the
// mandatory Machine. An empty legal pool ends only this continuation (304.1.d).
export function machineContinuation(cardNo: string, effectId: string, trigger: "CARDS_DISCARDED" | "CARD_PLACED_FIELD_BY_EFFECT"): EffectDefinitionV2 {
  return {
    cardNo, effectId, trigger, continuation: true, sourceZones: ["field", "base"],
    label: "结附撤退区机械", ruleRefs: ["301.25", "301.38", "304.1"],
    contract: { cost: "none", target: "one-own-machine-in-retreat", resolution: "attach-machine-to-self", duration: "instant" },
    eventFilter: (_state, _actor, source, context) => {
      const event = context?.triggerEvent;
      if (event?.type !== trigger || event.sourceCardId !== source) return false;
      return event.type === "CARDS_DISCARDED" ? event.cardIds.length === 3
        : event.cardId === source && event.fromZone === "retreat";
    },
    targeting: (state, actor, source) => ({
      choices: machineTargets(state, actor, source), min: 1, max: 1, prompt: "选择撤退区 1 张【机械】角色结附于此卡",
    }),
    buildOperations: (_state, _actor, source, [cardId]) => [{ kind: "ATTACH", cardId, hostCardId: source, sourceCardId: source }],
  };
}

function machineTargets(state: GameStateV2, actor: PlayerIndex, source: string) {
  return state.players[actor].retreat.filter(id =>
    hasFeature(state, id, "机械") && !attachmentIssueV2(state, id, source));
}

export const stateRetreatBySource: TriggerFilter = (_state, _actor, source, context) => {
  const event = eventOf(context, "CARDS_RETREATED");
  return event?.reason === "state" && event.sourceCardId === source && !!event.directTargetId && event.cardIds.includes(event.directTargetId);
};

export function retreatThenDrawOne(effectId: string): EffectDefinitionV2["buildOperations"] {
  return (_state, actor, source, selected) => [
    { kind: "RETREAT", cardIds: [selected[0]] },
    { kind: "DRAW", actor, count: 1, sourceCardId: source, requiresPreviousSuccess: true },
    { kind: "MARK_EFFECT_USED", key: useKey(source, effectId), requiresPreviousSuccess: true },
  ];
}
