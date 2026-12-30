import { expect, it } from "vitest";
import { fixture, triggerSamples } from "../packages/game-core/src/v2/__tests__/registryFixture";
import {
  collectTriggeredEffectsV2, executeAuthoritativeCommandV2, implementedEffectDefinitionsV2, prepareTriggerResolutionV2,
  projectBattleViewV2, validateStateInvariantsV2, type GameStateV2, type GameCommandV2, type PlayerIndex,
} from "../packages/game-core/src/v2";
import { choosePracticeCommand } from "../server/src/game/practiceOpponentV2";
import { effectSelectionReady, toggleEffectSelection } from "../src/features/battle/presentation/decisionPresentationV2";

function execute(state: GameStateV2, actor: PlayerIndex, command: GameCommandV2) {
  return executeAuthoritativeCommandV2(state, {actor, commandId: "audit-" + state.revision,
    expectedRevision: state.revision, command});
}

// Feed the real chooser projection to all three policies. The original
// fixture intentionally uses neutral supporting roles, never hidden cards.
it.each(implementedEffectDefinitionsV2().filter(def => def.targeting))("$cardNo $effectId accepts projected answers", def => {
  let checked = 0;
  for (const zone of def.sourceZones!) for (const variant of [0,1,2]) {
    const ctx = fixture(def, zone, variant);
    const { game, actor, source } = ctx;
    let state;
    if (def.trigger) {
      const queued = collectTriggeredEffectsV2(game, triggerSamples(def, ctx))
        .find(t => t.sourceCardId === source && t.effectId === def.effectId);
      if (!queued) continue;
      state = prepareTriggerResolutionV2(game, [queued]).state;
      if (state.decision?.kind === "OPTIONAL_EFFECT") {
        const resolved = execute(state, actor, {type:"ANSWER_DECISION",decisionId:state.decision.id,cardIds:["resolve"]});
        if (!resolved.ok) throw Error(resolved.message);
        state = resolved.state;
      }
    } else {
      const result = execute(game, actor, {type:"ACTIVATE_EFFECT",sourceCardId:source,effectId:def.effectId});
      if (!result.ok) continue;
      state = result.state;
    }
    if (state.decision?.kind !== "EFFECT_TARGETS") continue;
    const seat = state.decision.actor;
    const view = projectBattleViewV2(state, seat, "probe");
    for (const level of ["easy","standard","advanced"] as const) {
      const answer = choosePracticeCommand(view,level);
      if (answer?.type !== "ANSWER_DECISION") throw Error("No decision at " + level);
      const result = execute(state,seat,answer);
      if (!result.ok) throw Error([zone,variant,level,result.message,JSON.stringify(answer.cardIds)].join(" "));
      expect(validateStateInvariantsV2(result.state)).toEqual([]);
      // Exercise player input too. A valid bot answer can still be unreachable
      // if the UI drops a payment or clears an earlier card on the next tap.
      let selected = new Set<string>();
      for (const id of answer.cardIds) {
        if (!selected.has(id)) selected = toggleEffectSelection(view,selected,id);
      }
      expect([...selected],level).toEqual(answer.cardIds);
      expect(effectSelectionReady(view,selected), level).toBe(true);
    }
    checked++;
  }
  expect(checked).toBeGreaterThan(0);
});
