import type { BattleViewV2, BattleBaseLocationV2, FieldZoneV2, PlayerIndex } from "@hero-rush/game-core";
import { battleDistanceV2, battleNumbersV2 } from "@hero-rush/game-core/client";
import { fieldZones } from "./formationV2";
import { effectDestinations } from "./decisionPresentationV2";
import { companionChoices } from "./selectionFeedbackV2";
import type { Translate } from "../../../i18n/locale";

export type BoardHit = { seat: PlayerIndex; zone?: BattleBaseLocationV2; cardId?: string };
export type AimState = {
  view: BattleViewV2;
  players: BattleViewV2["players"];
  selected: ReadonlySet<string>;
  disabled?: boolean;
};

function zoneAt(hit: BoardHit | null, seat: PlayerIndex): FieldZoneV2 | undefined {
  if (hit?.seat === seat && hit.zone && hit.zone !== "base") return hit.zone;
}

export function canAim({ view, disabled }: AimState) {
  if (disabled || view.status !== "playing") return false;
  const d = view.pendingDecision;
  if (d) return d.kind === "EFFECT_TARGETS" && d.actor === view.viewer && view.availableActions.includes("ANSWER_DECISION");
  if (view.activePlayer !== view.viewer) return false;
  if (view.flow.kind === "BATTLE_ADJUST") return view.availableActions.includes("SUBMIT_BATTLE_LAYOUT");
  return (view.flow.kind === "BATTLE_ATTACK" || view.flow.kind === "BATTLE_TARGET")
    && view.legalActions.some(action => action.type === "DECLARE_ATTACK");
}

// Geometry while arranging is deliberately distinct from actual attack legality.
// A new formation can affect range, keyword grants, or target restrictions.
export function battleAim(state: AimState, hit: BoardHit | null) {
  if (!canAim(state)) return;
  const { view, players, selected } = state;
  const seat = view.viewer;
  const enemy = seat === 0 ? 1 : 0;
  const d = view.pendingDecision;
  if (d?.kind === "EFFECT_TARGETS") {
    const sourceId = d.continuation.kind === "RESUME_EFFECT_TARGETS"
      ? d.continuation.sourceCardId : d.continuation.effect.sourceCardId;
    const partners = companionChoices(view, selected);
    const destinations = effectDestinations(view, selected);
    const targets = [...selected].filter(id => d.choices.includes(id));
    if (hit?.cardId && d.choices.includes(hit.cardId) && (!partners || partners.has(hit.cardId))) {
      targets.push(hit.cardId);
    } else if (hit?.seat === seat && hit.zone && !hit.cardId && destinations.includes(hit.zone)) {
      targets.push("zone:" + hit.zone);
    }
    return { kind: "effect" as const, sourceId, targets: [...new Set(targets)].filter(id => id !== sourceId) };
  }

  const field = players[seat].field;
  if (view.flow.kind === "BATTLE_ADJUST") {
    const id = selected.values().next().value ?? hit?.cardId;
    const origin = fieldZones.find(zone => field[zone][0]?.instanceId === id && id !== undefined);
    if (!origin) return;
    const from = zoneAt(hit, seat) ?? origin;
    const range = field[origin][0].effectiveRange;
    return { kind: "range" as const, range, from, origin, enemy,
      zones: fieldZones.filter(zone => battleDistanceV2(seat, from, enemy, zone) <= range) };
  }

  const attack = view.legalActions.find(action => action.type === "DECLARE_ATTACK");
  if (!attack || attack.type !== "DECLARE_ATTACK") return;
  const sourceId = attack.attackerId;
  const attacker = Object.values(field).flat().find(c => c.instanceId === sourceId);
  if (!attacker) return;
  const aim = { kind: "attack" as const, sourceId };
  const zone = zoneAt(hit, enemy);
  const target = attack.targets.find(candidate => candidate.kind === "breach"
    ? !hit?.cardId && zone === candidate.zone : hit?.seat === enemy && hit.cardId === candidate.cardId);
  if (!target || !zone) return { ...aim, forecast: null };
  const defender = players[enemy].field[zone][0];
  if (target.kind === "character" && defender?.instanceId !== target.cardId) return { ...aim, forecast: null };
  const power = attacker.effectivePower;
  const opposingPower = target.kind === "breach" ? null : defender.effectivePower;
  return { ...aim, forecast: { power, opposingPower, target, enemy, zone, timeline: players[seat].timeline?.length, reach: attacker.effectiveRange,
    airRaid: target.kind === "breach" && !!defender,
    ...battleNumbersV2(power, opposingPower, attacker.keywords, players[seat].rushDeckCount) } };
}

export type Aim = NonNullable<ReturnType<typeof battleAim>>;

type Forecast = ReturnType<typeof battleNumbersV2> & { power: number; opposingPower: number | null; airRaid: boolean };

/** Once declared, previews follow the public combat snapshot, even after
 * interception. Never infer keywords from a printed/previously visible card. */
export function currentCombatForecast(view: BattleViewV2): Forecast | undefined {
  const combat = view.combat;
  if (!combat?.target) return;
  const { attacker, target } = combat;
  if (attacker.range <= 0 || combat.distance === null || combat.distance > attacker.range) return;
  const player = view.players[attacker.seat];
  const unit = player.field[attacker.zone].find(c => c.instanceId === attacker.cardId);
  if (!unit) return;
  const occupied = view.players[target.seat].field[target.zone][0];
  if (target.kind === "character" && occupied?.instanceId !== target.cardId) return;
  const airRaid = target.kind === "breach" && !!occupied;
  if (airRaid && !unit.keywords.includes("airRaid")) return;
  const opposingPower = target.kind === "character" ? target.power : null;
  return { power: attacker.power, opposingPower, airRaid,
    ...battleNumbersV2(attacker.power, opposingPower, unit.keywords, player.rushDeckCount) };
}

export function projectedOutcome(f: Forecast, t: Translate) {
  const outcome = f.airRaid ? t("Air strike", "空袭破绽", "โจมตีทางอากาศ")
    : f.opposingPower === null ? t("Breach", "攻击破绽", "โจมตีช่องว่าง")
    : f.protectedByQuickAttack ? t("Tie · Quick attack", "相杀 · 速攻免退", "เสมอ · โจมตีเร็ว")
    : f.tied ? t("Tie", "相杀", "เสมอ")
    : f.won && f.scoresBreach ? t("Win · Assault", "战胜 · 强袭", "ชนะ · บุกทะลวง")
    : f.won ? t("Win", "战胜", "ชนะ") : t("Loss", "战败", "แพ้");
  return f.rushCount > 0 ? outcome + " · " + t("Rush", "冲击", "รัช") + " +" + f.rushCount : outcome;
}
