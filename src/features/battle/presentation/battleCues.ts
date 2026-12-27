import type { BattleViewV2, GameEventV2, PlayerIndex } from "@hero-rush/game-core";

export const priority = {
  deal: 1, turn: 2, move: 3, deploy: 4, effect: 5, summon: 6, attack: 7, hit: 8, breach: 9, win: 10, loss: 10,
};
export type CueKind = keyof typeof priority;
export type BattleCue = { kind: CueKind; seat: PlayerIndex; card?: string; zone?: string };
type Frame = Pick<BattleViewV2, "combat" | "viewer" | "winner" | "status">;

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
      case "TURN_CARDS_DRAWN":
        if (e.count > 0) offer({ kind: "deal", seat: e.actor });
        break;
      case "MULLIGAN_SUBMITTED":
        if (e.replacedCount > 0) offer({ kind: "deal", seat: e.actor });
        break;
      case "TURN_ENDED": offer({ kind: "turn", seat: e.nextActor }); break;
      case "BASE_DEPLOYED": offer({ kind: "deploy", seat: e.actor, zone: "base" }); break;
      case "CARD_MOVED_BY_EFFECT":
      case "BATTLE_BASE_MOVED": offer({ kind: "move", seat: e.actor, card: e.cardId, zone: e.destination }); break;
      case "CHARACTER_PLACED":
      case "CHARACTER_SUMMONED":
      case "CARD_PLACED_FIELD_BY_EFFECT": offer({ kind: "summon", seat: e.actor, card: e.cardId, zone: e.destination }); break;
      case "EFFECT_PRESENTED": offer({ kind: "effect", seat: e.actor, card: e.sourceCardId }); break;
      case "ATTACK_DECLARED": offer({ kind: "attack", seat: e.actor, card: e.attackerId }); break;
      case "CHARACTER_BATTLE_RESOLVED":
        if (prior?.target) offer({ kind: "hit", seat: prior.target.seat, zone: prior.target.zone, card: e.targetId });
        else offer({ kind: "hit", seat: after.viewer, card: e.targetId });
        break;
      case "BREACH_HIT": offer({ kind: "breach", seat: e.defender, zone: prior?.target?.zone }); break;
    }
  }
  return best;
}
