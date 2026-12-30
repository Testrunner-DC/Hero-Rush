import { effectView } from "./battleFixture";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { BattleViewV2, PlayerViewV2 } from "@hero-rush/game-core";
import ActionPanelV2 from "../components/battle-v2/ActionPanelV2";
import { CardActionMenu } from "../components/battle-v2/BattleCardV2";
import { ZoneContentsModal } from "../components/battle-v2/BoardPilesV2";
import PlayerBoardV2 from "../components/battle-v2/PlayerBoardV2";
import MulliganPanelV2 from "../components/battle-v2/MulliganPanelV2";
import { battlePrompt } from "../i18n/battle";
import { LocaleProvider, translator } from "../i18n/locale";
import { boardInteraction } from "../features/battle/presentation/boardInteractionV2";
import { decisionDraftKey, canSendDecision } from "../features/battle/presentation/decisionBindingV2";
import { companionChoices, unavailableHint } from "../features/battle/presentation/selectionFeedbackV2";
import { effectDestinations, effectOptionLabels, effectSelectionAnswer, effectSelectionReady, hiddenBaseChoices, moveTrigger, toggleEffectSelection, zoneEffectActions } from "../features/battle/presentation/decisionPresentationV2";
import {
  authoritativeEffectNameV2,
  buildAuthoritativeEffectLabelsV2,
} from "../features/battle/presentation/authoritativeEffectPresentationV2";

// Render portal contents in place so the same assertions cover modal and inline choices.
vi.mock("react-dom", async (importOriginal) => ({
  ...await importOriginal<typeof import("react-dom")>(),
  createPortal: (children: ReactNode) => children,
}));

