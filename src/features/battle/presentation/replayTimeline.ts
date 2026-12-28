import { battleLabel } from "../../../i18n/battle";
import type { Translate } from "../../../i18n/locale";
import type { ReplayDocumentV2 } from "../../../transport/http/replayApi";

const zones = new Set(["vanguard", "flankLeft", "flankRight", "rear", "base"]);
const visibleTypes = new Set([
  "ORDER_CHOSEN", "MULLIGAN_SUBMITTED", "BASE_DEPLOYED", "CHARACTER_SUMMONED", "CHARACTER_PLACED",
  "BATTLE_BASE_MOVED", "ACTION_PHASE_ENDED", "BATTLE_PHASE_STARTED", "BATTLE_LAYOUT_SUBMITTED",
  "ATTACK_DECLARED", "CHARACTER_BATTLE_RESOLVED", "BREACH_HIT", "BATTLE_PHASE_ENDED",
  "TURN_ENDED", "CARDS_REVEALED", "EFFECT_PRESENTED", "GAME_WON",
]);

function printNumber(id: unknown): string {
  return typeof id === "string" ? /^([A-Z]+\d+-\d+(?:（[金银]）)?)-[A-Z0-9]+(?:-v\d+)?$/.exec(id)?.[1] ?? "" : "";
}

// Replay rows only use the public event stream. Do not infer identities from
// the final board or expose raw payloads from other engine versions.
export function replayTimeline(doc: ReplayDocumentV2, t: Translate) {
  const player = (seat: unknown) => doc.fact.players.find(p => p.seat === seat)?.displayName ?? "";
  const zone = (value: unknown) => typeof value === "string" && zones.has(value) ? battleLabel(value, t) : "";
  const count = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? String(n) : "";
  const rows: { step: number; event: number; turn: number; actor: string; label: string; detail: string }[] = [];
  const turns: { turn: number; position: number }[] = [];
  let turn = 1;
  for (const [index, batch] of doc.events.entries()) {
    let visible = 0;
    for (const event of batch) {
      const type = event?.type;
      if (typeof type !== "string" || !visibleTypes.has(type)) continue;
      let detail = "";
      if (type === "BASE_DEPLOYED") detail = [t("Draw", "抽卡", "จั่ว"), count(event.drawnCount)].join(" ");
      if (type === "ORDER_CHOSEN") detail = event.actor === event.firstPlayer ? t("First","先攻","เล่นก่อน") : t("Second","后攻","เล่นทีหลัง");
      if (type === "MULLIGAN_SUBMITTED") detail = count(event.replacedCount);
      if (type === "CHARACTER_SUMMONED" || type === "CHARACTER_PLACED") detail = zone(event.destination);
      if (type === "BATTLE_BASE_MOVED") detail = [zone(event.from), zone(event.destination)].filter(Boolean).join(" → ");
      if (type === "CHARACTER_BATTLE_RESOLVED" && event.tied === true) detail = t("Tie", "平局", "เสมอ");
      if (type === "TURN_ENDED") detail = player(event.nextActor);
      if (type === "EFFECT_PRESENTED") detail = printNumber(event.definitionId);
      if (type === "CARDS_REVEALED") {
        // The matching effect row shows a committed hand effect once. A real
        // reveal (even of the same print) is a separate action.
        if (event.presentationOnly === true || !Array.isArray(event.cards)) continue;
        detail = event.cards.map(card => printNumber(card?.definitionId)).filter(Boolean).join(", ");
        if (!detail) continue;
      }
      const actor = player(type === "GAME_WON" ? event.winner : type === "BREACH_HIT" ? event.attacker : event.actor);
      if (!turns.length || turns[turns.length - 1].turn !== turn) turns.push({ turn, position: rows.length + 1 });
      rows.push({ step: index + 1, event: ++visible, turn, actor, label: battleLabel(type, t), detail });
      // TURN_ENDED carries the number of the incoming turn.
      if (type === "TURN_ENDED") turn++;
    }
  }
  return { rows, turns };
}
