import type { BattleViewV2, PlayerIndex } from "@hero-rush/game-core";
import type { battleFeed } from "./battleLogV2";

export type RecordLine = ReturnType<typeof battleFeed>[number];
export type RecordRow = {
  main: RecordLine;
  turn: number;
  active: PlayerIndex;
  occurrence: number;
  steps: RecordLine[];
  result?: RecordLine;
};

const prompts = new Set(["EFFECT_TARGETS_REQUESTED", "OPTIONAL_EFFECT_REQUESTED", "TRIGGER_ORDER_REQUESTED",
  "SUMMON_PAYMENT_REQUESTED", "SUMMON_DESTINATION_REQUESTED", "DISCARD_TO_LIMIT_REQUESTED"]);
const bookkeeping = new Set(["TURN_STARTED", "EFFECT_TARGETS_SELECTED", "TRIGGERS_ORDERED", "PRIORITY_PASSED",
  "FLANK_ATTACKER_CHOSEN", "ACTION_PHASE_ENDED", "BATTLE_PHASE_STARTED", "BATTLE_PHASE_ENDED", "TURN_RESPONSE_STARTED"]);

// Reconstruct turns backwards because the receiver keeps a rolling event window.
// Group before paging so a cut through a fight cannot detach its result.
export function battleRecord(lines: RecordLine[], view: Pick<BattleViewV2, "turnNumber" | "activePlayer">) {
  let turn = view.turnNumber, active = view.activePlayer;
  const ordered: RecordRow[] = [];
  for (const main of lines) {
    const e = main.event;
    if (e.type === "TURN_ENDED") {
      turn = e.turnNumber - 1;
      active = e.actor;
    }
    ordered.push({ main, turn, active, steps: [], occurrence: 0 });
  }
  const rows: RecordRow[] = [];
  const occurrences = new Map<RecordLine["event"], number>();
  let fight: RecordRow | undefined;
  for (const row of ordered.reverse()) {
    const { main } = row, e = main.event;
    if (e.type === "BATTLE_PHASE_ENDED" || e.type === "TURN_RESPONSE_STARTED" || e.type === "TURN_ENDED" ||
        e.type === "ATTACK_DECLARED" || e.type === "ATTACK_OPPORTUNITY_PASSED" || e.type === "GAME_WON") fight = undefined;
    if (bookkeeping.has(e.type) || (prompts.has(e.type) && main !== lines[0]) ||
        (e.type === "OPTIONAL_EFFECT_CHOSEN" && e.resolved) || (e.type === "TURN_ENDED" && main !== lines[0])) continue;

    const attack = fight?.main.event;
    if (fight && attack?.type === "ATTACK_DECLARED") {
      const outcome = e.type === "BREACH_HIT" || e.type === "CHARACTER_BATTLE_RESOLVED"
        || (e.type === "ATTACK_TARGET_INVALIDATED" && !e.canReselect);
      if (!outcome) {
        fight.steps.push(main);
        continue;
      }
      if ((e.type === "BREACH_HIT" ? e.attackerCardId : e.attackerId) === attack.attackerId) {
        fight.result = main;
        fight = undefined;
        continue;
      }
      fight = undefined;
    }
    const prev = rows[rows.length - 1], source = prev?.main.event;
    if (prev && prev.turn === row.turn && source?.type === "EFFECT_PRESENTED" && source.sourceCardId &&
        e.type !== "EFFECT_PRESENTED" && "sourceCardId" in e && e.sourceCardId === source.sourceCardId) {
      prev.steps.push(main);
      continue;
    }
    if (e.type === "ATTACK_DECLARED") fight = row;
    row.occurrence = occurrences.get(e) ?? 0;
    occurrences.set(e, row.occurrence + 1);
    rows.push(row);
  }
  return rows;
}
