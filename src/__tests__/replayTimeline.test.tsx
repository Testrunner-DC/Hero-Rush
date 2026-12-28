import { replayReport } from "../features/battle/presentation/replayReport";
import { positionForLocation, replayLocation, replayPath } from "../features/battle/presentation/replayLink";
import { publicBoardV2 } from "@hero-rush/protocol";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { replayTimeline } from "../features/battle/presentation/replayTimeline";
import { formatBattleLog } from "../features/battle/presentation/battleLogV2";
import type { BattleViewV2 } from "@hero-rush/game-core";
import ReplayTimeline from "../components/battle-v2/ReplayTimeline";
import { LocaleProvider, translator } from "../i18n/locale";
import type { ReplayDocumentV2 } from "../transport/http/replayApi";

const replay: ReplayDocumentV2 = {
  replaySchemaVersion: 1, verifiedWithCurrentRuntime: true, viewpoint: "player",
  fact: {
    players: [{ seat: 0, displayName: "A", firstPlayer: true }, { seat: 1, displayName: "B", firstPlayer: false }],
    matchId: "match", rulesetVersion: "old", cardDataVersion: "old", engineVersion: "old", mode: "casual",
    winnerSeat: 1, turnCount: 2, finalRevision: 7, finishReason: "game_rule", finishedAt: "", viewerSeat: 0,
  },
  events: [
    [], [{ type: "MULLIGAN_SUBMITTED", actor: 0, replacedCount: 2 }],
    [{ type: "BASE_DEPLOYED", actor: 1, cardId: "private", drawnCount: 1 }],
    [{ type: "TURN_ENDED", actor: 0, nextActor: 1, turnNumber: 2 },
      { type: "CHARACTER_SUMMONED", actor: 1, destination: "flankRight", cardId: "private" }],
    [{ type: "UNKNOWN_PRIVATE", command: "private" }, { type: "EFFECT_PRESENTED", actor: 1, definitionId: "BP01-020-UR" }],
    [{ type: "GAME_WON", winner: 1 }],
  ],
  finalView: { hand: ["private"] },
};

afterEach(() => vi.unstubAllGlobals());

it.each([["zh", "播放", "基地部署"], ["en", "Play", "Base deployed"], ["th", "เล่น", "วางฐาน"]] as const)(
  "renders only visible actions in %s and jumps past turn boundaries", (locale, play, label) => {
    const { rows, turns } = replayTimeline(replay, translator(locale));
    expect(rows).toHaveLength(6);
    expect(rows[1]).toMatchObject({ label, actor: "B", turn: 1 });
    expect(rows.map(row => row.step)).toEqual([2, 3, 4, 4, 5, 6]);
    expect(rows[4].detail).toBe("BP01-020");
    expect(rows[5]).toMatchObject({ actor: "B", turn: 2 });
    expect(turns).toEqual([{ turn: 1, position: 1 }, { turn: 2, position: 4 }]);
    expect(JSON.stringify(rows)).not.toMatch(/PRIVATE|private|cardId|flankRight/);
    vi.stubGlobal("localStorage", { getItem: () => locale });
    const html = renderToStaticMarkup(<LocaleProvider><ReplayTimeline replay={replay} /></LocaleProvider>);
    expect(html).toContain(">" + play + "<");
    expect(html).toContain('max="6"');
    expect(html).not.toContain("private");
  },
);

it.each(["zh", "en", "th"] as const)("shows a hand effect once and independent reveals in %s", locale => {
  const definitionId = "SD03-010-R";
  const events = [
    { type: "CARDS_REVEALED", presentationOnly: true, cards: [{ definitionId }] },
    { type: "EFFECT_PRESENTED", actor: 1, effectLabel: "天降正义", definitionId },
    { type: "CARDS_REVEALED", cards: [{ definitionId }, { definitionId: "CB01-001-CR-v1" }] },
  ];
  const t = translator(locale);
  const view = { players: [{ name: "A" }, { name: "B" }] } as BattleViewV2;
  const log = formatBattleLog(events, view, [], new Map(), () => { throw new Error("no catalog"); }, { locale, t });
  expect(log).toHaveLength(2);
  const { rows } = replayTimeline({ ...replay, events: [[...events,
    { type: "CARDS_REVEALED", cards: [null, { instanceId: "private" }, { definitionId: "invalid-print" }] },
  ]] }, t);
  expect(rows).toHaveLength(2);
  expect(rows[0]).toMatchObject({ event: 1, detail: "SD03-010", actor: "B" });
  expect(rows[1]).toMatchObject({ event: 2, detail: "SD03-010, CB01-001", label: t("Revealed", "展示卡牌", "เปิดเผยการ์ด") });
});

