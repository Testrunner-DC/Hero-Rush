import { visitReplayPoints, printNumber } from "@hero-rush/protocol";
import { battleLabel } from "../../../i18n/battle";
import type { Translate } from "../../../i18n/locale";
import type { ReplayDocumentV2 } from "../../../transport/http/replayApi";

const zones = new Set(["vanguard", "flankLeft", "flankRight", "rear", "base"]);
// Replay rows only use the public event stream. Do not infer identities from
// the final board or expose raw payloads from other engine versions.
export function replayTimeline(doc: ReplayDocumentV2, t: Translate) {
  const player = (seat: unknown) => doc.fact.players.find(p => p.seat === seat)?.displayName ?? "";
  const zone = (value: unknown) => typeof value === "string" && zones.has(value) ? battleLabel(value, t) : "";
  const count = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? String(n) : "";
  const rows: { step: number; event: number; turn: number; actor: string; label: string; detail: string }[] = [];
  const turns: { turn: number; position: number }[] = [];
  visitReplayPoints(doc.events, ({ step, event: ordinal, turn, type }, event) => {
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
      if (Array.isArray(event.cards)) detail = event.cards.map(card => printNumber(card?.definitionId)).filter(Boolean).join(", ");
    }
    const actor = player(type === "GAME_WON" ? event.winner : type === "BREACH_HIT" ? event.attacker : event.actor);
    if (!turns.length || turns[turns.length - 1].turn !== turn) turns.push({ turn, position: rows.length + 1 });
    rows.push({ step, event: ordinal, turn, actor, label: battleLabel(type, t), detail });
  });
  return { rows, turns };
}
