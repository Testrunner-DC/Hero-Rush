import { publicPower, publicUnit } from "./impactProfile";
import type { BattleViewV2, GameEventV2, PlayerIndex } from "@hero-rush/game-core";

export const priority = {
  choice: 0, deal: 1, turn: 2, move: 3, deploy: 4, effect: 5, retreat: 6, summon: 7,
  attack: 8, intercept: 9, hit: 10, breach: 11, win: 12, loss: 12,
};
export type CueKind = keyof typeof priority;
export type Activation = Extract<GameEventV2, {type: "EFFECT_PRESENTED"}>["activation"];
export type BattleCue = {
  strike?: "ranged" | "followUp" | "airRaid" | "quick";
  breach?: "through" | "double";
  tint?: "up" | "down" | "bind";
  power?: number;
  activation?: Activation;
  pairedHit?: {seat: PlayerIndex; zone: string; card: string};
  kind: CueKind; seat: PlayerIndex; card?: string; zone?: string; fromZone?: string; target?: string; breachZone?: string };
type Frame = Pick<BattleViewV2, "combat" | "viewer" | "winner" | "status"> & Partial<Pick<BattleViewV2, "players" | "flow">>;

// Prefer the kind of strike actually seen, not a list of printed abilities.
function strikeStyle(before: Frame, after: Frame, { seat, card, breachZone }: BattleCue): BattleCue["strike"] {
  const attacker = publicUnit(before, seat, card);
  if (!attacker) return;
  if (before.flow?.kind === "BATTLE_ATTACK" && before.players?.[seat].attackedCardIds?.includes(attacker.instanceId)) return "followUp";
  if (breachZone && attacker.keywords?.includes("airRaid")) return "airRaid";
  if (attacker.keywords?.includes("quickAttack")) return "quick";
  if (after.combat?.attacker?.cardId === card && (after.combat?.distance ?? 0) > 1) return "ranged";
}

// Only a previously public field position can be the origin of a retreat.
function retreatCue(frame: Frame, ids: string[]): BattleCue | undefined {
  if (!frame.players) return;
  for (const seat of [0, 1] as const) {
    for (const [zone, cards] of Object.entries(frame.players[seat].field)) {
      if (cards.some(card => ids.includes(card.instanceId))) return { kind: "retreat", seat, zone };
    }
  }
}

