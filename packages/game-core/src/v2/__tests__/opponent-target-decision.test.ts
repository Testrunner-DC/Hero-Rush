import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { CardDatabase } from "../../types/card";
import {
  createGameV2, executeAuthoritativeCommandV2, hashStateV2, otherPlayerV2,
  projectBattleViewV2, projectObserverBattleViewV2, rebuildGameV2, validateStateInvariantsV2,
  type AcceptedJournalEntryV2, type CreateGameInputV2, type GameCommandV2, type PlayerIndex,
} from "../index";

const catalog = JSON.parse(readFileSync(new URL("../../../../../public/cards.json", import.meta.url), "utf8")) as CardDatabase;
const starter = JSON.parse(readFileSync(new URL("../../../../../public/precon_sd04.json", import.meta.url), "utf8")) as { cards: string[] };
const mainDeck = [...Array<string>(3).fill("BP01-109-R"), ...starter.cards.slice(3)];
const player = (name: string) => ({ name, mainDeck, rushDeck: Array<string>(9).fill("SD04-019-U") });

function summon(seed: string) {
  const input: CreateGameInputV2 = {
    matchId: "opponent-decision", seed, cardDefinitions: catalog.cards, players: [player("A"), player("B")],
  };
  const journal: AcceptedJournalEntryV2[] = [];
  let state = createGameV2(input);
  const controller = state.firstPlayer;
  const chooser = otherPlayerV2(controller);
  function submit(actor: PlayerIndex, command: GameCommandV2) {
    const envelope = { actor, command, expectedRevision: state.revision, commandId: `step-${state.revision}` };
    const result = executeAuthoritativeCommandV2(state, envelope);
    if (!result.ok) throw new Error(result.message);
    journal.push({ ...envelope, stateHash: result.stateHash });
    state = result.state;
  }
  submit(controller, { type: "SUBMIT_MULLIGAN", cardIds: [] });
  submit(chooser, { type: "SUBMIT_MULLIGAN", cardIds: [] });
  const source = state.players[controller].hand.find(id => state.cards[id].cardNo === "BP01-109");
  if (!source) throw new Error("起手缺少 BP01-109");
  submit(controller, { type: "SUMMON_CHARACTER", cardId: source, destination: "base" });
  return { state, input, journal, controller, chooser, source };
}

describe.each([[0, "target1"], [1, "target10"]] as const)("玩家 %i 号召 BP01-109 到基地", (seat, seed) => {
  it("只有对手能查看并选择自己的手牌，恢复前后权限与结算一致", () => {
    const { state, input, journal, controller, chooser, source } = summon(seed);
    expect(controller).toBe(seat);
    expect(state.players[controller].baseCards).toContain(source);
    const hand = state.players[chooser].hand;
    expect(state.decision).toMatchObject({
      kind: "EFFECT_TARGETS", actor: chooser, choices: hand, min: 1, max: 1,
      continuation: { kind: "RESUME_TRIGGER_EFFECT_TARGETS", effect: { controller, targetingActor: chooser, sourceCardId: source } },
    });
    const recovered = rebuildGameV2(input, journal);
    expect(recovered).toEqual(state);
    const hash = hashStateV2(state);
    const view = projectBattleViewV2(recovered, chooser, hash);
    expect(view.availableActions).toEqual(["ANSWER_DECISION"]);
    expect(executeAuthoritativeCommandV2(recovered, {
      actor: chooser, commandId: "skip", expectedRevision: recovered.revision,
      command: { type: "CANCEL_EFFECT_TARGETS", decisionId: view.pendingDecision!.id },
    })).toMatchObject({ ok: false, code: "INVALID_FLOW" });
    expect(view.pendingDecision?.choices).toEqual(hand);
    expect(view.decisionCards.map(card => card.instanceId)).toEqual(hand);
    for (const projection of [projectBattleViewV2(recovered, controller, hash), projectObserverBattleViewV2(recovered, "public", hash)]) {
      expect(projection.pendingDecision).toBeNull();
      expect(projection.decisionCards).toEqual([]);
      const serialized = JSON.stringify(projection);
      for (const id of hand) expect(serialized).not.toContain(id);
    }

    const answer = (actor: PlayerIndex, id: string): AcceptedJournalEntryV2 => ({
      actor, commandId: "answer", expectedRevision: recovered.revision,
      command: { type: "ANSWER_DECISION", decisionId: view.pendingDecision!.id, cardIds: [id] },
    });
    expect(executeAuthoritativeCommandV2(recovered, answer(controller, hand[0]))).toMatchObject({ ok: false, code: "NOT_DECISION_ACTOR" });
    expect(executeAuthoritativeCommandV2(recovered, answer(chooser, source))).toMatchObject({ ok: false, code: "CHOICE_NOT_AVAILABLE" });
    expect(hashStateV2(recovered)).toBe(hash);

    const entry = answer(chooser, hand[0]);
    const result = executeAuthoritativeCommandV2(recovered, entry);
    if (!result.ok) throw new Error(result.message);
    expect(result.state.decision).toBeNull();
    expect(result.state.players[chooser].hand).toEqual(hand.slice(1));
    expect(result.state.players[chooser].baseCovered).toEqual([...state.players[chooser].baseCovered, hand[0]]);
    expect(JSON.stringify(projectBattleViewV2(result.state, controller, result.stateHash))).not.toContain(hand[0]);
    expect(rebuildGameV2(input, [...journal, { ...entry, stateHash: result.stateHash }])).toEqual(result.state);
  });

  it("分别校验来源控制者和触发效果指定的决策者", () => {
    const { state, controller, chooser } = summon(seed);
    const decision = state.decision;
    if (decision?.kind !== "EFFECT_TARGETS" || decision.continuation.kind !== "RESUME_TRIGGER_EFFECT_TARGETS") throw new Error("缺少触发效果选择");
    const effect = decision.continuation.effect;
    expect(validateStateInvariantsV2(state)).toEqual([]);
    decision.actor = controller;
    expect(validateStateInvariantsV2(state)).toContain("触发效果目标决策者与指定玩家不一致");
    decision.actor = chooser;
    delete effect.targetingActor;
    expect(validateStateInvariantsV2(state)).toContain("触发效果目标决策者与指定玩家不一致");
    effect.targetingActor = chooser;
    effect.controller = chooser;
    expect(validateStateInvariantsV2(state)).toContain("触发效果来源必须由效果控制者控制");
  });
});
