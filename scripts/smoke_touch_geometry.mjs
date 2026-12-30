import assert from "node:assert/strict";
import {fixture} from "./browser/boardPosition.mjs";
import {battlePage,openBrowser} from "./battle_browser.mjs";

const browser=await openBrowser();
try{
  const {page,errors}=await battlePage(browser,"zh",true);
  const {view,actor,id,deploy}=fixture();
  const side=view.players[actor];
  side.baseCards=Array.from({length:6},(_,i)=>({...side.hand[i],instanceId:"base"+i}));
  side.timeline=Array.from({length:9},(_,i)=>({...side.hand[0],definitionId:"SD03-019-U",instanceId:"rush"+i}));
  side.void=[{...side.hand[1],instanceId:"void1"}];
  const show=async (state,key="board",watch=false)=>page.evaluate(async ([v,k,w])=>{
    window.show(v,k,false,[],w);
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  },[state,key,watch]);
  const geometry=()=>page.evaluate(()=>[".hra-touch-dock",".hra-pitch","[data-perspective=self] [data-zone=vanguard]",
    "[data-perspective=self] [data-zone=base]",".hra-touch-hand"].map(selector=>{
      const {x,y,width,height}=document.querySelector(selector).getBoundingClientRect();
      return [x,y,width,height];
    }));
  await page.evaluate(()=>localStorage.setItem("hero-rush:battle-compact-cards","false"));
  for(const [width,height] of [[390,844],[320,568],[768,1024],[667,350]]){
    await page.setViewportSize({width,height});
    await show(view,"touch"+width);
    await page.locator(".hra-touch-hand").waitFor();
    const board=await geometry();
    assert.equal(board[0][3],86);
    assert.ok(board[1][1]>=47 && board[1][1]+board[1][3]<=height-85, "Both fields fit above the dock");
    assert.equal(await page.locator("[data-perspective=opponent] .hra-touch-strip [data-pile] img").count(),2);
    assert.equal(await page.locator(".hra-touch-dock [data-pile] img").count(),2);
    const ends=await page.locator(".hra-touch-dock [data-pile]").evaluateAll(nodes=>nodes.map(e=>e.getBoundingClientRect().toJSON()));
    assert.ok(ends[0].left<10&&ends[1].right>=width-10&&ends.every(e=>e.top>=height-86&&e.bottom<=height));
    assert.equal(await page.locator(".hra-expand-hand").count(),1);
    assert.equal(await page.locator(".hra-touch-hand [data-short]").count(),side.hand.length);
    const capture=async label=>{
      if(process.env.HRA_TOUCH_SHOTS)await page.waitForTimeout(450);
      if(process.env.HRA_TOUCH_SHOTS)await page.screenshot({path:".tmp/geometry-"+width+label+".png"});
    };
    const rail=page.locator(".hra-phase-strip");
    assert.equal(await rail.locator("li").count(),7);
    assert.equal(await rail.locator("[aria-current]").textContent(),"行动");
    assert.equal(await rail.locator("[data-phase-role=reminder]").textContent(),"调整");
    assert.ok(await page.evaluate(()=>{
      const rect=s=>document.querySelector(s).getBoundingClientRect();
      const bar=rect(".hra-phase-strip");
      const track=rect("[data-perspective=self] [data-ui-contract$=timeline-stack]");
      const field=rect("[data-perspective=self] [data-ui-contract$=mirrored-field]");
      const base=rect("[data-perspective=self] [data-zone=base]");
      const last=rect("[data-timeline-index='8']");
      return bar.top>=rect("[data-perspective=opponent] [data-zone=vanguard]").bottom &&
        bar.bottom<=rect("[data-perspective=self] [data-zone=vanguard]").top &&
        Math.abs(track.height-field.height)<1 && (document.querySelector("[data-landscape]") ? base.left>field.right : base.width>field.width) &&
        last.bottom<=track.bottom && last.left>=track.left &&
        [...document.querySelectorAll(".hra-touch-piles .hr-full-face")].every(el=>{
          const box=el.getBoundingClientRect(),pile=el.parentElement.getBoundingClientRect();
          return Math.abs(box.width/box.height-746/1041)<0.01 && box.top>=pile.top && box.bottom<=pile.bottom;
        });
    }),"phase, reserves or ninth card overflows the field");
    await capture("");
    const expand=page.locator(".hra-expand-hand");
    await expand.tap();
    await page.locator(".hra-hand-gallery").waitFor();
    assert.equal(await page.locator(".hra-hand-gallery [data-full-card]").count(),side.hand.length);
    await capture("-expanded");
    await page.keyboard.press("Escape");
    assert.deepEqual(await geometry(),board);
    await expand.tap();
    const entry=page.locator('.hra-hand-gallery [data-hand-print="'+id+'"]');
    await entry.getByText("查看").tap();
    await page.locator('[data-ui-contract$=floating-card-detail] [data-full-card]').waitFor();
    await page.keyboard.press("Escape");
    await entry.getByText("打出").tap();
    await page.locator("[data-ui-contract$=card-actions]").waitFor();
    assert.equal(await page.locator(".hra-hand-gallery").count(),0);
    await capture("-selected");
    assert.deepEqual(await geometry(),board);
    await page.getByRole("button",{name:"基地部署",exact:true}).tap();
    assert.deepEqual(await page.evaluate(()=>window.commands.splice(0)),[deploy]);
    await show({...view,flow:{kind:"BATTLE_FLANK_CHOICE",actor,choices:["flankLeft","flankRight"]},revision:view.revision+1},"touch"+width);
    assert.deepEqual(await geometry(),board);
    assert.equal(await rail.locator("[aria-current]").textContent(),"战斗");
    await show({...view,pendingDecision:{kind:"DISCARD_TO_LIMIT",choices:[id],actor,id:"drop",min:1,max:1}},"touch"+width);
    const choice=await page.locator(".hra-decision-dock").boundingBox();
    assert.ok(choice.y>=height-86 && choice.x>=42 && choice.x+choice.width<=width-42,JSON.stringify(choice));
    assert.ok(await page.locator(".hra-touch-discard button").evaluateAll(btns=>
      btns.length===2 && btns.every(b=>b.getBoundingClientRect().bottom<=innerHeight)));
    await capture("-decision");
    assert.deepEqual(await geometry(),board);
    await show(view,"watch"+width,true);
    assert.equal(await page.locator(".hra-expand-hand").count(),0);
    console.log(width,height,"fixed",board[0][3],"stage",board[1].slice(2));
  }
  await page.setViewportSize({width:1440,height:900});
  await show(view,"wide");
  await page.locator(".hra-wide-side").first().waitFor();
  assert.equal(await page.locator("article [data-short]").count(),0);
  assert.deepEqual(errors,[]);
}finally{await browser.close();}
