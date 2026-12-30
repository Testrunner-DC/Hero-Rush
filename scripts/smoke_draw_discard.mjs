import assert from "node:assert/strict";
import {battlePage,openBrowser} from "./battle_browser.mjs";
import {playerEventsV2,publicReplayEventsV2} from "../server/dist/access/receiverEventsV2.js";
import {readFileSync} from "node:fs";
import {createGameV2,collectTriggeredEffectsV2,prepareTriggerResolutionV2,projectBattleViewV2,executeAuthoritativeCommandV2,projectObserverBattleViewV2} from "@hero-rush/game-core";
const data=name=>JSON.parse(readFileSync(new URL("../public/"+name+".json",import.meta.url),"utf8"));
const cards=data("cards").cards;
const deck={mainDeck:data("precon_sd04").cards,rushDeck:Array(9).fill("SD03-019-U")};
function setup(no) {
  const game=structuredClone(createGameV2({matchId:"winter",seed:"winter",cardDefinitions:cards,
    players:[{...deck,name:"A"},{...deck,name:"B"}]}));
  Object.assign(game,{status:"playing",activePlayer:0,turnNumber:3,flow:{kind:"ACTION",actor:0},decision:null});
  const p=game.players[0];
  const source=[...p.deck,...p.hand].find(id=>game.cards[id].cardNo==="SD04-018");
  assert.ok(source);
  const print=cards.find(c=>c.card_no===no);
  Object.assign(game.cards[source],{cardNo:no,definitionId:print.id,name:print.name,level:print.cost,power:Number(print.power)});
  const zone=p.hand.includes(source)?p.hand:p.deck;
  p.baseCards.push(...zone.splice(zone.indexOf(source),1));
  let trigger;
  if (no==="BP01-041") {
    p.field.vanguard.push(p.baseCards.pop());
    trigger={type:"BREACH_HIT",attacker:0,attackerCardId:source};
  } else if (no==="SD06-014") {
    p.void.push(p.baseCards.pop());
    trigger={type:"CARDS_BANISHED",cardIds:[source],fromRetreatCardIds:[source],sourceCardId:p.hand[0],effectController:0};
  } else if (no==="BP01-021") {
    game.cards[p.deck[0]].features=["人类"];
    trigger={type:"CHARACTER_SUMMONED",actor:0,cardId:source,destination:"base"};
  } else if (no==="BP01-102") {
    p.retreat.push(p.baseCards.pop());
    const enemy=game.players[1];
    const target=enemy.deck.pop();
    enemy.baseCards.push(target);
    game.cards[target].level=2;
    trigger={type:"CARDS_RETREATED",cardIds:[source],fromFieldCardIds:[source]};
  }
  return {source,game,trigger};
}
const step=(state,command)=>executeAuthoritativeCommandV2(state,{actor:0,commandId:"act"+state.revision,expectedRevision:state.revision,command});