// Read only the events already projected to this seat. A covered deployment never needs an ID.
export function battleCue(events: readonly unknown[], before: Frame, after: Frame, neutral: boolean): BattleCue | undefined {
  if (after.status === "finished" && after.winner !== null && before.status !== "finished") {
    return { kind: neutral || after.winner === after.viewer ? "win" : "loss", seat: after.winner };
  }
  const prior = before.combat;
  let best: BattleCue | undefined;
  function offer(cue: BattleCue) {
    if (!best || priority[cue.kind] > priority[best.kind]) best = cue;
  }
  for (const input of events) {
    if (!input || typeof input !== "object") continue;
    const e = input as GameEventV2;
    switch (e.type) {
      case "SUMMON_PAYMENT_REQUESTED":
      case "SUMMON_DESTINATION_REQUESTED":
      case "EFFECT_TARGETS_REQUESTED":
        if (!neutral && e.actor === after.viewer) offer({ kind: "choice", seat: e.actor });
        break;
      case "TURN_CARDS_DRAWN":
        if (e.count > 0) offer({ kind: "deal", seat: e.actor });
        break;
      case "MULLIGAN_SUBMITTED":
        if (e.replacedCount > 0) offer({ kind: "deal", seat: e.actor });
        break;
      case "TURN_ENDED": offer({ kind: "turn", seat: e.nextActor }); break;
      case "BASE_DEPLOYED": offer({ kind: "deploy", seat: e.actor, zone: "base" }); break;
      case "CARD_MOVED_BY_EFFECT":
      case "BATTLE_BASE_MOVED": offer({ kind: "move", seat: e.actor, card: e.cardId, zone: e.destination, fromZone: e.from }); break;
      case "CHARACTER_PLACED":
      case "CHARACTER_SUMMONED":
      case "CARD_PLACED_FIELD_BY_EFFECT": offer({ kind: "summon", seat: e.actor, card: e.cardId, zone: e.destination }); break;
      case "EFFECT_PRESENTED": offer({ kind: "effect", seat: e.actor, card: e.sourceCardId, activation: e.activation }); break;
      case "KEYWORD_ACTIVATED":
        if (e.keyword === "intercept") offer({ kind: "intercept", seat: e.actor, card: e.sourceCardId });
        break;
      case "CARDS_RETREATED": {
        if (e.reason === "effect" || e.reason === "state") {
          const retreat = retreatCue(before, e.cardIds);
          if (retreat) offer(retreat);
        }
        break;
      }
      case "ATTACK_DECLARED": offer({ kind: "attack", seat: e.actor, card: e.attackerId,
        ...(e.target?.kind === "character" ? { target: e.target.cardId } : { breachZone: e.target?.zone }) }); break;
      case "CHARACTER_BATTLE_RESOLVED":
        if (prior?.attacker && e.defeatedCardIds?.includes(prior.attacker.cardId)) {
          // A tie can spare a combatant. Only mark actual defeats.
          const defender = prior.target;
          const pairedHit = defender?.kind === "character" && e.defeatedCardIds.includes(defender.cardId)
            ? { seat: defender.seat, zone: defender.zone, card: defender.cardId } : undefined;
          offer({ kind: "hit", seat: prior.attacker.seat, zone: prior.attacker.zone, card: prior.attacker.cardId, pairedHit });
        } else if (prior?.target) offer({ kind: "hit", seat: prior.target.seat, zone: prior.target.zone, card: e.targetId });
        else offer({ kind: "hit", seat: after.viewer, card: e.targetId });
        break;
      case "BREACH_HIT": offer({ kind: "breach", seat: e.defender, zone: prior?.target?.zone,
        ...(e.rushCount === 2 ? { breach: "double" } : prior?.target?.kind === "character" ? { breach: "through" } : {}) }); break;
    }
  }
  if (best?.kind === "attack" || best?.kind === "summon") {
    const attack = best.kind === "attack";
    const power = (attack && after.combat?.attacker?.cardId === best.card ? after.combat?.attacker?.power : undefined)
      ?? publicPower(after, best.seat, best.card)
      ?? (attack ? publicPower(before, best.seat, best.card) : undefined);
    const strike = attack && strikeStyle(before, after, best);
    return { ...best, ...(power != null && { power }), ...(strike && { strike }) };
  }
  if (best?.kind === "effect" && best.card) {
    let presented = false;
    for (const input of events) {
      const change = input as GameEventV2 | null;
      if (change?.type === "EFFECT_PRESENTED") {
        if (presented) break;
        presented = true;
      }
      if (change?.type === "EFFECT_RESOLVED" && presented) break;
      if (change?.type === "CARD_VALUE_CHANGED" && change.sourceCardId === best.card && change.targetCardId !== best.card) {
        return { ...best, target: change.targetCardId, ...(change.delta && { tint: change.delta < 0 ? "down" : "up" }) };
      }
      if (change?.type === "KEYWORD_GRANTED" && change.sourceCardId === best.card && change.targetCardId !== best.card) {
        return { ...best, target: change.targetCardId, tint: "up" };
      }
      if (change?.type === "CARD_MOVE_FORBIDDEN" || change?.type === "CARD_ATTACK_FORBIDDEN" || change?.type === "CARD_ATTACHED") {
        const target = change.type === "CARD_ATTACHED" ? change.hostCardId : change.cardId;
        if (target && change.sourceCardId === best.card && target !== best.card) {
          return { ...best, target, tint: change.type === "CARD_ATTACHED" ? "bind" : "down" };
        }
      }
    }
  }
  return best;
}
