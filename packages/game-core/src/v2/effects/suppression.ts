import { cardControllerV2, isAttachmentV2 } from "../control";
import type { CardInstanceIdV2, GameStateV2 } from "../model";
import { cardHasEffectIdentityV2 } from "./copying";

/** Shared rule predicate for effects such as SP01-067 Anti-Venom. */
export function isCardEffectSuppressedV2(state: GameStateV2, cardId: CardInstanceIdV2): boolean {
  const muted = (id: string) => !!state.usage.suppressedCardIds?.includes(id);
  const silencesAttachments = (id: string) => !muted(id)
    && (cardHasEffectIdentityV2(state, id, "BP02-011") || cardHasEffectIdentityV2(state, id, "BP02-044"));
  if (muted(cardId)) return true;
  if (state.attachments[cardId]?.length && !silencesAttachments(cardId)
    && state.attachments[cardId].some(id => !muted(id) && cardHasEffectIdentityV2(state, id, "SP01-067"))) return true;
  return Object.entries(state.attachments).some(([host, ids]) => ids.includes(cardId) && silencesAttachments(host));
}

/** Shared immunity predicate. Character-effect immunity never blocks a card's own effect. */
export function isCardProtectedFromCharacterEffectV2(
  state: GameStateV2,
  targetCardId: CardInstanceIdV2,
  sourceCardId: CardInstanceIdV2,
  level: number | ((id: string) => number),
): boolean {
  const source = state.cards[sourceCardId];
  if (!source || source.deckKind !== "main" || sourceCardId === targetCardId) return false;
  // Resolve only if a relevant guard is present. Querying every potential
  // source here would recursively evaluate unrelated continuous effects.
  let cached: number | undefined;
  const sourceLevel = () => cached ??= typeof level === "number" ? level : level(sourceCardId);
  const attachmentGuard = Object.entries(state.attachments).some(([hostCardId, attachedIds]) => (
    (hostCardId === targetCardId || attachedIds.includes(targetCardId))
    && attachedIds.some((id) => !isCardEffectSuppressedV2(state, id) && (
      (cardHasEffectIdentityV2(state, id, "SP01-050") && sourceLevel() === 1)
      || (cardHasEffectIdentityV2(state, id, "BP02-083")
        && cardControllerV2(state, sourceCardId) !== cardControllerV2(state, hostCardId) && sourceLevel() === attachedIds.length)))
  ));
  if (attachmentGuard) return true;
  return state.players.some(player => player.baseCards.includes(targetCardId))
    && cardHasEffectIdentityV2(state, targetCardId, "BP01-062") && !isCardEffectSuppressedV2(state, targetCardId) && !isAttachmentV2(state, sourceCardId) && sourceLevel() <= 4;
}
