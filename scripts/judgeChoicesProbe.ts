import { it, afterAll } from "vitest";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { getEffectForCardInstanceV2 } from "../packages/game-core/src/v2/effects/registry";
import { fixture, triggerSamples } from "../packages/game-core/src/v2/__tests__/registryFixture";
import {
  collectTriggeredEffectsV2, executeAuthoritativeCommandV2, implementedEffectDefinitionsV2, prepareTriggerResolutionV2,
  projectBattleViewV2, validateStateInvariantsV2, type GameStateV2, type GameCommandV2, type PlayerIndex,
} from "../packages/game-core/src/v2";
import { effectSelectionReady, toggleEffectSelection } from "../src/features/battle/presentation/decisionPresentationV2";

function execute(state: GameStateV2, actor: PlayerIndex, command: GameCommandV2) {
  return executeAuthoritativeCommandV2(state, {actor, commandId: "tree-" + state.revision,
    expectedRevision: state.revision, command});
}
const totals = { menus:0, proposals:0, accepted:0, invalid:0, predicateOnly:0, empty:0, followups:0, maxMenu:0, uiMismatch:0 };
const checkedIds:string[]=[];
const shard = Number(process.env.HRA_CHOICE_SHARD ?? -1);
const heavy = ["PB01-009:divine-descent-hulk","EB01-014:web-reinforce","BP02-061:sword-of-bone"];
const examples = new Map<string, string>();
function* ordered(choices:string[], min:number, max:number, prefix:string[]=[]): Generator<string[]> {
  if (prefix.length >= min) yield prefix;
  if (prefix.length >= max) return;
  for (const id of choices) if (!prefix.includes(id)) yield* ordered(choices,min,max,[...prefix,id]);
}

function walk(state: GameStateV2, identity:string, depth=0) {
  const d = state.decision;
  if (!d) return;
  assert.ok(depth < 32, identity);
  const seat = d.actor;
  const view = projectBattleViewV2(state,seat,"probe");
  const p = view.pendingDecision;
  assert.ok(p && p.id === d.id);
  const { choices, min, max } = p;
  assert.ok(Array.isArray(choices));
  assert.equal(new Set(choices).size,choices.length);
  assert.ok(max < 10 || choices.length < 10, "review large ordering");
  const resume = d.continuation;
  const large = depth===0 && (identity==="PB01-009:divine-descent-hulk" || identity==="SP01-047:symbiote-god-knull-arrival");
  const direct = large && resume.kind==="RESUME_EFFECT_TARGETS" ? resume : null;
  const validate = direct && getEffectForCardInstanceV2(state,direct.sourceCardId,direct.effectId)?.validateTargets;
  if (large) { assert.ok(validate); assert.deepEqual(d.choices,choices); }
  const rejected = new Set<string>();
  if (depth) totals.followups++;
  totals.menus++;
  let accepted = 0, attempts = 0, reachable = 0;
  for (const cardIds of ordered(choices,min,max)) {
    attempts++;
    totals.proposals++;
    let offered=false;
    if(p.kind==="EFFECT_TARGETS") {
      if(p.choiceKind==="deck_reorder") {
        offered=cardIds.at(-1)!.startsWith("split:") && cardIds.slice(0,-1).every(id=>!id.startsWith("split:"));
      } else {
        let chosen = new Set<string>();
        for (const id of cardIds) if (!chosen.has(id)) chosen = toggleEffectSelection(view,chosen,id);
        offered=effectSelectionReady(view,chosen) && [...chosen].every((id,i)=>id===cardIds[i]) && chosen.size===cardIds.length;
      }
    }
    // Enumerate the entire invalid tail too. For two very large menus, replay
    // at least one rejection per error and length, plus every UI-confirmable answer.
    if(direct && validate && !offered) {
      const issue=validate(state,seat,direct.sourceCardId,cardIds);
      if(issue) {
        const key=cardIds.length+":"+issue;
        if(rejected.has(key)) { totals.predicateOnly++; continue; }
        rejected.add(key);
      }
    }
    const r = execute(state,seat,{type:"ANSWER_DECISION",decisionId:p.id,cardIds});
    if (offered && !r.ok) {
        totals.uiMismatch++;
        if (!examples.has(identity)) examples.set(identity, JSON.stringify({cardIds, message:r.message}));
    }
    if (!r.ok) {
      assert.equal(r.code,"INVALID_TARGET", identity+" "+r.message);
      totals.invalid++;
      continue;
    }
    assert.ok(r.state.revision > state.revision);
    assert.deepEqual(validateStateInvariantsV2(r.state),[]);
    totals.accepted++;
    if (offered) reachable++;
    accepted++;
    if (!cardIds.length) totals.empty++;
    walk(r.state,identity,depth+1);
  }
  totals.maxMenu = Math.max(totals.maxMenu,attempts);
  assert.ok(accepted>0,identity+" no valid response: "+p.kind);
  if(p.kind==="EFFECT_TARGETS") assert.ok(reachable>0,identity+" no confirmable selection");
}

const definitions = implementedEffectDefinitionsV2().filter(def=>def.targeting);
it.each(definitions.filter((def,i)=>{
  const index=heavy.indexOf(def.cardNo+":"+def.effectId);
  return shard<0 || (index<0 ? shard===9+i%4 : index===Math.floor(shard/3));
}))("$cardNo $effectId ordered public menu", def=>{
  const identity = def.cardNo+":"+def.effectId;
  let checked=0;
  for (const zone of def.sourceZones!) for (const variant of [0,1,2]) {
    if(shard>=0 && shard<9 && variant!==shard%3) continue;
    const ctx=fixture(def,zone,variant);
    const {game,actor,source}=ctx;
    let state;
    if (def.trigger) {
      const queued=collectTriggeredEffectsV2(game,triggerSamples(def,ctx))
        .find(t=>t.sourceCardId===source && t.effectId===def.effectId);
      if (!queued) continue;
      state=prepareTriggerResolutionV2(game,[queued]).state;
      if(state.decision?.kind==="OPTIONAL_EFFECT") {
        for(const action of ["skip","resolve"]) {
          const r=execute(state,actor,{type:"ANSWER_DECISION",decisionId:state.decision!.id,cardIds:[action]});
          if(!r.ok) throw Error(r.message);
          assert.deepEqual(validateStateInvariantsV2(r.state),[]);
          if(action==="resolve") state=r.state;
        }
      }
    } else {
      const r=execute(game,actor,{type:"ACTIVATE_EFFECT",sourceCardId:source,effectId:def.effectId});
      if (!r.ok) continue;
      state=r.state;
    }
    if(state.decision?.kind!=="EFFECT_TARGETS") continue;
    walk(state,identity);
    checked++;
  }
  if(checked) checkedIds.push(identity);
  else {
    // The middle fixture has no cards in base, so the six-card cost
    // must prevent activation before there can be any payment menu.
    assert.ok(shard===1 && identity===heavy[0],identity);
  }
}, 600000);
afterAll(()=>{
  if(process.env.HRA_CHOICE_DIR) writeFileSync(process.env.HRA_CHOICE_DIR+"/"+shard+".json",JSON.stringify({totals,checkedIds,expected:definitions.length}));
  console.log("Choices",JSON.stringify(totals),JSON.stringify(Object.fromEntries(examples)));
  assert.equal(examples.size,0);
});
