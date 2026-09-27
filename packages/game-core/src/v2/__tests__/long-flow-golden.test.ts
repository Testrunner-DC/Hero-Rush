import { describe, expect, it } from "vitest";
import type { Card } from "../../types/card";
import {
  assertReplayEquivalentV2,
  createGameV2,
  executeAuthoritativeCommandV2,
  hashStateV2,
  projectBattleViewV2,
  rebuildGameV2,
  STATE_HASH_CONTRACT_V2,
  STATE_SNAPSHOT_CONTRACT_V2,
  validateStateInvariantsV2,
} from "../index";
import type {
  AcceptedJournalEntryV2,
  CreateGameInputV2,
  FieldZoneV2,
  GameCommandV2,
  GameEventV2,
  GameStateV2,
  PlayerIndex,
} from "../index";

function definition(id: string, type: 1 | 2): Card {
  return {
    id,
    card_no: id,
    name: id,
    card_type: type,
    card_type_name: type === 1 ? "角色卡" : "冲击卡",
    cost: 1,
    cost_name: "1",
    attribute: 1,
    attribute_name: "测试",
    attribute_color: "#000",
    pp_value: type === 1 ? 1000 : null,
    dp_value: type === 1 ? 1000 : null,
    power: type === 1 ? "1000" : null,
    signal_color: null,
    signal_color_text: null,
    feature: null,
    feature_text: null,
    effect: "",
    package: "GOLDEN",
    package_short: "G",
    rarity: 1,
    rarity_code: "C",
    rarity_cn: "普通",
    rarity_color: "#000",
    image_url: `/cards/${id}.png`,
    r: 1,
  };
}

function fixtureInput(): CreateGameInputV2 {
  const main0 = Array.from({ length: 50 }, (_, index) => `FLOW-P0-M-${index}`);
  const rush0 = Array.from({ length: 9 }, (_, index) => `FLOW-P0-R-${index}`);
  const main1 = Array.from({ length: 50 }, (_, index) => `FLOW-P1-M-${index}`);
  const rush1 = Array.from({ length: 9 }, (_, index) => `FLOW-P1-R-${index}`);
  return {
    matchId: "long-flow-golden",
    seed: "long-flow-golden-v1",
    cardDataVersion: "long-flow-fixture-v1",
    engineVersion: "2.0.0-framework-rc1",
    cardDefinitions: [
      ...main0.map((id) => definition(id, 1)),
      ...rush0.map((id) => definition(id, 2)),
      ...main1.map((id) => definition(id, 1)),
      ...rush1.map((id) => definition(id, 2)),
    ],
    players: [
      { name: "长流程 A", mainDeck: main0, rushDeck: rush0 },
      { name: "长流程 B", mainDeck: main1, rushDeck: rush1 },
    ],
  };
}

function currentLayout(state: GameStateV2, actor: PlayerIndex) {
  return Object.fromEntries(
    (["vanguard", "flankLeft", "flankRight", "rear"] as const)
      .map((zone) => [zone, state.players[actor].field[zone][0] ?? null]),
  ) as Record<FieldZoneV2, string | null>;
}

describe("P1 完整对局长流程黄金夹具", () => {
  it("从创建、调度推进到九次破绽胜利并可由完整 Journal 重放", () => {
    const input = fixtureInput();
    let state = createGameV2(input);
    const journal: AcceptedJournalEntryV2[] = [];
    const events: GameEventV2[] = [];
    const seenFlows = new Set<string>();

    const execute = (actor: PlayerIndex, command: GameCommandV2) => {
      const entry = {
        actor,
        commandId: `long-flow-${journal.length + 1}`,
        expectedRevision: state.revision,
        command,
      };
      const result = executeAuthoritativeCommandV2(state, entry);
      if (!result.ok) throw new Error(`${state.flow.kind}: ${result.code} ${result.message}`);
      journal.push({ ...entry, stateHash: result.stateHash });
      events.push(...result.events);
      state = result.state;
    };

    for (let index = 0; index < 2; index += 1) {
      const actor = state.decision?.actor;
      if (actor === undefined) throw new Error("长流程夹具缺少调度者");
      execute(actor, { type: "SUBMIT_MULLIGAN", cardIds: [] });
    }

    const scorer = state.firstPlayer;
    const defender: PlayerIndex = scorer === 0 ? 1 : 0;
    for (let step = 0; step < 500 && state.status !== "finished"; step += 1) {
      seenFlows.add(state.flow.kind);
      if (state.decision) {
        const decision = state.decision;
        execute(decision.actor, {
          type: "ANSWER_DECISION",
          decisionId: decision.id,
          cardIds: decision.choices.slice(0, decision.min),
        });
      } else if (state.flow.kind === "ACTION") {
        const actor = state.activePlayer;
        const hasFieldCard = Object.values(state.players[actor].field).some((cards) => cards.length > 0);
        if (actor === scorer && !hasFieldCard) {
          execute(actor, { type: "SUMMON_CHARACTER", cardId: state.players[actor].hand[0], destination: "vanguard" });
        } else {
          execute(actor, { type: "END_ACTION_PHASE" });
        }
      } else if (state.flow.kind === "BATTLE_ADJUST") {
        const actor = state.activePlayer;
        execute(actor, {
          type: "SUBMIT_BATTLE_LAYOUT",
          layout: currentLayout(state, actor),
          flankOrder: ["flankLeft", "flankRight"],
        });
      } else if (state.flow.kind === "BATTLE_ATTACK") {
        const actor = state.activePlayer;
        const view = projectBattleViewV2(state, actor, hashStateV2(state));
        const attack = view.legalActions.find((action) => action.type === "DECLARE_ATTACK" && action.attackerId === state.flow.attackerId);
        const breach = attack?.type === "DECLARE_ATTACK" ? attack.targets.find((target) => target.kind === "breach") : undefined;
        execute(actor, breach
          ? { type: "DECLARE_ATTACK", attackerId: state.flow.attackerId, target: breach }
          : { type: "PASS_ATTACK_OPPORTUNITY", attackerId: state.flow.attackerId });
      } else if (state.flow.kind === "BATTLE_RESPONSE" || state.flow.kind === "TURN_RESPONSE") {
        execute(state.flow.priority, { type: "PASS_PRIORITY" });
      } else {
        throw new Error(`长流程夹具停在未支持流程：${state.flow.kind}`);
      }
      expect(validateStateInvariantsV2(state)).toEqual([]);
    }

    const rebuilt = rebuildGameV2(input, journal);
    assertReplayEquivalentV2(state, rebuilt);
    const finalHash = hashStateV2(state);
    const eventCounts = Object.fromEntries([...new Set(events.map((event) => event.type))]
      .sort()
      .map((type) => [type, events.filter((event) => event.type === type).length]));
    expect({
      schemaVersion: 1,
      stateHashContract: STATE_HASH_CONTRACT_V2,
      snapshotContract: STATE_SNAPSHOT_CONTRACT_V2,
      fixture: { matchId: input.matchId, seed: input.seed, scorer, defender },
      commandCount: journal.length,
      journal,
      eventCounts,
      seenFlows: [...seenFlows].sort(),
      finalState: state,
      projections: [projectBattleViewV2(state, 0, finalHash), projectBattleViewV2(state, 1, finalHash)],
      finalHash,
      replayHash: hashStateV2(rebuilt),
    }).toMatchSnapshot();
  });
});
