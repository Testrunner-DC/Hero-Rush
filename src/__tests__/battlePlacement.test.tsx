import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import type { BattleViewV2, CardDatabase, VisibleCardV2 } from "@hero-rush/game-core";
import { LocaleProvider, translator } from "../i18n/locale";
import { effectView } from "./battleFixture";
import { cardPlacement } from "../features/battle/presentation/cardPlacementV2";
import { currentFormation, previewFormation, swapFormation } from "../features/battle/presentation/formationV2";
import { battleFeed, formatBattleLog } from "../features/battle/presentation/battleLogV2";
import { battleRecord } from "../features/battle/presentation/battleRecord";
import BattleScreen from "../components/battle-v2/BattleScreenV2";
import ActionPanel from "../components/battle-v2/ActionPanelV2";

const card = (instanceId: string): VisibleCardV2 => ({
  instanceId, definitionId: "print", level: 1, effectiveLevel: 1, range: 1, effectiveRange: 1,
  power: 500, effectivePower: 500, keywords: [], gainedKeywords: [], effectIds: [],
});
const deploy = { type: "DEPLOY_BASE", cardId: "a" } as const;
const summon = { type: "SUMMON_CHARACTER" as const, cardId: "a", destinations: ["rear", "base"] } satisfies BattleViewV2["legalActions"][number];

describe("projected placement permissions", () => {
  it("offers two choices only at a destination shared by both actions", () => {
    const view = effectView();
    view.legalActions = [deploy, summon];
    const placing = cardPlacement(view, "a", "a");
    expect(placing.resolve("base")).toEqual({ deploy, call: { type: summon.type, cardId: "a", destination: "base" } });
    expect(placing.resolve("rear")).toEqual({ type: summon.type, cardId: "a", destination: "rear" });
    expect(placing.resolve("flankLeft")).toBeNull();
    expect(cardPlacement(view, "a", "b").resolve("base")).toEqual(deploy);
    expect(cardPlacement(view, "b", "b").destinations.size).toBe(0);
    view.legalActions = [deploy, { ...summon, destinations: ["rear"] }];
    expect(cardPlacement(view, "a", "a").resolve("base")).toEqual(deploy);
  });

  it("does not bypass payment or a pending decision via a highlighted slot", () => {
    const view = effectView();
    view.legalActions = [deploy, { ...summon, requiresPayment: true }];
    const placing = cardPlacement(view, "a", "a");
    expect(placing.summon?.requiresPayment).toBe(true);
    expect(placing.resolve("rear")).toBeNull();
    expect(placing.resolve("base")).toEqual(deploy);
    view.pendingDecision = { id: "m", kind: "MULLIGAN", actor: 0, min: 0, max: 6, choices: ["a"],
      continuation: { kind: "AFTER_MULLIGAN", nextActor: 1 } };
    expect(cardPlacement(view, "a", "a").resolve("base")).toBeNull();
  });

  it("retains the server's movement origin and rejects absent destinations", () => {
    const view = effectView();
    view.legalActions = [{ type: "MOVE_BATTLE_BASE", cardId: "a", from: "base", destinations: ["flankLeft"] }];
    const movement = cardPlacement(view, "a", null);
    expect(movement.resolve("rear")).toBeNull();
    expect(movement.resolve("flankLeft")).toEqual({ type: "MOVE_BATTLE_BASE", cardId: "a", from: "base", destination: "flankLeft" });
  });

  it.each([0, 1] as const)("swaps only seat %i, keeping authoritative state unchanged", viewer => {
    const view = effectView();
    view.viewer = viewer;
    const player = view.players[viewer];
    player.field.rear.push(card("a"));
    player.field.flankLeft.push(card("b"));
    const saved = structuredClone(view);
    const layout = currentFormation(view);
    expect(swapFormation(layout, "foreign", "rear")).toBe(layout);
    expect(swapFormation(layout, "a", "rear")).toBe(layout);
    const swapped = swapFormation(layout, "a", "flankLeft");
    const final = swapFormation(swapped, "b", "vanguard");
    const preview = previewFormation(view, final);
    expect(preview[1 - viewer]).toBe(view.players[1 - viewer]);
    expect(preview[viewer].field).toEqual({ rear: [], vanguard: [card("b")], flankLeft: [card("a")], flankRight: [] });
    expect(view).toEqual(saved);
  });
});

