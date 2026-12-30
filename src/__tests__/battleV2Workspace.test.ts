import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { CardDatabase, PlayerViewV2, VisibleCardV2 } from "@hero-rush/game-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActionCounter } from "../components/battle-v2/BattleStatusV2";
import PlayerBoardV2 from "../components/battle-v2/PlayerBoardV2";
import SettingsPage from "../pages/SettingsPage";
import { setBattleCompactCards } from "../hooks/useBattleCompactCards";
import { battleLabel } from "../i18n/battle";
import { LocaleProvider } from "../i18n/locale";

describe("remaining action icons", () => {
  it.each([
    ["summon", 1, 0, "1/1"], ["summon", 3, 1, "2/3"],
    ["deploy", 1, 1, "0/1"], ["deploy", 1, 2, "0/1"],
  ] as const)("shows %s limit %s used %s with an accessible remaining count", (kind, limit, used, count) => {
    const html = renderToStaticMarkup(createElement(LocaleProvider, {
      children: createElement(ActionCounter, { kind, limit, used }),
    }));
    expect(html).toContain(`data-counter="${kind}"`);
    expect(html).toContain("<svg");
    expect(html).toMatch(new RegExp(`aria-label="[^"]+ ${count}"`));
    if (used >= limit) expect(html).toContain("text-slate-400");
  });
});

