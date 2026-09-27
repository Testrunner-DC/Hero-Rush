import type { GameEventV2 } from "@hero-rush/game-core";

export type AuthoritativeEffectLabelsV2 = ReadonlyMap<string, string>;

export function authoritativeEffectKeyV2(sourceCardId: string, effectId: string): string {
  return `${sourceCardId}:${effectId}`;
}

export function buildAuthoritativeEffectLabelsV2(events: readonly unknown[]): AuthoritativeEffectLabelsV2 {
  const labels = new Map<string, string>();
  for (const input of events) {
    if (!input || typeof input !== "object") continue;
    const event = input as Partial<GameEventV2> & { sourceCardId?: unknown; effectId?: unknown; effectLabel?: unknown };
    if (
      event.type === "EFFECT_PRESENTED"
      && typeof event.sourceCardId === "string"
      && typeof event.effectId === "string"
      && typeof event.effectLabel === "string"
    ) labels.set(authoritativeEffectKeyV2(event.sourceCardId, event.effectId), event.effectLabel);
  }
  return labels;
}

export function authoritativeEffectNameV2(
  labels: AuthoritativeEffectLabelsV2,
  sourceCardId: string,
  effectId: string,
  fallbackCardName: string,
): string {
  const label = labels.get(authoritativeEffectKeyV2(sourceCardId, effectId));
  return label ? `「${label}」` : `${fallbackCardName}的效果`;
}