describe("rendered battle workspace", () => {
  it.each(["zh", "en", "th"] as const)("keeps distinct casts and groups their results without linking private cards in %s", locale => {
    const view = effectView();
    view.players[0].baseCovered = [card("hidden")];
    view.players[0].hand = [card("hand")];
    const source = { actor: 0, sourceCardId: "unit", effectId: "cast" };
    const cast = { type: "EFFECT_PRESENTED", ...source, effectLabel: "支援" };
    const events = [
      { type: "BASE_DEPLOYED", actor: 0, cardId: "unit", drawnCount: 1 },
      { type: "CARDS_PLACED_IN_BASE", actor: 0, cardIds: ["hidden"], face: "down" },
      { type: "CARDS_RETURNED_TO_HAND", cardIds: ["hand"] },
      { type: "EFFECT_TARGETS_REQUESTED", ...source },
      { type: "EFFECT_TARGETS_SELECTED", ...source, targetCardIds: ["target"] },
      cast, { type: "CARD_VALUE_CHANGED", sourceCardId: "unit", targetCardId: "target", valueType: "power", delta: -500 },
      cast, { type: "CARD_VALUE_CHANGED", sourceCardId: "another", targetCardId: "target", valueType: "power", delta: 500 },
    ];
    const rows = battleRecord(battleFeed(events, view, ["unit","target","hidden","hand"].map(card), new Map(), vi.fn(),
      { locale, t: translator(locale) }), view);
    expect(rows.map(row => row.main.card?.instanceId)).toEqual([undefined, undefined, undefined, "unit", "unit", "target"]);
    expect(rows[3].steps.map(s => s.card?.instanceId)).toEqual(["target"]);
    expect(rows[4].occurrence).toBe(1);
    expect(rows[4].steps).toHaveLength(0);
  });

  it.each(["zh", "en", "th"] as const)("only shows public, known log events in %s", locale => {
    const view = effectView();
    view.players[1].name = "Winner77";
    const events = [{ type: "GAME_WON", winner: 1 }, null, { type: "FUTURE_EVENT" },
      { type: "CARDS_REVEALED", presentationOnly: true },
      ...Array.from({ length: 32 }, () => ({ type: "EFFECT_QUEUED", sourceCardId: "secret" }))];
    const lines = formatBattleLog(events, view, [], new Map(), vi.fn(), { locale, t: translator(locale) });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("Winner77");
  });

  it.each(["zh","en","th"] as const)("distinguishes payment, effect discard and hand limit in %s", locale=>{
    const cardIds = ["id"];
    const rows = formatBattleLog([
      {type:"CARDS_RETREATED",reason:"summon_payment",cardIds},
      {type:"CARDS_DISCARDED",cardIds},
      {type:"CARDS_DISCARDED_TO_LIMIT",actor:0,cardIds},
    ],effectView(),[],new Map(),vi.fn(),{locale,t:translator(locale)});
    expect(rows).toHaveLength(3);
    expect(new Set(rows).size).toBe(3);
    if (locale==="zh") {
      expect(rows[0]).toContain("上限");
      expect(rows[1]).toContain("因效果舍弃");
      expect(rows[2]).toContain("因号召撤退");
    }
  });

  it("pairs log labels by source and effect without exposing internal identifiers", () => {
    const source = { actor: 0, sourceCardId: "private-instance", effectId: "private-effect" };
    const events = [
      { type: "EFFECT_PRESENTED", ...source, effectLabel: "战场支援" },
      { type: "EFFECT_PRESENTED", ...source, sourceCardId: "other", effectLabel: "同效果其他卡" },
      { type: "EFFECT_PRESENTED", ...source, effectId: "other", effectLabel: "同卡其他效果" },
      { type: "EFFECT_TARGETS_REQUESTED", ...source },
    ];
    const lines = formatBattleLog(events, effectView(), [], new Map(), vi.fn(), { locale: "zh", t: translator("zh") });
    expect(lines[0]).toContain("正在为「战场支援」选择目标");
    expect(lines.join(" ")).not.toContain("private-");
  });

  it("keeps the step rail, counters and cards separate from internal match metadata", () => {
    const view = effectView();
    view.players[1].name = "LogWinner";
    view.stateHash = "private-state";
    const db: CardDatabase = { cards: [], attributes: {}, rarities: {}, total_cards: 0, total_variants: 0, packages: [], card_groups: {} };
    const html = renderToStaticMarkup(<MemoryRouter><LocaleProvider>
      <BattleScreen db={db} view={view} events={[{ type: "GAME_WON", winner: 1 }]} onSubmitMulligan={vi.fn()} onSubmitGameCommand={vi.fn()} />
    </LocaleProvider></MemoryRouter>);
    expect(html.split('hero-rush-v2-match-controls')[1].split("</aside>")[0]).toContain("LogWinner");
    expect(html.split('hero-rush-v2-card-detail-reserved-column')[1].split("</aside>")[0]).not.toContain("LogWinner");
    expect(html).not.toContain("private-state");
    expect(html).not.toContain(">" + view.rulesetVersion + "<");
    expect(html.match(/aria-current="step"/g)).toHaveLength(1);
    expect(html.match(/data-phase-role="phase"/g)).toHaveLength(6);
    expect(html.match(/data-phase-role="reminder"/g)).toHaveLength(1);
    expect(html.match(/data-counter=/g)).toHaveLength(2);
    const pitch = html.split("<main ")[1].split("</main>")[0];
    expect(pitch).toContain("hero-rush-v2-phase-strip");
    expect(pitch.match(/data-perspective=/g)).toHaveLength(2);
    expect(pitch).not.toContain("data-counter=");
    for (const zone of ["vanguard", "rear", "flankLeft", "flankRight"]) {
      expect(pitch.match(new RegExp('data-zone="' + zone + '"', "g"))).toHaveLength(2);
    }
  });

  it("only offers passing to the current response seat", () => {
    const view = effectView();
    view.availableActions = ["PASS_PRIORITY"];
    view.flow = { kind: "TURN_RESPONSE", priority: 1, actor: 0 };
    const render = () => renderToStaticMarkup(<LocaleProvider>
      <ActionPanel view={view} cardByDefinitionId={new Map()} selectedCardIds={new Set()}
        onToggleCard={vi.fn()} onClear={vi.fn()} onSubmit={vi.fn()} />
    </LocaleProvider>);
    expect(render()).toBe("");
    view.viewer = 1;
    expect(render()).toMatch(/Pass|跳过应对|ผ่าน/);
    expect(render()).toContain('aria-keyshortcuts="Space"');
    view.availableActions = [];
    expect(render()).toBe("");
  });
});
