import { movementTargeting, movementOperation } from "../../effects/battleBaseTargets";
import {
  battleBaseDestinations,
  canMoveByEffect,
  battleRoles,
  eventOf,
  faceUpRoles,
  hasFeature,
  parseZone as parseFieldLocation,
  useKey,
  zoneChoice,
} from "../../effects/selectors";
import { placeOnField, turnModifier } from "../../effects/combinations";
import type { AtomicOperationV2, GameStateV2, PlayerIndex } from "../../model";
import { type EffectDefinitionV2 } from "../../effects/registry";

export const swappableBattleRoles = (state: GameStateV2, actor: PlayerIndex) =>
  battleRoles(state, actor).filter(id => canMoveByEffect(state, id));

export const boardPlacementOperation = (cardId: string, sourceCardId: string, choice: string): AtomicOperationV2 =>
  placeOnField(cardId, parseFieldLocation(choice), sourceCardId);

export const battleBaseMoveChoices = (state: GameStateV2, actor: PlayerIndex, cardId: string): string[] =>
  battleBaseDestinations(state, actor, cardId).map(zoneChoice);

export const modifier = turnModifier("bp01", "delta");

export const summonedSelf: NonNullable<EffectDefinitionV2["eventFilter"]> = (_state, actor, source, context) => {
  const event = eventOf(context, "CHARACTER_SUMMONED");
  return event?.actor === actor && event.cardId === source;
};

export function revealThenKeepOne(
  cardNo: string, revealId: string, selectId: string, name: string, feature: "人类" | "机械",
): EffectDefinitionV2[] {
  const ruleRefs = ["301.12", "301.13", "301.32", "304.1"];
  return [
    {
      cardNo, effectId: revealId, label: `${name}·展示卡组顶`, trigger: "CHARACTER_SUMMONED",
      sourceZones: ["field", "base"], ruleRefs: [...ruleRefs],
      contract: { cost: "none", target: "own-deck-top-up-to-three", duration: "instant" },
      eventFilter: summonedSelf,
      condition: (state, actor) => state.players[actor].deck.length > 0,
      buildOperations: (state, actor, source) => [
        { kind: "REVEAL", cardIds: state.players[actor].deck.slice(0, 3), sourceCardId: source },
      ],
    },
    {
      cardNo, effectId: selectId, follows: revealId, label: `${name}·${feature}入手`, trigger: "CARDS_REVEALED",
      sourceZones: ["field", "base"], ruleRefs,
      contract: { cost: "none", duration: "instant" },
      eventFilter: (_state, _actor, source, context) => eventOf(context, "CARDS_REVEALED")?.sourceCardId === source,
      targeting: (state, _actor, _source, context) => {
        const shown = eventOf(context, "CARDS_REVEALED")!.cards.map((item) => item.instanceId);
        const choices = shown.filter((id) => hasFeature(state, id, feature));
        const count = choices.length ? 1 : 0;
        const prompt = count ? `选择展示卡中 1 张【${feature}】角色加入手牌` : `展示卡中没有【${feature}】角色，全部舍弃`;
        return { choices, min: count, max: count, prompt };
      },
      buildOperations: (_state, _actor, _source, selected, context) => {
        const shown = eventOf(context, "CARDS_REVEALED")!.cards.map((item) => item.instanceId);
        const remaining = shown.filter((id) => id !== selected[0]);
        const operations: AtomicOperationV2[] = [];
        if (selected[0]) operations.push({ kind: "MOVE_TO_HAND", cardIds: [selected[0]] });
        if (remaining.length) operations.push({ kind: "DISCARD", cardIds: remaining });
        return operations;
      },
    },
  ];
}

export function mk44Attach(cardNo: string, effectId: string, label: string): EffectDefinitionV2 {
  return {
    cardNo, effectId, label, activation: "response", usage: "turn_once",
    sourceZones: ["field", "base"], ruleRefs: ["301.14", "301.25", "301.32", "304.2"],
    contract: { cost: "none", duration: "instant" },
    canActivate: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, effectId))
      && faceUpRoles(state, actor).some((id) => id !== source),
    targeting: (state, actor, source) => ({
      choices: faceUpRoles(state, actor).filter((id) => id !== source), min: 1, max: 1,
      prompt: "选择我方场上 1 张角色作为宿主；撤退该角色其他所有结附卡",
    }),
    buildOperations: (state, _actor, source, [hostCardId]) => {
      const others = (state.attachments[hostCardId] ?? []).filter((id) => id !== source);
      const operations: AtomicOperationV2[] = [{ kind: "ATTACH", cardId: source, hostCardId, sourceCardId: source }];
      if (others.length) operations.push({ kind: "RETREAT", cardIds: others, requiresPreviousSuccess: true });
      operations.push({ kind: "MARK_EFFECT_USED", key: useKey(source, effectId), requiresPreviousSuccess: true });
      return operations;
    },
  };
}

export function moveAfterBanish(prompt: string, invalidSelection: string): Pick<EffectDefinitionV2,
  "contract" | "eventFilter" | "condition" | "destinationHint" | "targeting" | "validateTargets" | "buildOperations"
> {
  return {
    contract: { cost: "none", duration: "instant" },
    eventFilter: (_state, _actor, source, context) => eventOf(context, "CARDS_BANISHED")?.sourceCardId === source,
    condition: (state, actor) => faceUpRoles(state, actor).some((id) => battleBaseMoveChoices(state, actor, id).length > 0),
    ...movementTargeting(prompt, invalidSelection),
    buildOperations: (_state, _actor, _source, selected) => [movementOperation(selected)],
  };
}
