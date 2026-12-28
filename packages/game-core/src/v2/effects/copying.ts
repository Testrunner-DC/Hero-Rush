import { effectNumberV2 } from "../cards/reprints";
import type { CardInstanceIdV2, GameStateV2 } from "../model";

export function effectCardNosForInstanceV2(state: GameStateV2, cardId: CardInstanceIdV2): string[] {
  const printed = effectNumberV2(state.cards[cardId]?.cardNo);
  if (!state.effectCopies?.length) return printed ? [printed] : [];
  return [...new Set([...(printed ? [printed] : []), ...(state.effectCopies ?? []).filter((copy) => copy.targetCardId === cardId).map((copy) => effectNumberV2(copy.copiedCardNo))])];
}

export function cardHasEffectIdentityV2(state: GameStateV2, cardId: CardInstanceIdV2, cardNo: string): boolean {
  return effectCardNosForInstanceV2(state, cardId).includes(cardNo);
}