it("does not offer playback of an empty record", () => {
  const html = renderToStaticMarkup(<LocaleProvider><ReplayTimeline replay={{ ...replay, events: [[]] }} /></LocaleProvider>);
  expect(html).not.toContain('type="range"');
});

it("keeps only face-up prints, power and counts, and never substitutes an archived or incomplete frame", () => {
  const face = { definitionId: "SD01-001-C", effectivePower: 3200, instanceId: "tracking-id" };
  const side = {
    deckCount: 40, handCount: 6, baseCoveredCount: 2, baseCards: [face], timeline: ["hidden-rush"], retreat: [],
    hand: ["hidden-hand"], baseCovered: ["hidden-covered"],
    field: { flankLeft: [], flankRight: [], vanguard: [face], rear: [] },
  };
  const frame = { step: 0, ...publicBoardV2({ activePlayer: 0, turnNumber: 1, players: [side, side] }) };
  expect(JSON.stringify(frame)).not.toMatch(/tracking-id|hidden-|instanceId|decision/);
  const render = (verified: boolean, step: number) => renderToStaticMarkup(
    <LocaleProvider><ReplayTimeline replay={{ ...replay, verifiedWithCurrentRuntime: verified,
      frames: Array.from({ length: replay.events.length + 1 }, (_, index) => ({ ...frame, step: step + index })),
    }} /></LocaleProvider>);
  expect(render(true, 0)).toContain("SD01-001-C");
  expect(render(true, 0)).toContain("3200");
  expect(render(false, 0)).not.toContain("SD01-001-C");
  expect(render(true, 1)).not.toContain("SD01-001-C");
});

it("round trips the same visible action within a multi-event batch in all languages", () => {
  const location = { match: "match", step: 4, event: 2 };
  const path = replayPath(location);
  expect(path).toBe("/replays#match=match&step=4&event=2");
  expect(replayLocation(path.slice(8))).toEqual(location);
  for (const locale of ["zh", "en", "th"] as const) {
    const { rows } = replayTimeline(replay, translator(locale));
    expect(positionForLocation(rows, location)).toBe(4);
    expect(positionForLocation(rows, { ...location, event: 9 })).toBeNull();
  }
  const markup = renderToStaticMarkup(<LocaleProvider><ReplayTimeline replay={replay} target={location} /></LocaleProvider>);
  expect(markup).toContain("4 / 6");
  expect(markup).not.toContain("private");
});

it("does not forward arbitrary destinations, tokens or invalid step values in replay links", () => {
  expect(replayPath({ match: "//example.org", step: 0, event: 0 })).toBe("/replays");
  for (const hash of ["#match=..", "#match=foo%2Fbar", "#match=foo&step=-1", "#match=foo&step=3.2", "#match=foo&step=1&event=0"]) {
    expect(replayLocation(hash)).toBeNull();
  }
  expect(replayPath(replayLocation("#match=m&step=2&event=1&token=secret")!)).toBe("/replays#match=m&step=2&event=1");
});

it("builds a localized report from public coordinates without seat, deck or hidden event data", () => {
  const fact = { ...replay.fact, viewerDeckKey: "secret-deck", engineVersion: "engine\nsecret-value",
    players: [{ displayName: "secret-name" }], raw: "private", cardDataVersion: "catalog-en-r1" };
  const point = { step: 4, event: 2, turn: 7, actor: "secret-actor" };
  for (const lang of ["en", "zh", "th"] as const) {
    const report = replayReport("https://test.invalid/?token=secret", fact, point, translator(lang));
    expect(report).toContain("https://test.invalid/replays#match=match&step=4&event=2");
    expect(report).toContain("catalog-en-r1");
    expect(report).toContain({ en: "Expected", zh: "预期结果", th: "ผลที่คาดไว้" }[lang]);
    expect(report).not.toMatch(/secret|private|viewerSeat|raw/);
  }
});
