import type { GameStateV2, ModifierStateV2 } from "../model";
import { cardHasEffectIdentityV2 } from "../effects/copying";
import { isCardEffectSuppressedV2, isCardProtectedFromLevelOneEffectV2 } from "../effects/suppression";

export function attachedRangeReplacementV2(
  state: GameStateV2,
  targetCardId: string,
  type: ModifierStateV2["type"],
): number | null {
  if (type !== "range") return null;
  const cards = state.attachments[targetCardId];
  if (!cards) return null;
  // 301.25.m + 301.41.d: preserve stack order and resume the previous active change.
  for (let i = cards.length - 1; i >= 0; i--) {
    const id = cards[i];
    if (isCardEffectSuppressedV2(state, id) || isCardProtectedFromLevelOneEffectV2(state, targetCardId, id)) continue;
    if (cardHasEffectIdentityV2(state, id, "SD04-001")) return 0;
    if (cardHasEffectIdentityV2(state, id, "SD03-016") || cardHasEffectIdentityV2(state, id, "BP01-081")) return 1;
  }
  return null;
}
