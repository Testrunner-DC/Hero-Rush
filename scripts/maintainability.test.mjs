import contract from "../contracts/maintainability.json";
import { expect, it } from "vitest";
import { checkModules, historySample, inspectModule } from "./maintainability.mjs";

const owner = "src/features/binding.ts";
const test = "src/__tests__/panel.test.ts";
const answer = 'const command = { type: "ANSWER_DECISION" as const };';
function check(extra, testReads = {}, featureDependencies = {}) {
  const files = new Map(Object.entries({ [owner]: answer, ...extra }).map(([p,s]) => [p, inspectModule(p,s)]));
  return checkModules(files, { featureDependencies, answerOwner: owner, boundaries: { "src/features/": ["src/pages/"] }, testReads });
}

it("rejects static and lazy back edges, ignoring named type imports, type re-exports and comments", () => {
  const types = 'import { type A } from "../pages/A"; export { type B } from "../pages/B"; // import("../pages/C")';
  expect(check({ "src/features/x.ts": types })).toEqual([]);
  for (const src of ['import "../pages/X"', 'export { X } from "../pages/X"', 'import("../pages/X")', 'require("../pages/X")']) {
    expect(check({ "src/features/x.ts": src })).toEqual([expect.stringContaining("src/features/x.ts → src/pages/X")]);
  }
});

it("isolates new features unless their direction is declared", () => {
  const modules = { "src/features/decks/ui.tsx": 'import "./layout"; import "../cards/provider"' };
  expect(check(modules)).toEqual([expect.stringContaining("Undeclared feature dependency")]);
  expect(check(modules, {}, { decks: ["cards"] })).toEqual([]);
  expect(check(modules, {}, { cards: ["decks"] })).toHaveLength(1);
});

it("keeps runtime SDK access inside the adapter and handles Vite root paths", () => {
  const sdk = 'import { createClient } from "@supabase/supabase-js"';
  expect(check({ "src/transport/supabase/client.ts": sdk })).toEqual([]);
  expect(check({ "src/pages/Deck.tsx": sdk })).toEqual([expect.stringContaining("platform adapter")]);
  expect(check({ "src/features/a.ts": 'import "/src/pages/App"' })).toEqual([expect.stringContaining("src/pages/App")]);
});

it("reports a cycle through a directory barrel and a JS specifier for TypeScript", () => {
  const modules = { "server/src/a.ts": 'import "./b"', "server/src/b/index.ts": 'export * from "../a.js"' };
  expect(check(modules)).toEqual([expect.stringContaining("server/src/a.ts → server/src/b/index.ts → server/src/a.ts")]);
  expect(check({ ...modules, "server/src/a.ts": 'import type { B } from "./b"' })).toEqual([]);
});

it("requires exactly one UI answer builder, ignoring fixtures and comparisons", () => {
  expect(check({ [test]: answer, "src/a.ts": 'if (c.type === "ANSWER_DECISION") log(c)' })).toEqual([]);
  expect(check({ [owner]: "" })).toEqual([expect.stringContaining("got 0")]);
  expect(check({ "src/a.ts": answer })).toContainEqual(expect.stringContaining("Duplicate decision command owner"));
  expect(check({ [owner]: answer + answer })).toEqual([expect.stringContaining("got 2")]);
});

it("applies the source read limit per test and target", () => {
  const read = 'readFileSync(new URL("Panel.tsx", import.meta.url));';
  const budget = { [test]: { "Panel.tsx": 1 } };
  expect(check({ [test]: read + 'readFile("data.json");' }, budget)).toEqual([]);
  for (const more of [read, 'readSource("Other.ts");', 'readFileSync(resolve(root,"Other.tsx"));']) {
    expect(check({ [test]: read + more }, budget)).toEqual([expect.stringContaining("test behavior")]);
  }
  expect(check({ "src/__tests__/new.test.ts": read }, budget)).toHaveLength(1);
});

it("allows Vite fixture imports and rejects parsing the app entry to pull imports", () => {
  const path = "scripts/smoke_example.mjs";
  expect(check({ [path]: 'import Board from "../src/Board";' })).toEqual([]);
  expect(check({ [path]: 'context.route(url => url.pathname === "/src/main.tsx", route => route.fetch());' })).toHaveLength(1);
  expect(check({ [path]: 'context.route("/src/main.tsx", route => route.fulfill({ body }));' })).toEqual([]);
  expect(check({ [path]: 'context.route("/manifest.json", route => route.fetch());' })).toEqual([]);
  expect(check({ [path]: 'readFileSync("src/Board.tsx")' })).toHaveLength(1);
});

it("excludes the shallow boundary, tests and generated files from history", () => {
  const log = "@abc def\nsrc/a.ts\nsrc/a.ts\nsrc/a.test.ts\n@def efg\nsrc/data.generated.ts\n@efg \nsrc/b.ts\n";
  expect(historySample(log)).toEqual([new Set(["src/a.ts"])]);
  expect(historySample(log.repeat(160))).toHaveLength(150);
});


it("keeps rule queries, zone renderers and delivery independent of their callers", () => {
  for (const [path, allowed, forbidden] of [
    ["packages/game-core/src/v2/commands/summon.ts", "../summonRules", "../kernel"],
    ["packages/game-core/src/v2/legalActions.ts", "./battleBaseRules", "./commands/actions"],
    ["packages/game-core/src/v2/projection.ts", "./legalActions", "./effects/atomicOps"],
    ["packages/game-core/src/v2/cards/sp01/red.ts", "../../effects/selectors", "../../effects/operations/dispatch"],
    ["packages/game-core/src/v2/effects/operations/modifiers.ts", "../effectiveValues", "../runtime"],
    ["src/components/battle-v2/BaseZoneV2.tsx", "./BattleCardV2", "./PlayerBoardV2"],
    ["server/src/access/receiverStateV2.ts", "./receiverEventsV2.js", "../game/MatchRoomV2.js"],
    ["server/src/matchmaking/opponentSelectionV2.ts", "../types.js", "./MatchCoordinatorV2.js"],
  ]) {
    const attempt = target => checkModules(new Map([
      [contract.answerOwner, inspectModule(contract.answerOwner, answer)],
      [path, inspectModule(path, 'import "' + target + '"')],
    ]), contract);
    expect(attempt(allowed)).toEqual([]);
    expect(attempt(forbidden)).toEqual([expect.stringContaining("Forbidden runtime dependency: " + path)]);
  }
});
