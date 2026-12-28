import type { BattleViewV2, PlayerIndex } from "@hero-rush/game-core";

// Only a face-up unit can give away its strength. Never inspect hand, attached
// or covered cards, even on a shared practice table where both hands are known.
export function publicUnit(view: Partial<Pick<BattleViewV2,"players">>, seat: PlayerIndex, id: string | undefined) {
  const player = view.players?.[seat];
  if (!id || !player) return;
  for (const zone of Object.values(player.field)) {
    const unit = zone.find(card => card.instanceId === id);
    if (unit) return unit;
  }
  return player.baseCards?.find(card => card.instanceId === id);
}

export function publicPower(view: Partial<Pick<BattleViewV2,"players">>, seat: PlayerIndex, id: string | undefined) {
  return publicUnit(view, seat, id)?.effectivePower;
}

// Keep artistic thresholds out of the rules. Timing and size vary continuously
// within each tier. Buffs beyond the printed range cannot overflow the board.
export function impactProfile(power: number | undefined) {
  if (power == null || !Number.isFinite(power) || power < 0) return;
  const weight = Math.min(1, power / 7500);
  const tier = power < 2000 ? "light" : power < 4000 ? "medium" : power < 6000 ? "heavy" : "massive";
  const attackMs = Math.round(230 + 170 * weight);
  return {
    tier, weight, attackMs,
    summonMs: Math.round(205 + 185 * weight),
    flightMs: Math.round(240 + 160 * weight),
    thrust: 34 + 48 * weight, windup: 7 + 27 * weight,
    size: .65 + .72 * weight,
    strikeMs: Math.round(attackMs * .48),
    pitch: 1.2 - .41 * weight,
  };
}
export type ImpactProfile = NonNullable<ReturnType<typeof impactProfile>>;