const browser=await openBrowser();
try {
  for (const [reduce,setting,enabled,mobile,no] of [
    [false,null,true,false,"SD04-018"],[true,null,false,false,"BP01-118"],
    [true,true,true,true,"LP01-072"],[false,false,false,true,"SD04-018"],
    [false,null,true,false,"BP01-041"],[true,true,true,true,"SD06-014"],
    [false,null,true,false,"BP01-021"],[true,true,true,true,"BP01-102"],
  ]) {
    const {game,source,trigger}=setup(no);
    const {page,context,errors}=await battlePage(browser,"zh",mobile);
    await page.emulateMedia({reducedMotion:reduce?"reduce":"no-preference"});
    await page.evaluate(setting=>{
      if(setting!==null)localStorage.setItem("hero-rush:battle-feedback",JSON.stringify({motion:setting,motionOverride:true}));
    },setting);
    await page.reload();
    await page.waitForFunction(()=>!!window.show);
    async function show(state,seat,batch=[]){
      const v=seat===2?projectObserverBattleViewV2(state,"public","test"):projectBattleViewV2(state,seat,"test");
      const visible=seat===2?publicReplayEventsV2(batch,state):playerEventsV2(batch,seat,state);
      await page.evaluate(async ([v,seat,batch])=>{
        const view=seat===2?(await import("/src/features/battle/presentation/spectatorBoard.ts")).spectatorBoard(v):v;
        window.historyEvents=batch.length?[...window.historyEvents,...batch]:[];
        window.show(view,String(seat),seat===2,window.historyEvents,seat===2);
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      },[v,seat,visible]);
    }
    const click=async selector=>mobile?selector.tap():selector.click();
    const submitted=async state=>{
      const commands=await page.evaluate(()=>window.commands.splice(0));
      assert.equal(commands.length,1);
      const result=step(state,commands[0]);
      assert.ok(result.ok,result.message);
      return result;
    };
    await show(game,0);
    let move;
    if (trigger) {
      move=prepareTriggerResolutionV2({...game,revision:game.revision+1},collectTriggeredEffectsV2(game,[trigger]));
    } else {
      await click(page.locator('[data-zone="base"] [data-card-id="'+source+'"]'));
      await click(page.locator('[data-seat="0"] [data-zone="vanguard"] button'));
      move=await submitted(game);
    }
    assert.equal(move.state.decision.kind,"EFFECT_TARGETS");
    await show(move.state,0,move.events);
    const controls=page.locator('[data-ui-contract$="effect-target-controls"]');
    await page.locator('[data-ui-contract$="effect-target-controls"],[data-ui-contract$="zone-effect-picker"],[data-ui-contract$="deck-reorder"]').first().waitFor()
      .catch(async e=>{console.error(no,(await page.locator("body").innerText()).slice(-380));throw e;});
    const before=await page.locator(".hra-playback,.hra-fx-history,[data-arena-cue=effect]").count();
    let result;
    if (no==="BP01-021" || no==="BP01-102") {
      const {id,choices}=move.state.decision;
      result=step(move.state,{type:"ANSWER_DECISION",decisionId:id,cardIds:[choices[0]]});
      assert.ok(result.ok,result.message);
      assert.ok((no==="BP01-021"?result.state.players[0].hand:result.state.players[1].void).includes(choices[0]));
    } else {
      const drawn=move.state.players[0].hand.at(-1);
      await click(page.locator('[data-hand-edge] [data-card-id="'+drawn+'"]'));
      await click(controls.getByRole("button",{name:/确认目标/}));
      result=await submitted(move.state);
      assert.ok(result.state.players[0].retreat.includes(drawn));
    }
    await show(result.state,0,result.events);
    await page.waitForTimeout(120);
    const after=await page.locator(".hra-playback,.hra-fx-history,[data-arena-cue=effect]").count();
    assert.deepEqual({before,after},{before:0,after:0});
    for (const seat of [1,2]) {
      await show(game,seat);
      await show(move.state,seat,move.events);
      const panel=page.locator(".hra-playback .hra-cast");
      await panel.waitFor();
      assert.ok((await panel.textContent()).includes(game.cards[source].name));
      const sample=await panel.evaluate(async el=>{
        const anim=el.getAnimations().find(a=>a.effect.getComputedTiming().duration===275);
        const start=el.getBoundingClientRect();
        await new Promise(r=>setTimeout(r,120));
        const end=el.getBoundingClientRect();
        return {duration:anim?.effect.getComputedTiming().duration??0,delta:Math.abs(end.width-start.width)+Math.abs(end.y-start.y)};
      });
      assert.equal(sample.duration,enabled?275:0);
      assert.equal(sample.delta>1,enabled,JSON.stringify(sample));
      await show(result.state,seat,result.events);
      await panel.waitFor();
    }
    assert.deepEqual(errors,[]);
    await context.close();
    console.log("Multi-step", {no,reduce,setting,enabled,mobile});
  }
} finally { await browser.close(); }
