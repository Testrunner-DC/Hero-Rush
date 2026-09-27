import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Card, CardDatabase } from "../../types/card";
import {
  assertReplayEquivalentV2,
  createGameV2,
  executeAuthoritativeCommandV2,
  getRushCardIds,
  hashStateV2,
  projectBattleViewV2,
  rebuildGameV2,
  STATE_HASH_CONTRACT_V2,
  STATE_SNAPSHOT_CONTRACT_V2,
} from "../index";
import type {
  AcceptedJournalEntryV2,
  CommandEnvelopeV2,
  CreateGameInputV2,
  GameEventV2,
  GameStateV2,
  PlayerIndex,
} from "../index";

interface PreconFixture {
  name: string;
  cards: string[];
}

const repositoryRoot = new URL("../../../../../", import.meta.url);

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(new URL(path, repositoryRoot), "utf8")) as T;
}

function makeGoldenInput(): CreateGameInputV2 {
  const catalog = readJson<CardDatabase>("public/cards.json");
  const first = readJson<PreconFixture>("public/precon_sd01.json");
  const second = readJson<PreconFixture>("public/precon_sd02.json");
  const usedIds = new Set([...first.cards, ...second.cards]);
  const rush0 = getRushCardIds(catalog, "SD01");
  const rush1 = getRushCardIds(catalog, "SD02");
  for (const id of [...rush0, ...rush1]) usedIds.add(id);
  const cardDefinitions = catalog.cards.filter((card: Card) => usedIds.has(card.id));
  return {
    matchId: "golden-sd01-vs-sd02",
    seed: "hero-rush-p1-authority-golden-v1",
    cardDataVersion: "public-catalog-golden-v1",
    engineVersion: "2.0.0-framework-rc1",
    cardDefinitions,
    players: [
      { name: first.name, mainDeck: first.cards, rushDeck: rush0 },
      { name: second.name, mainDeck: second.cards, rushDeck: rush1 },
    ],
  };
}

function envelope(state: GameStateV2, actor: PlayerIndex, index: number, command: CommandEnvelopeV2["command"]): CommandEnvelopeV2 {
  return { actor, commandId: `golden-command-${index}`, expectedRevision: state.revision, command };
}

function runGoldenScenario() {
  const input = makeGoldenInput();
  const initialState = createGameV2(input);
  let state = initialState;
  const journal: AcceptedJournalEntryV2[] = [];
  const events: GameEventV2[] = [];
  const results: Array<{ commandId: string; revision: number; stateHash: string; eventTypes: string[] }> = [];

  const execute = (actor: PlayerIndex, command: CommandEnvelopeV2["command"]) => {
    const current = envelope(state, actor, journal.length + 1, command);
    const result = executeAuthoritativeCommandV2(state, current);
    if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
    journal.push({ ...current, stateHash: result.stateHash });
    events.push(...result.events);
    results.push({
      commandId: current.commandId,
      revision: result.state.revision,
      stateHash: result.stateHash,
      eventTypes: result.events.map((event) => event.type),
    });
    state = result.state;
  };

  const firstActor = state.decision?.actor;
  if (firstActor === undefined) throw new Error("黄金夹具缺少首个调度者");
  execute(firstActor, { type: "SUBMIT_MULLIGAN", cardIds: state.players[firstActor].hand.slice(0, 2) });
  const secondActor = state.decision?.actor;
  if (secondActor === undefined) throw new Error("黄金夹具缺少第二个调度者");
  execute(secondActor, { type: "SUBMIT_MULLIGAN", cardIds: [] });
  const activeActor = state.activePlayer;
  execute(activeActor, { type: "DEPLOY_BASE", cardId: state.players[activeActor].hand[0] });

  const rebuilt = rebuildGameV2(input, journal);
  assertReplayEquivalentV2(state, rebuilt);
  const finalHash = hashStateV2(state);
  return {
    schemaVersion: 1,
    stateHashContract: STATE_HASH_CONTRACT_V2,
    snapshotContract: STATE_SNAPSHOT_CONTRACT_V2,
    fixture: {
      matchId: input.matchId,
      seed: input.seed,
      cardDataVersion: input.cardDataVersion,
      engineVersion: input.engineVersion,
      decks: ["SD01", "SD02"],
    },
    initialHash: hashStateV2(initialState),
    journal,
    results,
    events,
    finalState: state,
    projections: [projectBattleViewV2(state, 0, finalHash), projectBattleViewV2(state, 1, finalHash)],
    finalHash,
    replayHash: hashStateV2(rebuilt),
  };
}

describe("P1 权威内核黄金夹具", () => {
  it("固定种子、固定预组和固定命令序列冻结状态、事件、双方投影与哈希", () => {
    expect(runGoldenScenario()).toMatchSnapshot();
  });

  it("同一输入重复执行并从 Journal 恢复时逐字段一致", () => {
    expect(runGoldenScenario()).toEqual(runGoldenScenario());
  });
});
