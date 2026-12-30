import { describe, expect, it } from "vitest";
import { applyAtomicOperationsV2, collectTriggeredEffectsV2, executeAuthoritativeCommandV2,
  type GameCommandV2, type GameStateV2 } from "../index";
import { fixture } from "./expansionFixture";

const discardOnly = ["BP01-095","BP01-098","BP01-104","BP01-107","BP01-119","SD04-008","SD04-009",
  "SD04-014","LP01-062","LP01-063","LP01-068","BP02-038","SD05-017","SD05-018"];

// Leave a legal target for each discard ability. The negative cases must not
// pass merely because the opponent has no base cards or matching characters.
function board(no: string) {
  const {state,own,foe,put,putPrinted,actor} = fixture();
  state.cards[put(own.field.flankLeft)].level = 3;
  state.cards[put(foe.field.flankLeft,"neutral",foe)].level = 3;
  put(foe.baseCovered,"neutral",foe);
  put(foe.baseCovered,"neutral",foe);
  state.cards[put(own.field.vanguard)].level = 6;
  putPrinted(own.retreat,"BP01-050"); // Asgard target for SD05-018
  const source = putPrinted(own.baseCards, no);
  const summon = putPrinted(own.hand, "SD04-016");
  const cost = [source];
  for (let i=state.cards[source].level; i<6; i++) cost.push(put(own.baseCovered));
  return {state, actor, source, cost, summon};
}

function issue(state: GameStateV2, command: GameCommandV2) {
  const result = executeAuthoritativeCommandV2(state, {
    actor: state.activePlayer, commandId: "test-"+state.revision, expectedRevision: state.revision, command,
  });
  if (!result.ok) throw Error(result.message);
  return result;
}

function summonUsing(no: string) {
  const {state,actor,source,cost,summon} = board(no);
  const call = issue(state,{type:"SUMMON_CHARACTER",cardId:summon});
  expect(call.state.decision?.kind).toBe("SUMMON_PAYMENT");
  const paid = issue(call.state,{type:"ANSWER_DECISION",decisionId:call.state.decision!.id,cardIds:cost});
  expect(paid.state.decision?.kind).toBe("SUMMON_DESTINATION");
  const done = issue(paid.state,{type:"ANSWER_DECISION",decisionId:paid.state.decision!.id,cardIds:["zone:rear"]});
  expect(done.state.players[actor].retreat).toContain(source);
  expect(done.state.players[actor].field.rear).toContain(summon);
  expect([...call.events,...paid.events,...done.events].some(e=>e.type==="CARDS_DISCARDED")).toBe(false);
  expect(done.events).toContainEqual(expect.objectContaining({type:"CARDS_RETREATED",reason:"summon_payment",cardIds:cost}));
  return done;
}

describe("301.15/301.16/301.19 · entering retreat",()=>{
  it.each(discardOnly)("%s requires effect discard, not summon payment or hand limit",no=>{
    const done = summonUsing(no);
    expect(done.state.decision).toBeNull();
    expect(done.events.some(e=>e.type==="EFFECT_PRESENTED")).toBe(false);
    const {state,actor,source}=board(no);
    const own=state.players[actor];
    own.baseCards.splice(own.baseCards.indexOf(source),1);
    own.hand.push(source);
    const result=applyAtomicOperationsV2(state,[{kind:"DISCARD",cardIds:[source]}],own.field.vanguard[0]);
    expect(collectTriggeredEffectsV2(result.state,result.events).map(e=>e.sourceCardId)).toEqual([source]);
    expect(collectTriggeredEffectsV2(result.state,[{type:"CARDS_DISCARDED_TO_LIMIT",actor,cardIds:[source]}])).toEqual([]);
  });
  it("retains explicit summon-payment and any-retreat triggers",()=>{
    expect(summonUsing("SD01-018").state.decision).toMatchObject({kind:"OPTIONAL_EFFECT",continuation:{effect:{effectId:"farewell-gift"}}});
    expect(summonUsing("BP02-062").state.decision).toMatchObject({kind:"EFFECT_TARGETS",continuation:{effect:{effectId:"through-the-storm"}}});
  });
});