describe("authoritative effect presentation", () => {
  const decision: NonNullable<BattleViewV2["pendingDecision"]> = {
    id: "choice", actor: 0, kind: "EFFECT_TARGETS", choiceKind: "mixed",
    choices: ["cost", "zone:rear", "zone:base"], min: 2, max: 2, prompt: "",
    continuation: { kind: "RESUME_EFFECT_TARGETS", sourceCardId: "source", effectId: "effect", activationFlow: "action" },
  };
  const card = {
    instanceId: "cost", definitionId: "test", level: 6, effectiveLevel: 6, power: 1, effectivePower: 1,
    range: 1, effectiveRange: 1, keywords: [], gainedKeywords: [], effectIds: [],
  };

  it("gives a projected target priority over a hand response, including on compact displays", () => {
    const view = effectView(decision);
    view.players[0].hand = [card];
    view.flow = { kind: "TURN_RESPONSE", actor: 1, priority: 0 };
    view.availableActions = ["ANSWER_DECISION"];
    view.legalActions = [{ type: "ACTIVATE_EFFECT", sourceCardId: "cost", effectIds: ["respond"] }];
    const targets = boardInteraction(view);
    expect(targets.click("cost")).toBe("select");
    expect(targets.click("other")).toBeNull();
    expect(boardInteraction({ ...view, viewer: 1 }).click("cost")).toBeNull();
    view.pendingDecision = null;
    view.availableActions = ["ACTIVATE_EFFECT"];
    const response = boardInteraction(view);
    expect(response.click("cost")).toBe("select");
    view.legalActions = [{ type: "ACTIVATE_EFFECT", sourceCardId: "cost", effectIds: ["a", "b"] }];
    expect(boardInteraction(view).click("cost")).toBe("select");
  });

  it("uses the current flank layout and never enables layout or flank controls for a read-only viewer", () => {
    const view = effectView(null);
    view.players[0].field.flankLeft = [card];
    view.players[0].field.flankRight = [{ ...card, instanceId: "other" }];
    view.flow = { kind: "BATTLE_FLANK_CHOICE", actor: 0, choices: ["flankLeft", "flankRight"] };
    expect(boardInteraction(view).selectable.size).toBe(0);
    view.availableActions = ["CHOOSE_FLANK_ATTACKER"];
    expect(boardInteraction(view).click("cost")).toEqual({ type: "CHOOSE_FLANK_ATTACKER", zone: "flankLeft" });
    expect(boardInteraction(view).click("other")).toEqual({ type: "CHOOSE_FLANK_ATTACKER", zone: "flankRight" });
    expect(boardInteraction({ ...view, viewer: 1 }).selectable.size).toBe(0);
    view.flow = { kind: "BATTLE_ADJUST", actor: 0 };
    expect(boardInteraction(view).adjustingBattleLayout).toBe(false);
    view.availableActions = ["SUBMIT_BATTLE_LAYOUT"];
    expect(boardInteraction(view).click("cost")).toBe("adjust");
  });

  it("dispatches only projected character or breach targets and freezes both during decisions", () => {
    const view = effectView(null);
    const attackerId = "a";
    const target = { kind: "character" as const, cardId: "cost" };
    const breach = { kind: "breach" as const, zone: "rear" as const };
    view.availableActions = ["DECLARE_ATTACK"];
    view.legalActions = [{ type: "DECLARE_ATTACK", attackerId, targets: [target, breach] }];
    const attack = boardInteraction(view);
    expect(attack.click(attackerId)).toBe("select");
    expect(attack.click("cost")).toBeNull();
    expect(attack.click("cost", true)).toEqual({ type: "DECLARE_ATTACK", attackerId, target });
    expect(attack.breach("rear")).toEqual({ type: "DECLARE_ATTACK", attackerId, target: breach });
    expect(attack.breach("vanguard")).toBeNull();
    const paused = boardInteraction({ ...view, availableActions: ["ANSWER_DECISION"], pendingDecision: decision });
    expect(paused.click("cost")).toBe("select");
    expect(paused.breach("rear")).toBeNull();
  });

  it("reserves opening hand choices for the mulligan panel even when the board is visible", () => {
    const view = effectView({
      kind: "MULLIGAN", actor: 0, id: "open", min: 0, max: 6, choices: [card.instanceId],
      continuation: { kind: "AFTER_MULLIGAN", nextActor: 1 },
    });
    view.players[0].hand = [card];
    view.availableActions = ["SUBMIT_MULLIGAN"];
    const board = boardInteraction(view);
    expect(board.selectable.size).toBe(0);
    expect(board.click(card.instanceId)).toBeNull();
    const command = { type: "SUBMIT_MULLIGAN" as const, cardIds: [card.instanceId] };
    expect(canSendDecision(view, command, false)).toBe(true);
    expect(canSendDecision({ ...view, viewer: 1 }, command, false)).toBe(false);
    expect(canSendDecision(view, { ...command, cardIds: ["foreign"] }, false)).toBe(false);
  });

  it.each([
    ["zh", "查看卡牌", "基地部署", "号召"],
    ["en", "Card details", "Deploy", "Call"],
    ["th", "ดูการ์ด", "วางฐาน", "เรียก"],
  ])("separates %s touch hand, mulligan details and full-size actions without exposing an opponent's hand", (locale, detail, deploy, call) => {
    const hand = Array.from({ length: 8 }, (_, i) => ({ ...card, instanceId: 'hand-' + i }));
    const view = effectView({
      kind: "MULLIGAN", actor: 0, id: "open", min: 0, max: 6, choices: hand.slice(0, 6).map(c => c.instanceId),
      continuation: { kind: "AFTER_MULLIGAN", nextActor: 1 },
    });
    const player = { ...view.players[0], handCount: hand.length, hand };
    view.players[0] = player;
    const cardByDefinitionId = new Map();
    const actions = {
      cardId: "hand-0", canDeploy: true, canSummon: true, effectIds: [],
      onDeploy: vi.fn(), onSummon: vi.fn(), onActivateEffect: vi.fn(),
    };
    const render = (children: ReactNode) => renderToStaticMarkup(createElement(LocaleProvider, { children }));
    const board = (narrow: boolean, viewerOwnsBoard: boolean) => render(createElement(PlayerBoardV2, {
      player, playerSeat: 0, perspective: "self", viewerOwnsBoard, activeTurn: true, cardByDefinitionId,
      db: { total_cards: 0, total_variants: 0, packages: [], attributes: {}, rarities: {}, cards: [], card_groups: {} },
      narrow, selectableCardIds: new Set(["hand-0"]),
    }));
    vi.stubGlobal("document", { body: {} });
    vi.stubGlobal("localStorage", { getItem: (key: string) => key === "hero-rush:locale" ? locale : null });
    try {
      const own = board(true, true);
      expect(own).toContain("hero-rush-v2-touch-hand");
      expect(own.match(/data-card-id="hand-\d"/g)).toHaveLength(8);
      expect(own).not.toContain("hero-rush-v2-card-actions");
      const hidden = board(true, false);
      expect(hidden).not.toContain("hero-rush-v2-touch-hand");
      expect(hidden).not.toContain('data-card-id="hand-');
      const backs = hidden.match(/data-ui-contract="hero-rush-v2-hand-fan".*?<\/section>/s)?.[0];
      expect(backs?.match(/card-back-main\.png/g)).toHaveLength(8);
      const desktop = board(false, true);
      expect(desktop).toContain("hero-rush-v2-hand-fan");
      expect(desktop).not.toContain("hero-rush-v2-card-actions");
      const menu = render(createElement(CardActionMenu, { actions, cardId: "hand-0" }));
      expect(menu).toContain(deploy);
      expect(menu).toContain(call);
      expect(menu).not.toContain("absolute");
      const opening = render(createElement(MulliganPanelV2, {
        motion: true, view, cardByDefinitionId, selectedCardIds: new Set(["hand-0"]), onShowDetail: vi.fn(), onToggle: vi.fn(), onClear: vi.fn(), onSubmit: vi.fn(),
      }));
      expect(opening).not.toContain('role="dialog"');
      expect(opening.match(/<header.*?<\/header>/s)?.[0]).toContain(detail);
      expect(opening.match(/aria-pressed=/g)).toHaveLength(6);
      expect(actions.onDeploy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([["zh", "起动效果"], ["en", "Activate"], ["th", "ใช้งาน"]])(
    "shows a %s retreat hint and activation only on the exact authorized copy, including a buried card", (locale, label) => {
      const view = effectView(null);
      const player = view.players[0];
      player.retreat = [{ ...card, effectIds: ["disabled"] }, { ...card, instanceId: "copy" }];
      view.legalActions = [{ type: "ACTIVATE_EFFECT", sourceCardId: card.instanceId, effectIds: ["allowed"] }];
      const submit = vi.fn();
      const zoneActions = zoneEffectActions(view, false, submit);
      const cardByDefinitionId = new Map();
      const render = (children: ReactNode) => renderToStaticMarkup(createElement(LocaleProvider, { children }));
      vi.stubGlobal("document", { body: {} });
      vi.stubGlobal("localStorage", { getItem: (key: string) => key === "hero-rush:locale" ? locale : null });
      try {
        const board = render(createElement(PlayerBoardV2, {
          player, playerSeat: 0, perspective: "opponent", viewerOwnsBoard: true, activeTurn: true, cardByDefinitionId,
          db: { total_cards: 0, total_variants: 0, packages: [], attributes: {}, rarities: {}, cards: [], card_groups: {} },
          narrow: true, zoneActions,
        }));
        expect(board).toContain(`aria-description="${label}"`);
        const modal = render(createElement(ZoneContentsModal, {
          cards: player.retreat, label: "撤退区", common: { cardByDefinitionId }, zoneActions, onClose: vi.fn(),
        }));
        const tiles = modal.match(/<article\b.*?<\/article>/gs) ?? [];
        expect(tiles).toHaveLength(2);
        expect(tiles[0]).toContain(`>${label}</button>`);
        expect(tiles[1]).not.toContain("hero-rush-v2-card-actions");
        expect(modal).not.toContain("allowed");
        const action = zoneActions.get(card.instanceId)!;
        action.onActivateEffect("disabled");
        expect(submit).not.toHaveBeenCalled();
        action.onActivateEffect("allowed");
        expect(submit).toHaveBeenCalledExactlyOnceWith({ type: "ACTIVATE_EFFECT", sourceCardId: card.instanceId, effectId: "allowed" });
      } finally {
        vi.unstubAllGlobals();
      }
    },
  );

  it("gates public pile effects by viewer, legal actions, priority, decisions and pending submissions", () => {
    const view = effectView(null);
    view.players[0].void = [card];
    view.players[1].retreat = [{ ...card, instanceId: "opponent" }];
    view.legalActions = ["cost", "opponent", "hand"].map(sourceCardId => ({ type: "ACTIVATE_EFFECT", sourceCardId, effectIds: ["legal"] }));
    const actions = (changes: Partial<BattleViewV2> = {}, submitting = false) => zoneEffectActions({ ...view, ...changes }, submitting, vi.fn());
    expect([...actions().keys()]).toEqual(["cost"]);
    expect(actions({ legalActions: [] }).size).toBe(0);
    expect(actions({ pendingDecision: decision }).size).toBe(0);
    expect(actions({}, true).size).toBe(0);
    expect(actions({ viewer: 1 }).size).toBe(0);
    expect(actions({ flow: { kind: "BATTLE_RESPONSE", actor: 0, priority: 1 } }).size).toBe(0);
    expect(actions({ flow: { kind: "TURN_RESPONSE", actor: 1, priority: 0 } }).get("cost")?.effectLabel).toBe("应对·起动");
  });

  const triggerPanelKey = (matchId: string, pendingDecision: BattleViewV2["pendingDecision"]) =>
    decisionDraftKey({ ...effectView(pendingDecision), matchId });

  const order: Extract<NonNullable<BattleViewV2["pendingDecision"]>, { kind: "ORDER_TRIGGERS" }> = {
    id: "order-1", actor: 0, kind: "ORDER_TRIGGERS", choices: ["b", "a", "c"], min: 3, max: 3, prompt: "",
    continuation: {
      kind: "RESUME_TRIGGER_ORDER",
      currentEffects: ["b", "a", "c"].map(id => ({ id, sourceCardId: "source-" + id, effectId: "effect-" + id })),
    },
  };

  it("keeps one panel identity for repeated trigger candidates and preserves the original order when moving", () => {
    const key = triggerPanelKey("match", order);
    const moved = moveTrigger(order.choices, 1, 1);
    expect(moved).toEqual(["b", "c", "a"]);
    expect(moveTrigger(moved, 1, -1)).toEqual(["c", "b", "a"]);
    expect(moveTrigger(moved, 0, -1)).toBe(moved);
    expect(moveTrigger(moved, 2, 1)).toBe(moved);
    expect(triggerPanelKey("match", structuredClone(order))).toBe(key);
    expect(triggerPanelKey("match", { ...order, choices: ["a", "c", "b"], prompt: "翻译" })).toBe(key);
    expect(order.choices).toEqual(["b", "a", "c"]);
  });

  it("resets the trigger panel on a new decision, candidate, player or match", () => {
    const key = triggerPanelKey("match", order);
    expect(triggerPanelKey("match", { ...order, id: "order-2" })).not.toBe(key);
    expect(triggerPanelKey("match", { ...order, choices: ["a", "b", "d"] })).not.toBe(key);
    expect(triggerPanelKey("match", { ...order, actor: 1 })).not.toBe(key);
    expect(triggerPanelKey("other", order)).not.toBe(key);
    expect(triggerPanelKey("match", { ...order, choices: ["a,b", "c"] }))
      .not.toBe(triggerPanelKey("match", { ...order, choices: ["a", "b,c"] }));
  });

  it("isolates minimized optional prompts even though all offer the same resolve and skip choices", () => {
    const optional: Extract<NonNullable<BattleViewV2["pendingDecision"]>, { kind: "OPTIONAL_EFFECT" }> = {
      id: "optional-1", actor: 0, kind: "OPTIONAL_EFFECT", choices: ["resolve", "skip"], min: 1, max: 1, prompt: "",
      continuation: { kind: "RESUME_OPTIONAL_EFFECT", effect: order.continuation.currentEffects[0] },
    };
    const key = triggerPanelKey("match", optional);
    expect(triggerPanelKey("match", structuredClone(optional))).toBe(key);
    expect(triggerPanelKey("match", { ...optional, id: "optional-2" })).not.toBe(key);
    expect(triggerPanelKey("other", optional)).not.toBe(key);
    expect(triggerPanelKey("match", {
      ...optional, continuation: { ...optional.continuation, effect: order.continuation.currentEffects[1] },
    })).not.toBe(key);
  });

  it.each([
    ["hand", "card", 0, 1, ["cost"]],
    ["retreat", "card", 0, 1, ["cost"]],
    ["timeline", "card", 0, 1, ["cost"]],
    ["position", "field_location", 1, 1, ["zone:rear"]],
    ["order", "deck_reorder", 2, 2, ["cost", "split:0", "split:1"]],
  ] as const)("uses projected cancellation permission for %s choices", (zone, choiceKind, min, max, choices) => {
    const view = effectView({ ...decision, choiceKind, min, max, choices: [...choices] });
    if (zone === "hand" || zone === "retreat" || zone === "timeline") view.players[0][zone] = [card];
    if (zone === "order") view.decisionCards = [card];
    const selectedCardIds = new Set<string>();
    const render = () => renderToStaticMarkup(createElement(LocaleProvider, {
      children: createElement(ActionPanelV2, {
        view, selectedCardIds, cardByDefinitionId: new Map(), onToggleCard: vi.fn(), onClear: vi.fn(), onSubmit: vi.fn(),
      }),
    }));
    vi.stubGlobal("document", { body: {} });
    vi.stubGlobal("localStorage", { getItem: () => "en" });
    try {
      view.availableActions = ["ANSWER_DECISION"];
      const required = render();
      if (zone === "timeline") expect(required).toContain('data-effect-choice-zone="时间线"');
      expect(required).not.toContain("Cancel effect");
      if (min === 0) {
        expect(required).toContain("Confirm targets");
        expect(required).not.toContain('disabled=""');
        expect(effectSelectionAnswer(view, selectedCardIds)).toEqual({ type: "ANSWER_DECISION", decisionId: decision.id, cardIds: [] });
      }
      view.availableActions.push("CANCEL_EFFECT_TARGETS");
      expect(render().match(/Cancel effect/g)).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([
    ["en", "PRUNE all Web characters in Retreat", "Return all Web characters from Void to Retreat"],
    ["zh", "裁剪撤退区全部蛛网角色", "虚空区全部蛛网角色移回撤退区"],
    ["th", "PRUNE ตัวละครใยแมงมุมทั้งหมดในกองถอยทัพ", "ย้ายตัวละครใยแมงมุมทั้งหมดจากวอยด์เข้ากองถอยทัพ"],
  ] as const)("renders only offered modes in %s and awaits explicit choice and confirmation", (locale, banish, restore) => {
    const options = ["mode:return-void", "mode:banish-retreat"];
    const view = effectView({ ...decision, min: 1, max: 1, choices: options, prompt: "选择效果" });
    const submit = vi.fn();
    const render = (selectedCardIds: Set<string>) => renderToStaticMarkup(createElement(LocaleProvider, {
      children: createElement(ActionPanelV2, {
        view, selectedCardIds, cardByDefinitionId: new Map(), onToggleCard: vi.fn(), onClear: vi.fn(), onSubmit: submit,
      }),
    }));
    vi.stubGlobal("localStorage", { getItem: (key: string) => key === "hero-rush:locale" ? locale : null });
    try {
      const initial = render(new Set());
      expect(initial).not.toContain("mode:");
      expect(initial).toContain(banish);
      expect(initial.indexOf(restore)).toBeGreaterThan(-1);
      expect(initial.indexOf(restore)).toBeLessThan(initial.indexOf(banish));
      expect(initial.match(/aria-pressed="false"/g)).toHaveLength(2);
      expect(initial).toContain('disabled=""');
      const selected = toggleEffectSelection(view, new Set(), options[0]);
      expect([...selected]).toEqual([options[0]]);
      const switched = toggleEffectSelection(view, selected, options[1]);
      expect([...switched]).toEqual([options[1]]);
      const confirmed = render(switched);
      expect(confirmed.match(/aria-pressed="true"/g)).toHaveLength(1);
      expect(confirmed).not.toContain('disabled=""');
      expect(toggleEffectSelection(view, switched, options[1]).size).toBe(0);

      view.pendingDecision!.choices = [options[0]];
      const single = render(new Set());
      expect(single).toContain(restore);
      expect(single).not.toContain(banish);
      expect(single).toContain('aria-pressed="false"');
      expect(single).toContain('disabled=""');
      expect(render(switched)).toContain('disabled=""');
      expect(toggleEffectSelection(view, new Set(), options[1]).size).toBe(0);
      expect(submit).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([
    ["en", "Opponent’s face-down Base card 1", "Opponent’s face-down Base card 6", "1 card from your hand"],
    ["zh", "对方基地第 1 张盖卡", "对方基地第 6 张盖卡", "选择 1 张手牌舍弃"],
    ["th", "การ์ดคว่ำในฐานฝ่ายตรงข้ามใบที่ 1", "การ์ดคว่ำในฐานฝ่ายตรงข้ามใบที่ 6", "เลือกการ์ดบนมือ 1 ใบ"],
  ] as const)("keeps numbered backs anonymous and submits the offered IDs intact in %s", (locale, first, last, prompt) => {
    const choices = ["cost", "hidden:base:6", "hidden:base:1", "hidden:base:4"];
    const view = effectView({ ...decision, min: 3, max: 3, choices, prompt: "选择我方 1 张手牌舍弃，并选择敌方基地 2 张盖卡撤退" });
    view.players[0].hand = [card];
    view.players[0].handCount = 1;
    view.players[1].baseCoveredCount = 6;
    view.decisionCards = [card];
    const selection = ["hidden:base:6", "cost", "hidden:base:1"];
    const partial = toggleEffectSelection(view, new Set([selection[0]]), selection[1]);
    expect(effectSelectionAnswer(view, partial)).toBeNull();
    expect(toggleEffectSelection(view, partial, "hidden:base:2")).toEqual(partial);
    const selectedCardIds = toggleEffectSelection(view, partial, selection[2]);
    expect(effectSelectionAnswer(view, selectedCardIds)).toEqual({ type: "ANSWER_DECISION", decisionId: decision.id, cardIds: selection });
    expect(toggleEffectSelection(view, selectedCardIds, "hidden:base:4")).toEqual(selectedCardIds);
    expect(toggleEffectSelection(view, selectedCardIds, selection[2])).toEqual(partial);
    const submit = vi.fn();
    vi.stubGlobal("localStorage", { getItem: (key: string) => key === "hero-rush:locale" ? locale : null });
    try {
      const panel = renderToStaticMarkup(createElement(LocaleProvider, {
        children: createElement(ActionPanelV2, {
          view, narrow: true, selectedCardIds, cardByDefinitionId: new Map(), onToggleCard: vi.fn(), onClear: vi.fn(), onSubmit: submit,
        }),
      }));
      expect(panel).toContain(prompt);
      expect(panel).not.toContain('disabled=""');
      expect(panel).not.toContain("Option ");
      expect(panel.match(/card-back-main\.png/g)).toHaveLength(3);
      expect(submit).not.toHaveBeenCalled();
      const board = renderToStaticMarkup(createElement(LocaleProvider, {
        children: createElement(PlayerBoardV2, {
          db: { total_cards: 0, total_variants: 0, packages: [], attributes: {}, rarities: {}, cards: [], card_groups: {} },
          player: view.players[1], playerSeat: 1, perspective: "opponent", viewerOwnsBoard: false, activeTurn: false,
          selectedCardIds, selectableCardIds: new Set(choices), cardByDefinitionId: new Map(),
        }),
      }));
      expect(board.match(/hero-rush-v2-hidden-base-resource/g)).toHaveLength(3);
      for (const html of [panel, board]) {
        expect(html).not.toContain("hidden:");
        expect(html).not.toContain("data-card-id=");
        expect(html.indexOf(first)).toBeGreaterThan(-1);
        expect(html.indexOf(last)).toBeGreaterThan(html.indexOf(first));
        expect(html.match(/aria-pressed="true"/g)).toHaveLength(2);
        expect(html.match(/aria-pressed="false"/g)).toHaveLength(1);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("offers only positions 1 to 6 and supports a single anonymous target without decisionCards or a mixed hint", () => {
    const choices = ["hidden:base:5", "hidden:base:2"];
    expect(hiddenBaseChoices([...choices, "hidden:base:0", "hidden:base:7", "hidden:base:01", "hidden:base:2x", "cost"])).toEqual([
      { id: choices[1], position: 2 }, { id: choices[0], position: 5 },
    ]);
    const view = effectView({ ...decision, choices, choiceKind: undefined, min: 1, max: 1, prompt: "选择敌方基地 1 张盖卡撤退" });
    const selectedCardIds = toggleEffectSelection(view, new Set([choices[0]]), choices[1]);
    expect(effectSelectionAnswer(view, selectedCardIds)?.cardIds).toEqual([choices[1]]);
    expect(effectSelectionAnswer(view, new Set(["hidden:base:3"]))).toBeNull();
    const html = renderToStaticMarkup(createElement(LocaleProvider, {
      children: createElement(ActionPanelV2, {
        view, selectedCardIds, cardByDefinitionId: new Map(), onToggleCard: vi.fn(), onClear: vi.fn(), onSubmit: vi.fn(),
      }),
    }));
    expect(html.match(/card-back-main\.png/g)).toHaveLength(2);
    expect(html).not.toContain("hidden:base:");
  });

  it("preserves visible targets alongside all six numbered backs and translates both alternatives", () => {
    const backs = Array.from({ length: 6 }, (_, i) => `hidden:base:${i + 1}`);
    const offered = {
      ...decision, min: 1, max: 3, choices: ["cost", ...backs],
      prompt: "选择敌方场上 1 张 Lv3 角色，或敌方基地 3 张盖卡撤退",
    };
    const view = { pendingDecision: offered, decisionCards: [card] };
    expect(hiddenBaseChoices(offered.choices).map(item => item.id)).toEqual(backs);
    expect(effectSelectionAnswer(view, new Set(["cost"]))?.cardIds).toEqual(["cost"]);
    const chosen = [backs[3], backs[1], backs[5]];
    expect(effectSelectionAnswer(view, new Set(chosen))?.cardIds).toEqual(chosen);
    for (const locale of ["zh", "en", "th"] as const) {
      const prompt = battlePrompt(offered, translator(locale));
      expect(prompt).toContain("Lv3");
      expect(prompt.match(/3/g)).toHaveLength(2);
      if (locale !== "zh") expect(prompt).not.toMatch(/\p{Script=Han}/u);
    }
  });

  it("BP01-094 offers a translated random mode without exposing individual backs", () => {
    const mode = "mode:random-base:3";
    const offered = { ...decision, min: 1, max: 1, choices: ["cost", mode], prompt: "选择敌方场上 1 张 Lv3 角色，或随机撤退敌方基地 3 张盖卡" };
    const view = { pendingDecision: offered, decisionCards: [card] };
    expect(effectSelectionAnswer(view, new Set([mode]))?.cardIds).toEqual([mode]);
    expect(effectSelectionAnswer(view, new Set(["hidden:base:1"]))).toBeNull();
    for (const locale of ["zh", "en", "th"] as const) {
      const t = translator(locale);
      const labels = effectOptionLabels(offered, [{ card, zone: "基地区", covered: false }], t);
      expect(labels).toHaveLength(1);
      const random = { zh: "随机", en: "random", th: "สุ่ม" }[locale];
      expect(labels[0].label).toContain(random);
      expect(battlePrompt(offered, t)).toContain(random);
      expect(battlePrompt({ ...offered, prompt: "随机撤退敌方基地 3 张盖卡" }, t).toLowerCase()).toContain(random);
    }
  });

  it("requires three distinct cost groups and one zone, replacing a reprint in the same group", () => {
    const choices = ["a", "copy", "b", "c", "d", "zone:base", "zone:rear"];
    const view = { pendingDecision: { ...decision, min: 4, max: 4, choices },
      decisionCards: [0, 0, 1, 2, 3].map((costGroup, i) => ({ ...card, instanceId: choices[i], costGroup })) };
    expect(effectSelectionReady(view, new Set(["a", "copy", "b", "zone:base"]))).toBe(false);
    expect(effectSelectionReady(view, new Set(["a", "b", "c", "d"]))).toBe(false);
    const costs = new Set(["a", "b", "c"]);
    expect(toggleEffectSelection(view, costs, "d")).toEqual(costs);
    const paid = toggleEffectSelection(view, costs, "zone:rear");
    const switched = toggleEffectSelection(view, paid, "copy");
    expect(switched).toEqual(new Set(["copy", "b", "c", "zone:rear"]));
    expect(effectSelectionReady(view, switched)).toBe(true);
    expect(toggleEffectSelection(view, switched, "b")).toEqual(new Set(["copy", "c"]));
  });

  it("keeps breach buttons distinct from cards, board locations and deck ordering", () => {
    const choices = ["cost", "zone:base", "breach:flankRight", "breach:flankLeft", "future:opaque"];
    const options = effectOptionLabels({ ...decision, choices }, [{ card, zone: "基地区", covered: false }], translator("en"));
    expect(options).toEqual([
      { id: "breach:flankRight", label: "Breach · Right flank" },
      { id: "breach:flankLeft", label: "Breach · Left flank" },
      { id: "future:opaque", label: "Option 3" },
    ]);
    expect(effectOptionLabels({ ...decision, choiceKind: "deck_reorder", choices: ["split:0"] }, [], translator("en"))).toEqual([]);
    const attack = { pendingDecision: { ...decision, choices, min: 1, max: 1 }, decisionCards: [card] };
    expect([...toggleEffectSelection(attack, new Set(["cost"]), "breach:flankLeft")]).toEqual(["breach:flankLeft"]);
    expect([...toggleEffectSelection(attack, new Set(["breach:flankLeft"]), "cost")]).toEqual(["cost"]);
  });

  it.each([
    ["zh", "还需支付 2 级", "费用正好", "超出 1 级", "当前无可用应对", "选择应对", "不能用于本次号召支付", "等待对方应对", "选择可搭配的卡牌"],
    ["en", "Need 2 more", "Exact cost", "Over by 1", "No counter available", "Choose a counter", "cannot pay for this call", "Waiting for your opponent", "Choose a matching card"],
    ["th", "ขาดอีก 2 เลเวล", "จ่ายครบแล้ว", "เกิน 1 เลเวล", "ไม่มีการ์ดที่ใช้โต้กลับได้", "เลือกการ์ดโต้กลับ", "ใช้การ์ดนี้จ่ายค่าเรียกครั้งนี้ไม่ได้", "รอฝ่ายตรงข้าม", "เลือกการ์ดที่จับคู่กันได้"],
  ] as const)("shows projected payment, counter and paired-choice feedback in %s", (locale, short, exact, over, pass, counter, unavailable, waiting, next) => {
    const view = effectView({
      kind: "SUMMON_PAYMENT", actor: 0, id: "pay", min: 1, max: 3, requiredLevel: 3,
      choices: ["cost", "second", "third"], prompt: "",
      continuation: { kind: "RESUME_SUMMON_PAYMENT", cardId: "summon", summonKind: "action" },
    });
    // None of these payments matches the cards' printed or effective level.
    view.decisionCards = [{ ...card, paymentValue: 1 }, { ...card, instanceId: "second", paymentValue: 2 }, { ...card, instanceId: "third", paymentValue: 1 }];
    const t = translator(locale);
    vi.stubGlobal("document", { body: {} });
    vi.stubGlobal("localStorage", { getItem: (key: string) => key === "hero-rush:locale" ? locale : null });
    const render = (...ids: string[]) => renderToStaticMarkup(createElement(LocaleProvider, {
      children: createElement(ActionPanelV2, {
        view, narrow: true, selectedCardIds: new Set(ids), cardByDefinitionId: new Map(),
        onToggleCard: vi.fn(), onClear: vi.fn(), onSubmit: vi.fn(),
      }),
    }));
    try {
      expect(render("cost", "second")).toContain('disabled=""');
      view.availableActions = ["ANSWER_DECISION", "CANCEL_SUMMON_PAYMENT"];
      expect(render("cost")).toContain(short);
      expect(render("cost")).toContain('disabled=""');
      expect(render("cost", "second")).toContain(exact);
      expect(render("cost", "second")).toContain('aria-keyshortcuts="Space"');
      expect(render("cost", "second")).not.toContain('disabled=""');
      expect(render("cost", "second", "third")).toContain(over);
      expect(render("cost", "second", "stale")).toContain('disabled=""');
      view.availableActions = [];
      expect(unavailableHint(view, "other", new Set(), t)).toContain(unavailable);
      expect(unavailableHint(view, "cost", new Set(["cost"]), t)).toBeUndefined();
      view.pendingDecision = null;
      view.decisionCards = [];
      view.flow = { kind: "TURN_RESPONSE", actor: 1, priority: 1 };
      expect(unavailableHint(view, "cost", new Set(), t)).toContain(waiting);
      view.flow = { kind: "TURN_RESPONSE", actor: 0, priority: 0 };
      expect(render()).toBe("");
      view.availableActions = ["PASS_PRIORITY"];
      expect(render()).toContain(pass);
      view.legalActions = [{ type: "ACTIVATE_EFFECT", sourceCardId: "cost", effectIds: ["ability"] }];
      expect(render()).toContain(counter);
      expect(render()).not.toContain(pass);
      view.pendingDecision = { ...decision, choiceKind: "card", choices: ["cost", "other"] };
      view.decisionCards = [{ ...card, partnerChoices: ["other"] }, { ...card, instanceId: "other", partnerChoices: ["cost"] }];
      view.players[0].void = view.decisionCards;
      const paired = render("cost");
      expect(paired).toContain(next);
      expect(paired.match(/data-companion="true"/g)).toHaveLength(1);
      expect(render("cost", "other")).not.toContain(next);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([["en", "Pay 2", "Counter"], ["zh", "支付 2", "应对"], ["th", "จ่าย 2", "โต้กลับ"]] as const)(
    "marks only visible payment and response cards in %s", (locale, pay, counter) => {
      const player = effectView(null).players[0];
      player.baseCovered = [card];
      player.baseCoveredCount = 1;
      player.hand = [{ ...card, instanceId: "answer" }];
      player.handCount = 1;
      const render = (viewerOwnsBoard: boolean) => renderToStaticMarkup(createElement(LocaleProvider, {
        children: createElement(PlayerBoardV2, {
          db: { total_cards: 0, total_variants: 0, packages: [], attributes: {}, rarities: {}, cards: [], card_groups: {} },
          player, playerSeat: 0, perspective: "self", viewerOwnsBoard, activeTurn: true, narrow: true,
          cardByDefinitionId: new Map(), selectedCardIds: new Set(["cost"]), selectableCardIds: new Set(["cost", "answer"]),
          cardEmphasis: new Map<string, { paymentValue: number } | "response">([["cost", { paymentValue: 2 }], ["answer", "response"]]),
        }),
      }));
      vi.stubGlobal("localStorage", { getItem: (key: string) => key === "hero-rush:locale" ? locale : null });
      try {
        const own = render(true);
        expect(own).toContain(pay);
        expect(own).toContain('aria-description="' + counter + '"');
        expect(own).toMatch(/data-card-id="cost"[^>]*aria-pressed="true"[^>]*data-emphasis="payment"/);
        const hidden = render(false);
        expect(hidden).not.toContain(pay);
        expect(hidden).not.toContain('data-emphasis=');
        expect(hidden).not.toContain('data-card-id=');
      } finally {
        vi.unstubAllGlobals();
      }
    },
  );

  it("replaces an incompatible partner and blocks a same-side answer", () => {
    const view = {
      pendingDecision: { ...decision, choices: ["a", "b", "c"], min: 2, max: 2, choiceKind: "card" as const },
      decisionCards: ["a", "b", "c"].map(instanceId => ({
        ...card, instanceId, partnerChoices: instanceId === "c" ? ["a", "b"] : ["c"],
      })),
    };
    expect(companionChoices(view, new Set(["a"]))).toEqual(new Set(["c"]));
    expect(companionChoices(view, new Set(["c"]))).toEqual(new Set(["a", "b"]));
    expect(companionChoices({ ...view, decisionCards: [{ ...card, instanceId: "a", partnerChoices: [] }] }, new Set(["a"]))).toEqual(new Set());
    expect(companionChoices(view, new Set(["a", "b"]))).toBeUndefined();
    expect(effectSelectionAnswer(view, new Set(["a", "b"]))).toBeNull();
    const changed = toggleEffectSelection(view, new Set(["a"]), "b");
    expect([...changed]).toEqual(["b"]);
    expect(effectSelectionAnswer(view, toggleEffectSelection(view, changed, "c"))?.cardIds).toEqual(["b", "c"]);
  });

  it("requires a slot only when the selected reveal can place a character", () => {
    const view = {
      pendingDecision: { ...decision, min: 1, max: 2, choices: ["same", "other", "zone:rear"] },
      decisionCards: [
        { ...card, instanceId: "same", placementOptions: [["same", "zone:rear"]] },
        { ...card, instanceId: "other", placementOptions: [["other"]] },
      ],
    };
    const selected = new Set(["same"]);
    expect(effectSelectionReady(view, selected)).toBe(false);
    expect(effectSelectionReady(view, new Set(["zone:rear"]))).toBe(false);
    expect(effectDestinations(view, selected)).toEqual(["rear"]);
    const placed = toggleEffectSelection(view, selected, "zone:rear");
    expect(effectSelectionReady(view, placed)).toBe(true);
    const changed = toggleEffectSelection(view, placed, "other");
    expect(effectDestinations(view, changed)).toEqual([]);
    expect(effectSelectionAnswer(view, changed)?.cardIds).toEqual(["other"]);
  });

  it("only offers the post-payment slot with the matching follow-up when applicable", () => {
    const view = {
      pendingDecision: { ...decision, min: 2, max: 3, choices: ["cost", "other", "target", "zone:rear", "zone:vanguard"] },
      decisionCards: [
        { ...card, instanceId: "cost", placementOptions: [["cost", "target", "zone:rear"]] },
        { ...card, instanceId: "other", placementOptions: [["other", "zone:vanguard"]] },
        { ...card, instanceId: "target", placementOptions: [] },
      ],
    };
    expect(effectDestinations(view, new Set(["cost"]))).toEqual([]);
    expect(companionChoices(view, new Set(["cost"]))).toEqual(new Set(["target"]));
    expect(companionChoices(view, new Set(["target"]))).toEqual(new Set(["cost"]));
    expect(companionChoices(view, new Set(["other"]))).toBeUndefined();
    const pair = toggleEffectSelection(view, new Set(["target"]), "cost");
    expect(effectDestinations(view, pair)).toEqual(["rear"]);
    expect(effectSelectionReady(view, pair)).toBe(false);
    const complete = toggleEffectSelection(view, pair, "zone:rear");
    expect(effectSelectionReady(view, complete)).toBe(true);
    const change = toggleEffectSelection(view, complete, "other");
    expect([...change]).toEqual(["other"]);
    expect(effectSelectionReady(view, toggleEffectSelection(view, change, "zone:vanguard"))).toBe(true);
  });

  it("uses the server's exact card and position pairs, including an empty result", () => {
    for (const choices of [["zone:rear", "zone:flankLeft"], ["zone:base"], []]) {
      const view = { pendingDecision: decision, decisionCards: [{ ...card, destinationChoices: choices }] };
      expect(effectDestinations(view, new Set(["cost"]))).toEqual(choices.slice(0, 1).map(id => id.slice(5)));
      expect(effectDestinations(view, new Set(["stale"]))).toEqual([]);
      expect(effectDestinations(view, new Set())).toEqual([]);
    }
  });

  it("shows direct locations without requiring a target card or guessing from its stats", () => {
    const view = { pendingDecision: { ...decision, choiceKind: "field_location" as const }, decisionCards: [] };
    expect(effectDestinations(view, new Set())).toEqual(["rear", "base"]);
    expect(effectDestinations({ pendingDecision: null, decisionCards: [] }, new Set())).toEqual([]);
  });

  it("allows payment alone or a complete optional placement in either card order, using only the payment's destinations", () => {
    const view = {
      pendingDecision: { ...decision, min: 1, max: 3, choices: ["cost", "other", "blocked", "hand", "next", "zone:rear", "zone:vanguard", "zone:flankLeft"] },
      decisionCards: [
        { ...card, destinationChoices: ["zone:rear", "zone:flankLeft"] },
        { ...card, instanceId: "other", destinationChoices: ["zone:vanguard", "zone:flankLeft"] },
        { ...card, instanceId: "blocked", destinationChoices: [] },
        { ...card, instanceId: "hand" }, { ...card, instanceId: "next" },
      ],
    };
    for (const ids of [[], ["hand"], ["next", "hand"], ["cost"], ["cost", "other"], ["blocked", "hand"]]) {
      const current = new Set(ids);
      expect(effectDestinations(view, current)).toEqual([]);
      expect(toggleEffectSelection(view, current, "zone:rear")).toEqual(current);
      expect(effectSelectionReady(view, current)).toBe(ids.length === 1 && ids[0] === "cost");
    }
    expect(effectSelectionReady(view, new Set(["blocked"]))).toBe(true);
    for (const ids of [["cost", "hand"], ["hand", "cost"]]) {
      const cards = new Set(ids);
      expect(effectDestinations(view, cards)).toEqual(["rear", "flankLeft"]);
      expect(effectSelectionReady(view, cards)).toBe(false);
      expect(toggleEffectSelection(view, cards, "zone:vanguard")).toEqual(cards);
      expect(effectSelectionReady(view, new Set([...ids, "zone:vanguard"]))).toBe(false);
      const placed = toggleEffectSelection(view, cards, "zone:rear");
      expect([...placed]).toEqual([...ids, "zone:rear"]);
      expect(effectSelectionReady(view, placed)).toBe(true);
      expect([...toggleEffectSelection(view, placed, "zone:flankLeft")]).toEqual([...ids, "zone:flankLeft"]);
      const withoutCost = toggleEffectSelection(view, placed, "cost");
      expect([...withoutCost]).toEqual(["hand"]);
      expect(effectDestinations(view, toggleEffectSelection(view, withoutCost, "other"))).toEqual(["vanguard", "flankLeft"]);
    }
  });

  it("does not infer an optional placement pattern from mixed counts alone", () => {
    const view = {
      pendingDecision: { ...decision, min: 1, max: 3, choices: ["cost", "second", "zone:rear"] },
      decisionCards: [card, { ...card, instanceId: "second" }],
    };
    expect(effectDestinations(view, new Set())).toEqual(["rear"]);
    expect(effectSelectionReady(view, new Set(["zone:rear"]))).toBe(true);
    expect(effectSelectionReady(view, new Set(["second"]))).toBe(true);
    expect(effectDestinations(view, new Set(["cost", "second"]))).toEqual(["rear"]);
  });

  it("keeps all six cards clickable until the seventh choice and preserves them when switching destinations", () => {
    const costs = ["first", "second", "third", "fourth", "fifth", "sixth"];
    const view = {
      pendingDecision: { ...decision, choices: [...costs, "zone:base", "zone:rear"], min: 7, max: 7 },
      decisionCards: costs.map(instanceId => ({ ...card, instanceId })),
    };
    let selected = new Set<string>();
    for (const id of costs) {
      expect(effectDestinations(view, selected)).toEqual([]);
      expect(toggleEffectSelection(view, selected, "zone:base")).toEqual(selected);
      selected = toggleEffectSelection(view, selected, id);
    }
    expect(effectDestinations(view, selected)).toEqual(["base", "rear"]);
    const base = toggleEffectSelection(view, selected, "zone:base");
    expect([...base]).toEqual([...costs, "zone:base"]);
    const rear = toggleEffectSelection(view, base, "zone:rear");
    expect([...rear]).toEqual([...costs, "zone:rear"]);
    expect([...toggleEffectSelection(view, rear, "zone:base")]).toEqual([...base]);
    expect([...toggleEffectSelection(view, base, "zone:base")]).toEqual(costs);
    const reduced = toggleEffectSelection(view, base, costs[2]);
    expect([...reduced]).toEqual(costs.filter(id => id !== costs[2]));
    expect(effectDestinations(view, reduced)).toEqual([]);
    expect([...selected]).toEqual(costs);
  });

  it.each([
    ["en", "Place in base", false],
    ["zh", "点击基地区作为合法落点", true],
    ["th", "วางที่ฐาน", true],
  ] as const)("displays a separate %s base destination without covering the cards", (locale, label, narrow) => {
    const costCards = Array.from({ length: 6 }, (_, i) => ({ ...card, instanceId: `cost-${i}` }));
    const costs = costCards.map(item => item.instanceId);
    const view = {
      pendingDecision: { ...decision, choices: [...costs, "zone:base"], min: 7, max: 7 },
      decisionCards: costCards,
    };
    const player: PlayerViewV2 = {
      name: "A", hand: [], handCount: 0, deckCount: 1, rushDeckCount: 1,
      baseCards: costCards.slice(0, 3), baseCovered: costCards.slice(3), baseCoveredCount: 3,
      field: { vanguard: [], flankLeft: [], flankRight: [], rear: [] },
      timeline: [], retreat: [], void: [], attached: [], attackedCardIds: [], exhaustedCardIds: [],
    };
    const render = (selection: Set<string>) => renderToStaticMarkup(createElement(LocaleProvider, {
      children: createElement(PlayerBoardV2, {
        db: { total_cards: 0, total_variants: 0, packages: [], attributes: {}, rarities: {}, cards: [], card_groups: {} },
        player, playerSeat: 0, perspective: "self", viewerOwnsBoard: true, activeTurn: true, narrow,
        cardByDefinitionId: new Map(), selectedCardIds: selection, selectableCardIds: new Set(view.pendingDecision.choices),
        targetableDestinations: new Set(effectDestinations(view, selection)),
      }),
    }));
    vi.stubGlobal("localStorage", { getItem: (key: string) => key === "hero-rush:locale" ? locale : null });
    try {
      expect(render(new Set(costs.slice(0, 5)))).not.toContain("hero-rush-v2-base-destination-hit-layer");
      const html = render(new Set([...costs, "zone:base"]));
      expect(html.match(/<button[^>]*aria-disabled="false"[^>]*data-card-id="cost-\d"/g)).toHaveLength(6);
      const button = html.match(/<button[^>]*data-ui-contract="hero-rush-v2-base-destination-hit-layer"[^>]*>/)?.[0];
      expect(button).toContain(`aria-label="${label}"`);
      expect(button).toContain('aria-pressed="true"');
      expect(button).not.toContain("inset-0");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("keeps direct location decisions inline, without obscuring the board", () => {
    const view = effectView({ ...decision, choiceKind: "field_location", min: 1, max: 1, choices: ["zone:base"] });
    view.availableActions = ["ANSWER_DECISION", "CANCEL_EFFECT_TARGETS"];
    vi.stubGlobal("document", { body: {} });
    try {
      const html = renderToStaticMarkup(createElement(LocaleProvider, {
        children: createElement(ActionPanelV2, {
          view, narrow: true, selectedCardIds: new Set<string>(), cardByDefinitionId: new Map(),
          onToggleCard: vi.fn(), onClear: vi.fn(), onSubmit: vi.fn(),
        }),
      }));
      expect(html).toContain('data-ui-contract="hero-rush-v2-direct-location-choice"');
      expect(html).not.toMatch(/role="dialog"|data-ui-contract="hero-rush-v2-decision-modal"/);
      expect(html).toMatch(/取消发动|Cancel effect|ยกเลิกเอฟเฟกต์/);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("accepts base as the only projected destination and rejects stale or unpaired choices", () => {
    const view = { pendingDecision: decision, decisionCards: [{ ...card, destinationChoices: ["zone:base"] }] };
    const initial = new Set(["cost"]);
    expect(toggleEffectSelection(view, initial, "zone:rear")).toEqual(initial);
    expect(toggleEffectSelection(view, initial, "zone:flankLeft")).toEqual(initial);
    const chosen = toggleEffectSelection(view, initial, "zone:base");
    expect([...chosen]).toEqual(["cost", "zone:base"]);
    expect(toggleEffectSelection(view, new Set(), "cost")).toEqual(chosen);
    expect(toggleEffectSelection(view, chosen, "zone:rear")).toEqual(chosen);
    expect(toggleEffectSelection(view, chosen, "cost").size).toBe(0);
    const direct = { pendingDecision: { ...decision, choiceKind: "field_location" as const, min: 1, max: 1, choices: ["zone:base"] }, decisionCards: [] };
    expect(effectDestinations(direct, new Set())).toEqual(["base"]);
    expect(effectDestinations({ ...view, pendingDecision: { ...decision, choices: ["cost", "zone:rear"] } }, initial)).toEqual([]);
  });

  it.each([["zh", "后卫区"], ["en", "Rear"], ["th", "แนวหลัง"]] as const)("offers a reachable placement inside the narrow pile picker in %s", (locale, label) => {
    const view = effectView(decision);
    view.players[0].retreat = [card];
    view.decisionCards = [{ ...card, destinationChoices: ["zone:rear"] }];
    vi.stubGlobal("document", { body: {} });
    vi.stubGlobal("localStorage", { getItem: (key: string) => key === "hero-rush:locale" ? locale : null });
    const render = (narrow: boolean, ids: string[]) => renderToStaticMarkup(createElement(LocaleProvider, {
      children: createElement(ActionPanelV2, {
        view, narrow, selectedCardIds: new Set(ids), cardByDefinitionId: new Map(),
        onToggleCard: vi.fn(), onClear: vi.fn(), onSubmit: vi.fn(),
      }),
    }));
    try {
      expect(render(true, [])).not.toContain("data-placement");
      expect(render(false, ["cost"])).not.toContain("data-placement");
      const menu = render(true, ["cost"]);
      expect(menu).toContain(label);
      expect(menu).not.toContain('data-placement="base"');
      expect(menu).toContain('data-placement="rear" aria-pressed="false"');
      expect(render(true, ["cost", "zone:rear"])).toContain('data-placement="rear" aria-pressed="true"');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("requires a projected card and its own destination before submitting a two-part placement", () => {
    const view = {
      pendingDecision: { ...decision, choices: [...decision.choices, "other"] },
      decisionCards: [
        { ...card, destinationChoices: ["zone:base"] },
        { ...card, instanceId: "other", destinationChoices: ["zone:rear"] },
      ],
    };
    for (const invalid of [["cost", "other"], ["cost", "zone:rear"], ["zone:rear", "zone:base"], ["zone:base", "cost"]]) {
      expect(effectSelectionAnswer(view, new Set(invalid))).toBeNull();
    }
    const first = new Set(["cost", "zone:base"]);
    expect(effectSelectionAnswer(view, first)?.cardIds).toEqual(["cost", "zone:base"]);
    const changed = toggleEffectSelection(view, first, "other");
    expect([...changed]).toEqual(["other"]);
    expect(effectDestinations(view, changed)).toEqual(["rear"]);
    expect(effectSelectionAnswer(view, toggleEffectSelection(view, changed, "zone:rear"))?.cardIds).toEqual(["other", "zone:rear"]);
  });

  it.each(["zh", "en", "th"] as const)("describes both retreat placement costs in %s", locale => {
    const prompt = (text: string) => battlePrompt({ ...decision, prompt: text }, translator(locale));
    expect(prompt("选择我方战区 1 张人类角色撤退，并选择莫比亚斯的放置战区")).toMatch(/人类|Human|มนุษย์/);
    expect(prompt("选择我方战区 1 张 Lv6 角色撤退，并选择此卡的场上落点")).toContain("Lv6");
    expect(prompt("舍弃 1 张手牌，随机撤退敌方基地 2 张盖卡")).toMatch(/随机|random|สุ่ม/i);
  });

  it("leaves ordinary mixed card selections alone and supports an optional card with a required position", () => {
    const view = { pendingDecision: { ...decision, choices: ["a", "b"] }, decisionCards: [] };
    expect([...toggleEffectSelection(view, new Set(["a"]), "b")]).toEqual(["a", "b"]);
    expect(effectDestinations(view, new Set(["a"]))).toEqual([]);
    const optional = { pendingDecision: { ...decision, min: 1 }, decisionCards: [] };
    expect(effectDestinations(optional, new Set())).toEqual(["rear", "base"]);
  });

  it("uses labels carried by confirmed server events", () => {
    const labels = buildAuthoritativeEffectLabelsV2([
      { type: "EFFECT_PRESENTED", sourceCardId: "card-1", effectId: "effect-1", effectLabel: "权威标签" },
      { type: "EFFECT_QUEUED", sourceCardId: "card-1", effectId: "effect-1" },
    ]);
    expect(authoritativeEffectNameV2(labels, "card-1", "effect-1", "测试卡")).toBe("「权威标签」");
  });

  it("does not infer rule labels when the authoritative event is absent", () => {
    expect(authoritativeEffectNameV2(new Map(), "card-1", "effect-1", "测试卡")).toBe("测试卡的效果");
  });
});
