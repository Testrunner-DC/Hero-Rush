import { describe, expect, it } from "vitest";
import { practiceGuide, practiceText } from "../features/battle/presentation/practiceGuide";
import { isSandboxLaunchStateV2 } from "../battle-v2/sandboxLaunchV2";
import { translator } from "../i18n/locale";

type View = Parameters<typeof practiceGuide>[0];
const empty = new Set<string>();
const turn: View = {
  status: "playing", flow: { kind: "ACTION", actor: 0 }, pendingDecision: null,
  availableActions: ["DEPLOY_BASE", "SUMMON_CHARACTER", "END_ACTION_PHASE"],
  legalActions: [
    { type: "DEPLOY_BASE", cardId: "a" }, { type: "DEPLOY_BASE", cardId: "b" },
    { type: "SUMMON_CHARACTER", cardId: "b", destinations: ["rear"] },
    { type: "SUMMON_CHARACTER", cardId: "c", destinations: ["rear"], requiresPayment: true },
  ],
};

describe("practice guide", () => {
  it("allows old practice launches and accepts only boolean guide flags", () => {
    const player = { name: "A", deckName: "D", deck: Array(50).fill("x"), rushDeck: Array(9).fill("y") };
    const launch = { source: "battle-lobby", seed: "starter", players: [player, player] };
    expect(isSandboxLaunchStateV2(launch)).toBe(true);
    expect(isSandboxLaunchStateV2({ ...launch, guided: true })).toBe(true);
    expect(isSandboxLaunchStateV2({ ...launch, guided: "false" })).toBe(false);
    expect(isSandboxLaunchStateV2({ ...launch, opponent: "standard" })).toBe(true);
    expect(isSandboxLaunchStateV2({ ...launch, opponent: "advanced" })).toBe(true);
    expect(isSandboxLaunchStateV2({ ...launch, opponent: "easy" })).toBe(true);
    expect(isSandboxLaunchStateV2({ ...launch, opponent: "auto" })).toBe(false);
    expect(isSandboxLaunchStateV2({ ...launch, seed: "" })).toBe(false);
  });

  it("follows the current projection on selection, payment, deployment and rewind", () => {
    expect(practiceGuide(turn, empty)).toEqual({ step: "chooseBase", cards: ["a", "b"] });
    expect(practiceGuide(turn, new Set(["a"]))?.step).toBe("deploy");
    expect(practiceGuide(turn, new Set(["b"]))?.step).toBe("either");
    expect(practiceGuide(turn, new Set(["c"]))?.step).toBe("pay");
    const after = { ...turn, legalActions: turn.legalActions.slice(2) };
    expect(practiceGuide(after, empty)).toEqual({ step: "chooseCall", cards: ["b", "c"] });
    expect(practiceGuide(after, new Set(["b"]))?.step).toBe("place");
    expect(practiceGuide({ ...after, legalActions: [] }, empty)?.step).toBe("end");
    expect(practiceGuide(turn, empty)?.step).toBe("chooseBase");
  });

  it("never recommends a phase action during decisions or after the result", () => {
    const decision: View["pendingDecision"] = {
      id: "opening", kind: "MULLIGAN", actor: 1, choices: ["a"], min: 0, max: 6,
      continuation: { kind: "AFTER_MULLIGAN", nextActor: null },
    };
    const view = { ...turn, pendingDecision: decision, availableActions: ["SUBMIT_MULLIGAN"] };
    expect(practiceGuide(view, empty)?.step).toBe("keep");
    expect(practiceGuide(view, new Set(["a"]))?.step).toBe("replace");
    expect(practiceGuide({ ...turn, pendingDecision: decision }, empty)).toBeNull();
    expect(practiceGuide({ ...turn, status: "finished" }, empty)).toBeNull();
    expect(practiceGuide({ ...turn, pendingDecision: {
      id: "payment", kind: "SUMMON_PAYMENT", actor: 0, choices: ["a"], min: 1, max: 1,
      prompt: "", requiredLevel: 1, continuation: { kind: "RESUME_SUMMON_PAYMENT", cardId: "c", summonKind: "action" },
    } }, empty)).toBeNull();
  });

  it("uses the offered attack targets and responses without carrying over a hand hint", () => {
    const view: View = { ...turn, flow: { kind: "BATTLE_ATTACK", actor: 0, attackerId: "d", zone: "rear" },
      legalActions: [], availableActions: ["DECLARE_ATTACK", "PASS_ATTACK_OPPORTUNITY"] };
    expect(practiceGuide(view, empty)?.step).toBe("skip");
    expect(practiceGuide({ ...view, legalActions: [{ type: "DECLARE_ATTACK", attackerId: "d",
      targets: [{ kind: "character", cardId: "e" }, { kind: "breach", zone: "rear" }] }] }, empty))
      .toEqual({ step: "target", cards: ["e"] });
    const response: View = { ...view, flow: { kind: "BATTLE_RESPONSE", actor: 0, priority: 1 }, availableActions: ["PASS_PRIORITY"] };
    expect(practiceGuide(response, empty)?.step).toBe("pass");
    expect(practiceGuide({ ...response, legalActions: [{ type: "ACTIVATE_KEYWORD", sourceCardId: "f", keyword: "intercept" }] }, empty))
      .toEqual({ step: "respond", cards: ["f"] });
  });

  it("selects the same actions for all three localized prompts", () => {
    const { step } = practiceGuide(turn, empty)!;
    const prompts = (["zh", "en", "th"] as const).map(lang => practiceText(step, translator(lang)));
    expect(prompts[0]).toContain("手牌");
    expect(prompts[1]).toContain("hand");
    expect(prompts[2]).toContain("การ์ด");
  });
});
