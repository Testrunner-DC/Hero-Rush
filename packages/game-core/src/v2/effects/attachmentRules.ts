import { movementBlockedV2 } from "../battleTargetRules";
import { cardControllerV2 } from "../control";
import type { GameStateV2, PlayerIndex } from "../model";
import { conflictsWithUniqueV2, uniqueConflict } from "./keywords";
import type { EffectDefinitionV2 } from "./registry";
import { useKey } from "./selectors";

// 301.25, 305.6. A follower changes controller with its host, not owner.
// Recheck in the atom, since a preceding placement can change the receiving side.
export function attachmentIssueV2(state: GameStateV2, card: string, host: string): string | null {
  if (!state.cards[card] || !state.cards[host]) return "结附卡或宿主不存在";
  if (card === host) return "卡牌不能结附到自身";
  if (state.players.some(p => p.baseCovered.includes(card))) return "盖卡不能直接结附";
  if (state.attachments[host]?.includes(card)) return "不能再次结附到原宿主";
  if (movementBlockedV2(state, card)) return "禁止移动的卡牌不能进行结附移动";
  const receiver = cardControllerV2(state, host);
  if (receiver !== null && conflictsWithUniqueV2(state, receiver, card)) return uniqueConflict;
  return null;
}

type Pair = [card: string, host: string];
type Input = (state: GameStateV2, actor: PlayerIndex, source: string) => Pair[];

// Both ends must belong to the same legal pair, in either click order.
export function attachmentPairs(effectId: string, candidates: Input, prompt: string) {
  const pairs: Input = (state, actor, source) =>
    candidates(state, actor, source).filter(([card, host]) => !attachmentIssueV2(state, card, host));
  function find(state: GameStateV2, actor: PlayerIndex, source: string, ids: readonly string[]) {
    return ids.length === 2 && pairs(state, actor, source).find(([card, host]) => ids.includes(card) && ids.includes(host));
  }
  return {
    available: (state: GameStateV2, actor: PlayerIndex, source: string) =>
      !state.usage.effectUseKeysThisTurn.includes(useKey(source, effectId)) && pairs(state, actor, source).length > 0,
    selection: {
      targeting(state, actor, source) {
        const legal = pairs(state, actor, source);
        const choices = [...new Set([...legal.map(([card]) => card), ...legal.map(([, host]) => host)])];
        return { choices, min: 2, max: 2, prompt, choiceKind: "mixed" };
      },
      validateTargets: (state, actor, source, ids) => find(state, actor, source, ids) ? null : prompt,
      buildOperations(state, actor, source, ids) {
        const pair = find(state, actor, source, ids);
        if (!pair) return [];
        return [
          { kind: "ATTACH", cardId: pair[0], hostCardId: pair[1], sourceCardId: source },
          { kind: "MARK_EFFECT_USED", key: useKey(source, effectId), requiresPreviousSuccess: true },
        ];
      },
    } satisfies Pick<EffectDefinitionV2, "targeting" | "validateTargets" | "buildOperations">,
  };
}
