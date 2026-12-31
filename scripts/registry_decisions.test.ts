import { expect, it } from "vitest";
import { fixture, triggerSamples } from "../packages/game-core/src/v2/__tests__/registryFixture";
import { fixture as board, accept, answer } from "../packages/game-core/src/v2/__tests__/expansionFixture";
import {
  applyAtomicOperationsV2,
  collectTriggeredEffectsV2, executeAuthoritativeCommandV2, implementedEffectDefinitionsV2, prepareTriggerResolutionV2,
  projectBattleViewV2, validateStateInvariantsV2, type GameStateV2, type GameCommandV2, type PlayerIndex,
} from "../packages/game-core/src/v2";
import { choosePracticeCommand } from "../server/src/game/practiceOpponentV2";
import { effectSelectionReady, toggleEffectSelection } from "../src/features/battle/presentation/decisionPresentationV2";

function execute(state: GameStateV2, actor: PlayerIndex, command: GameCommandV2) {
  return executeAuthoritativeCommandV2(state, {actor, commandId: "audit-" + state.revision,
    expectedRevision: state.revision, command});
}

it("SP01-070 two Silks can exchange more than once; every practice level can leave the loop", () => {
  const {state,actor,own,putPrinted}=board();
  const a=putPrinted(own.field.vanguard,"SP01-070");
  const b=putPrinted(own.hand,"SP01-070");
  const moved=applyAtomicOperationsV2(state,[{kind:"BANISH",cardIds:[b]}]);
  let s=prepareTriggerResolutionV2(moved.state,collectTriggeredEffectsV2(moved.state,moved.events)).state;
  for (const id of [b,a,b,a]) {
    expect(s.players[actor].void).toEqual([id]);
    const view=projectBattleViewV2(s,actor,"probe");
    expect(view.players[actor].void[0].instanceId).toBe(id);
    for (const level of ["easy","standard","advanced"] as const) {
      const command=choosePracticeCommand(view,level);
      expect(command).toMatchObject({type:"ANSWER_DECISION",cardIds:["skip"]});
      const leave=execute(s,actor,command!);
      if (!leave.ok) throw Error(leave.message);
      expect(leave.state.decision).toBeNull();
      expect(validateStateInvariantsV2(leave.state)).toEqual([]);
    }
    s=answer(accept(s),id,"zone:vanguard");
    expect(s.players[actor].field.vanguard).toEqual([id]);
  }
});

// A base host and its attachment occupy one slot but provide two payment cards.
it.each(["widows-bite","shadowing-panther"])("%s counts attachments as base cards but not roles", effectId => {
  const def = implementedEffectDefinitionsV2().find(d => d.effectId === effectId)!;
  const {game,actor,source}=fixture(def,def.sourceZones![0],2);
  const own=game.players[actor];
  const host=own.baseCards[0];
  const part=own.deck.pop()!;
  game.attachments[host]=[part];
  own.deck.push(...own.baseCovered.splice(0),...own.baseCards.splice(1));
  const activated=execute(game,actor,{type:"ACTIVATE_EFFECT",sourceCardId:source,effectId});
  if (!activated.ok) throw Error(activated.message);
  const view=projectBattleViewV2(activated.state,actor,"probe");
  const group=(id:string)=>view.decisionCards.find(card=>card.instanceId===id)?.selectionGroup;
  expect(group(part)).toBeDefined();
  expect(group(part)).toEqual(group(host));
  for (const level of ["easy","standard","advanced"] as const) {
    const answer=choosePracticeCommand(view,level);
    if(answer?.type!=="ANSWER_DECISION") throw Error("missing answer");
    if(effectId==="shadowing-panther") expect(answer.cardIds).toContain(part);
    const ids=effectId==="widows-bite" ? answer.cardIds.map(id=>id===host ? part : id) : answer.cardIds;
    expect(ids).toContain(part);
    expect(effectSelectionReady(view,new Set(ids))).toBe(true);
    const result=execute(activated.state,actor,{...answer,cardIds:ids});
    if(!result.ok) throw Error(result.message);
    expect(validateStateInvariantsV2(result.state)).toEqual([]);
  }
});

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
