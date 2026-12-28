import type { CardInstanceIdV2, GameStateV2, OfficialKeywordV2 } from "../model";
import { controlledFaceUpCardsV2 } from "../control";
import { OFFICIAL_KEYWORD_CATALOG_V2, type KeywordRuleAtomV2 } from "./keywordCatalog";
import { effectiveKeywordsV2 } from "./effectiveValues";

export { effectiveKeywordsV2 };
export {
  OFFICIAL_KEYWORD_CATALOG_V2, printedAbilitiesV2, extractPrintedKeywordsV2,
  type KeywordRuleAtomV2, type OfficialKeywordDescriptorV2,
} from "./keywordCatalog";

export function hasKeywordV2(state: GameStateV2, cardId: CardInstanceIdV2, keyword: OfficialKeywordV2): boolean {
  return effectiveKeywordsV2(state, cardId).includes(keyword);
}

// 201.7 and 305.6 apply across reprints, even when the card numbers differ.
export function samePrintedNameV2(state: GameStateV2, a: string, b: string): boolean {
  const left = state.cards[a], right = state.cards[b];
  return !!left && !!right && (left.cardNo === right.cardNo || (!!left.name && left.name === right.name));
}

export function conflictsWithUniqueV2(state: GameStateV2, actor: 0 | 1, incoming: string,
  controlled = controlledFaceUpCardsV2(state, actor)): boolean {
  return controlled.some(id => id !== incoming && samePrintedNameV2(state, id, incoming)
    && (hasKeywordV2(state, id, "unique") || hasKeywordV2(state, incoming, "unique")));
}

export function keywordRuleAtomsForCardV2(state: GameStateV2, cardId: CardInstanceIdV2): KeywordRuleAtomV2[] {
  const keywords = new Set(effectiveKeywordsV2(state, cardId));
  return OFFICIAL_KEYWORD_CATALOG_V2.filter((item) => keywords.has(item.keyword)).map((item) => item.atom);
}

export function attackOpportunityLimitV2(state: GameStateV2, cardId: CardInstanceIdV2): 1 | 2 {
  return hasKeywordV2(state, cardId, "combo") || (state.usage.characterOnlyAdditionalAttackCardIds ?? []).includes(cardId) ? 2 : 1;
}

export function consumedAttackOpportunitiesV2(state: GameStateV2, cardId: CardInstanceIdV2): number {
  return state.battle?.attackedCardIds.filter((id) => id === cardId).length ?? 0;
}
