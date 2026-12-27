import type { Card } from "../../types/card";

/** Empty English headings explicitly mark a blank print. Only older catalogs need prose. */
export function hasPrintedEffectV2(card: Pick<Card, "abilityKinds" | "card_type" | "effect">): boolean {
  if (card.abilityKinds != null) return card.abilityKinds.trim().length > 0;
  const legacy = (card.effect ?? "").trim();
  return legacy.length > 0 && !(card.card_type === 2 && legacy === "-");
}
