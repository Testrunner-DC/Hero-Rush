import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {battlePage,openBrowser} from "./battle_browser.mjs";
import {createGameV2,collectTriggeredEffectsV2,prepareEffectResolutionV2,projectBattleViewV2,
  executeAuthoritativeCommandV2,projectObserverBattleViewV2} from "@hero-rush/game-core";

const data=name=>JSON.parse(readFileSync(new URL("../public/"+name+".json",import.meta.url),"utf8"));
const deck={mainDeck:data("precon_sd03").cards,rushDeck:Array(9).fill("SD03-019-U")};
const game=structuredClone(createGameV2({matchId:"wing",seed:"falcon",cardDefinitions:data("cards").cards,
  players:[{...deck,name:"A"},{...deck,name:"B"}]}));
Object.assign(game,{status:"playing",activePlayer:0,flow:{kind:"ACTION",actor:0},decision:null});
function place(seat,zone,no){
  const p=game.players[seat];
  p.deck.push(...p.hand.splice(0));
  const index=p.deck.findIndex(id=>game.cards[id].cardNo==="SD03-"+no);
  assert.ok(index>=0);
  const [id]=p.deck.splice(index,1);
  p.field[zone].push(id);
  return id;
}
const source=place(0,"rear","002"),target=place(1,"flankLeft","014");
const placed={type:"CHARACTER_PLACED",actor:0,cardId:source,destination:"rear",placementKind:"summon"};
const before=prepareEffectResolutionV2(game,collectTriggeredEffectsV2(game,[placed])).state;
assert.equal(before.decision?.kind,"EFFECT_TARGETS");
const browser=await openBrowser();
try{
 for(const [reduce,setting,enabled] of [[false,null,true],[true,null,false],[true,true,true],[false,false,false]]){
   const {page,context,errors}=await battlePage(browser,"zh");
   await page.emulateMedia({reducedMotion:reduce?"reduce":"no-preference"});
   await page.evaluate(setting=>{
     if(setting!==null)localStorage.setItem("hero-rush:battle-feedback",JSON.stringify({motion:setting,motionOverride:true}));
   },setting);
   await page.reload();
   await page.waitForFunction(()=>!!window.show);
   const show=async(state,seat,events=[])=>{
     const v=seat===2?projectObserverBattleViewV2(state,"public","test"):projectBattleViewV2(state,seat,"test");
     await page.evaluate(async([view,seat,events])=>{
       const projected=seat===2?(await import("/src/features/battle/presentation/spectatorBoard.ts")).spectatorBoard(view):view;
       window.show(projected,String(seat),seat===2,events,seat===2);
       await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
     },[v,seat,events]);
   };
   await show(before,0);
   const tile=page.locator('[data-card-id="'+target+'"][aria-disabled=false]');
   await tile.waitFor();
   if(await tile.getAttribute("aria-pressed")!=="true")await tile.click();
   await page.getByRole("button",{name:/确认目标/}).click();
   const commands=await page.evaluate(()=>window.commands);
   assert.equal(commands.length,1);
   const answer=executeAuthoritativeCommandV2(before,{actor:0,commandId:"wing",expectedRevision:before.revision,command:commands[0]});
   assert.ok(answer.ok,answer.message);
   assert.ok(answer.state.players[1].baseCards.includes(target));
   await show(answer.state,0,answer.events);
   assert.equal(await page.locator(".hra-feed").getByText(/折翼风压/).count(),1);
   await page.waitForTimeout(145);
   assert.equal(await page.locator('.hra-playback,[data-arena-cue=effect]').count(),0);
   for(const seat of [1,2]){
     await show(before,seat);
     await show(answer.state,seat,answer.events);
     const panel=page.locator(".hra-playback .hra-cast");
     await panel.waitFor();
     const sample=await panel.evaluate(async el=>{
       const anim=el.getAnimations().find(a=>a.effect.getComputedTiming().duration===275);
       const start=el.getBoundingClientRect();
       await new Promise(r=>setTimeout(r,125));
       const end=el.getBoundingClientRect();
       return {duration:anim?.effect.getComputedTiming().duration??0,delta:Math.abs(end.width-start.width)+Math.abs(end.y-start.y)};
     });
     assert.equal(sample.duration,enabled?275:0);
     assert.equal(sample.delta>1,enabled,JSON.stringify(sample));
   }
   assert.deepEqual(errors,[]);
   await context.close();
   console.log("Wing Pressure owner, opponent and public observer passed",{reduce,setting,enabled});
 }
}finally{await browser.close()}
