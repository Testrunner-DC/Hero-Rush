import type { Translate } from "../../../i18n/locale";
import type { ReplaySummaryV2 } from "../../../transport/http/replayApi";
import { replayPath } from "./replayLink";

type Versions = Pick<ReplaySummaryV2, "matchId" | "rulesetVersion" | "engineVersion" | "cardDataVersion">;
const version = (value: string) => /^[a-zA-Z0-9._+-]{1,80}$/.test(value ?? "") ? value : "—";

// Only public coordinates and version identifiers belong in the draft.
export function replayReport(origin: string, fact: Versions, location: { step: number; event: number; turn: number }, t: Translate) {
  const path = replayPath({ match: fact.matchId, step: location.step, event: location.event });
  return [
    "HeroRushArena · " + t("Replay issue", "回放问题", "ปัญหารีเพลย์"),
    new URL(path, origin).href,
    t("Turn ", "回合 ", "เทิร์น ") + location.turn,
    t("Rules ", "规则 ", "กติกา ") + version(fact.rulesetVersion) + " · " +
      t("Engine ", "引擎 ", "ระบบ ") + version(fact.engineVersion) + " · " +
      t("Cards ", "卡库 ", "การ์ด ") + version(fact.cardDataVersion),
    "",
    t("Expected", "预期结果", "ผลที่คาดไว้"),
    "",
    t("Observed", "实际结果", "ผลที่เกิดขึ้น"),
  ].join("\n");
}
