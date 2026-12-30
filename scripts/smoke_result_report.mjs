import assert from "node:assert/strict";
import {fixture} from "./browser/boardPosition.mjs";
import {battlePage,openBrowser} from "./battle_browser.mjs";

const browser=await openBrowser();
try{
 for(const [width,height,locale,count] of [[1100,785,"zh",12],[390,844,"zh",12],[320,640,"th",40],[1280,800,"en",12]]){
  const {page,errors,context}=await battlePage(browser,locale,width<500);
  await page.setViewportSize({width,height});
  const {view}=fixture();
  view.viewer=1;
  const players=["Ray","Admin"].map((name,seat)=>{
    view.players[seat].name=name;
    view.players[seat].timeline=Array.from({length:seat?9:5},(_,n)=>({...view.players[seat].hand[0],instanceId:"rush-"+seat+"-"+n,definitionId:"SD03-019-U"}));
    return {seat,displayName:name};
  });
  Object.assign(view,{status:"finished",turnNumber:count,winner:1,legalActions:[],availableActions:[]});
  const events=[],frames=[{step:0,turn:1,sides:[{rush:0},{rush:0}]}];
  const scores=[0,0];
  for(let turn=1;turn<=count;turn++){
    const actor=turn%2;
    const batch=[{type:"CHARACTER_SUMMONED",actor},{type:"ATTACK_DECLARED",actor}];
    if(turn===count-1){
      for(let hit=0;hit<3;hit++){
        events.push([{type:"BREACH_HIT",attacker:1}]);
        scores[1]++;
        frames.push({step:events.length,turn,sides:scores.map(rush=>({rush}))});
      }
    }
    if(turn<=10||turn===count){
      batch.push({type:"BREACH_HIT",attacker:turn===count?1:actor});
      scores[turn===count?1:actor]++;
    }
    if(turn!==count)batch.push({type:"TURN_ENDED",actor});
    events.push(batch);
    frames.push({step:events.length,turn,sides:scores.map(rush=>({rush}))});
  }
  const report={fact:{players,matchId:"test"},frames,events,practiceDeck:{deck:[],rushDeck:[]}};
  await page.evaluate(({view,report})=>window.show(view,"result",false,[],false,report),{view,report});
  const panel=page.locator(".hra-battle-report");
  await panel.waitFor();
  await page.waitForTimeout(750);
  assert.equal(await panel.locator("bdi").first().innerText(),"Admin");
  assert.equal(await panel.locator("nav a").count(),count);
  assert.match(await panel.locator("nav a").last().getAttribute("href"),/step=\d+&event=1/);
  assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.closest(".hra-result-scene").scrollWidth<=innerWidth));
  const chart=panel.getByRole("slider");
  await page.screenshot({path:".tmp/report-"+width+".png"});
  const buttons=panel.locator("nav button");
  if(width<500){
    await buttons.last().click();
    await page.waitForFunction(()=>document.querySelector(".hr-rewatch nav div").scrollLeft>0);
  }else assert.equal(await buttons.count(),0);
  await chart.focus();
  await page.keyboard.press("ArrowLeft");
  assert.equal(await chart.getAttribute("aria-valuetext"),"8 : 5");
  assert.deepEqual(errors,[]);
  console.log("PASS",width,locale,count);
  await context.close();
 }
}finally{await browser.close();}