describe("battle-only compact layout", () => {
  const key = "hero-rush:battle-compact-cards";
  const settings = () => renderToStaticMarkup(createElement(LocaleProvider, { children: createElement(SettingsPage) }));
  const switchState = () => settings().match(/aria-checked="(true|false)" aria-label="(?:Compact battle cards|对战短卡|การ์ดแบบย่อในสนามรบ)"/)?.[1];

  afterEach(() => {
    // Clear any session-only override without writing to a real browser store.
    vi.stubGlobal("localStorage", { setItem: vi.fn() });
    setBattleCompactCards(false);
    vi.unstubAllGlobals();
  });

  it("defaults to full cards, ignores the old gallery key and persists explicit choices", () => {
    const storage = new Map([["hero-rush:card-layout", "compact"]]);
    vi.stubGlobal("localStorage", {
      getItem: (name: string) => storage.get(name) ?? null,
      setItem: (name: string, value: string) => storage.set(name, value),
    });
    expect(switchState()).toBe("false");
    storage.set(key, "corrupt");
    expect(switchState()).toBe("false");
    setBattleCompactCards(true);
    expect(storage.get(key)).toBe("true");
    expect(switchState()).toBe("true");
    setBattleCompactCards(false);
    expect(storage.get(key)).toBe("false");
    expect(switchState()).toBe("false");
    expect(storage.get("hero-rush:card-layout")).toBe("compact");
  });

  it("remembers a session choice when storage is unavailable", () => {
    const denied = () => { throw new Error("Storage denied"); };
    vi.stubGlobal("localStorage", { getItem: denied, setItem: denied });
    expect(switchState()).toBe("false");
    setBattleCompactCards(true);
    expect(switchState()).toBe("true");
    setBattleCompactCards(false);
    expect(switchState()).toBe("false");
  });

  it.each([false, true])("shows each stat once and respects hidden cards with compact=%s", (compact) => {
    vi.stubGlobal("localStorage", { getItem: (name: string) => name === key && compact ? "true" : null });
    const db = JSON.parse(readFileSync(new URL("../../public/cards.json", import.meta.url), "utf8")) as CardDatabase;
    const unit = db.cards.find((card) => card.card_type === 1)!;
    const secret = db.cards.find((card) => card.card_type === 1 && card.card_no !== unit.card_no)!;
    const visible: VisibleCardV2 = {
      instanceId: "unit", definitionId: unit.id, level: unit.cost, range: unit.r ?? 1, power: Number(unit.power),
      effectiveLevel: 5, effectiveRange: 0, effectivePower: 4321, keywords: [], gainedKeywords: ["intercept"], effectIds: [],
    };
    const hidden = { ...visible, instanceId: "private-card", definitionId: secret.id };
    const player: PlayerViewV2 = {
      name: "Opponent", deckCount: 1, rushDeckCount: 1, handCount: 1, hand: [hidden],
      field: { vanguard: [visible], flankLeft: [], flankRight: [], rear: [] },
      baseCards: [{ ...visible, instanceId: "base", effectivePower: 2500 }], baseCoveredCount: 1, baseCovered: [hidden],
      timeline: [{ ...visible, instanceId: "timeline", effectivePower: 3000 }], retreat: [], void: [],
      attached: [
        { ...visible, instanceId: "field-attachment", effectivePower: 2000 },
        { ...visible, instanceId: "base-attachment", effectivePower: 1500 },
      ],
      attackedCardIds: [], exhaustedCardIds: [],
    };
    const board = createElement(PlayerBoardV2, {
      db, player, playerSeat: 1, perspective: "opponent", activeTurn: true, viewerOwnsBoard: false,
      attachments: { unit: ["field-attachment"], base: ["base-attachment"] },
      cardByDefinitionId: new Map(db.cards.map((card) => [card.id, card])),
    });
    const html = renderToStaticMarkup(createElement(LocaleProvider, { children: board }));
    if (compact) {
      expect(html.match(/class="hr-compact-card__battle"/g)).toHaveLength(4);
      expect(html).toContain("Lv5 · R-0 / 4321");
      expect(html).toContain("Lv5 · R-0 / 2000");
    } else {
      expect(html).not.toContain("hr-compact-card");
      expect(html).not.toContain("aspect-[746/759]");
      expect(html).toContain(">4321</span>");
      expect(html).toContain(">R0</span>");
      expect(html).toContain(">5</span>");
    }
    expect(html.match(/>4321<\//g)).toHaveLength(1);
    expect(html.match(/>2000<\//g)).toHaveLength(1);
    expect(html).toContain(compact ? "Lv5 · R-0 / 2500" : ">2500</span>");
    expect(html).toContain(compact ? "Lv5 · R-0 / 1500" : ">1500</span>");
    expect(html).toContain('data-timeline-count="1"');
    expect(html).toContain('data-timeline-index="0"');
    expect(html).not.toContain('data-card-instance="timeline"');
    expect(html).toContain('class="hra-formation"');
    expect(html).not.toContain('data-linked="true"');
    const mobile = renderToStaticMarkup(createElement(LocaleProvider, {
      children: createElement(PlayerBoardV2, { ...board.props, narrow: true }),
    }));
    expect(mobile).toContain(">3000</span>");
    expect(mobile).not.toContain('class="hra-formation"');
    for (const narrow of [true, false]) {
      const own = renderToStaticMarkup(createElement(LocaleProvider, {
        children: createElement(PlayerBoardV2, { ...board.props, narrow, viewerOwnsBoard: true }),
      }));
      expect(own.match(/class="hr-compact-card__battle"/g) ?? []).toHaveLength(narrow || compact ? 6 : 0);
      expect(own.match(/class="hr-compact-card__name"/g) ?? []).toHaveLength(narrow || compact ? 6 : 0);
      expect(own).toContain("hero-rush-v2-known-base-resource");
    }
    expect(html).toContain("hero-rush-v2-hidden-base-resource");
    expect(html).not.toContain("private-card");
    expect(html).not.toContain(`data-card-no="${secret.card_no}"`);
    expect(html).not.toContain(secret.image_url);
  });
});

describe("V2 battle workspace contracts", () => {
  it("translates the same battle event without changing its identity or player data", () => {
    const event = Object.freeze({ type: "GAME_WON", winner: 1 });
    expect(battleLabel(event.type, en => en)).toBe("Winner");
    expect(battleLabel(event.type, (_, zh) => zh)).toBe("获胜");
    expect(battleLabel(event.type, (_, __, th) => th)).toBe("ผู้ชนะ");
    expect(event).toEqual({ type: "GAME_WON", winner: 1 });
    expect(battleLabel("UNKNOWN_EVENT", en => en)).toBe("UNKNOWN_EVENT");
    expect(battleLabel("constructor", en => en)).toBe("constructor");
  });
});
