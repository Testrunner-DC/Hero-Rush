import type { FieldZoneV2, OfficialKeywordV2, PlayerIndex } from "./model";

function battleRankV2(owner: PlayerIndex, zone: FieldZoneV2, activePlayer: PlayerIndex): number {
  const own = owner === activePlayer;
  if (own && zone === "rear") return 0;
  if (own && zone === "vanguard") return 2;
  if (zone === "flankLeft" || zone === "flankRight") return own ? 1 : 4;
  if (zone === "vanguard") return 3;
  return 5;
}

/** Printed board geometry. Target-specific distance changes require the authority's state. */
export function battleDistanceV2(
  activePlayer: PlayerIndex,
  attackerZone: FieldZoneV2,
  targetOwner: PlayerIndex,
  targetZone: FieldZoneV2,
): number {
  return Math.abs(
    battleRankV2(activePlayer, attackerZone, activePlayer)
      - battleRankV2(targetOwner, targetZone, activePlayer),
  );
}

/** Shared arithmetic only. Null denotes a breach, including Air Raid. This
 * never admits an attack, evaluates triggers, or predicts actual retreats. */
export function battleNumbersV2(
  power: number,
  opposingPower: number | null,
  keywords: readonly OfficialKeywordV2[],
  rushDeckCount: number,
) {
  const won = opposingPower !== null && power > opposingPower;
  const tied = power === opposingPower;
  const scoresBreach = opposingPower === null || (won && keywords.includes("assault"));
  return {
    won, tied, scoresBreach,
    protectedByQuickAttack: tied && keywords.includes("quickAttack"),
    rushCount: scoresBreach ? Math.min(rushDeckCount, keywords.includes("onslaught") ? 2 : 1) : 0,
  };
}
