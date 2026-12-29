import assert from "node:assert/strict";
import { openBrowser } from "./battle_browser.mjs";

const browser = await openBrowser();
const origin = "http://127.0.0.1:5177";
try {
  for (const mode of ["normal","reduce","override","off"]) {
    const quiet = mode === "reduce" || mode === "off";
    const small = mode === "off";
    const context = await browser.newContext({ locale:"zh-CN", viewport:small ? {width:390,height:844} : {width:1366,height:768},
      reducedMotion:mode === "override" || mode === "reduce" ? "reduce" : "no-preference", serviceWorkers:"block" });
    await context.route("**/*", r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
    await context.routeWebSocket(url => url.origin !== "ws://127.0.0.1:5177", ws => ws.close());
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on("pageerror",e => errors.push(e.message));
    await page.addInitScript(mode => {
      localStorage.setItem("hero-rush:locale","zh");
      localStorage.setItem("hero-rush:battle-feedback",JSON.stringify({sound:false,motion:mode !== "off",motionOverride:mode==="override"}));
      const animate = Element.prototype.animate;
      window.entrances = [];
      window.transfers=[];
      Element.prototype.animate = function(...args) {
        const a = animate.apply(this,args);
        if(this.matches(".hra-flight[data-landing=payment],.hra-flight[data-landing=attached]")){
          const duration=Number(a.effect.getTiming().duration);
          const frames=a.effect.getKeyframes();
          const coords=f=>f.translate.split(" ").map(parseFloat);
          const start=coords(frames[0]),middle=coords(frames[2]);
          window.transfers.push({kind:this.dataset.landing,duration,distance:Math.hypot(start[0]-middle[0],start[1]-middle[1])});
        }
        if (this.matches(".hra-payment .hra-cast-face,.hra-cast-stage .hra-cast:not(.hra-payment),.hra-playback .hra-cast")) {
          const duration = Number(a.effect.getTiming().duration);
          const at = t => {
            a.currentTime=t;
            const r=this.getBoundingClientRect();
            return [r.x,r.y,r.width];
          };
          window.entrances.push({duration,start:at(0),end:at(duration*.8)});
          a.currentTime=0;
        }
        return a;
      };
    },mode);
    let server, state, seq=0;
    await page.routeWebSocket(origin.replace("http:","ws:")+"/ws/", route => {
      server = route.connectToServer();
      route.onMessage(data => server.send(data));
      server.onMessage(data => {
        const msg=JSON.parse(data);
        if (msg.state) state=msg.state;
        if (msg.type === "COMMAND_REJECTED_V2" || msg.type === "ERROR_V2") errors.push(msg.code);
        route.send(data);
      });
    });
    const until = async fn => {
      for(let i=0;i<140 && !errors.length;i++) {
        if(fn()) return;
        await page.waitForTimeout(40);
      }
      assert.fail(JSON.stringify([errors,state?.flow,state?.pendingDecision?.kind]));
    };
    const send = async payload => {
      const old=state;
      server.send(JSON.stringify({ type:"SANDBOX_COMMAND_V2",protocolVersion:2,requestId:"ui-check"+(++seq),
        commandId:"ui-check"+seq,matchId:state.matchId,expectedRevision:state.revision,payload }));
      await until(()=>state!==old);
    };
    const gm=edit=>send({kind:"GM",edit:{actor:0,...edit}});
    const place=(zone,definition,count=1,summon=false)=>gm({op:"place",zone,source:{definition,count},summon});
    const button=name=>page.getByRole("button",{name,exact:true});
    const card=id=>page.locator('main button[data-card-id="'+id+'"]');
    const snapshot=async name=>{
      if(process.env.HRA_SCREEN_DIR && (mode==="normal" || small))
        await page.screenshot({path:process.env.HRA_SCREEN_DIR+"/"+mode+"-"+name+".png"});
    };
    const flight=async locator=>{
      await locator.waitFor();
      await locator.evaluate(el=>Promise.allSettled(el.getAnimations({subtree:true}).map(a=>a.finished)));
      const moves=await page.evaluate(()=>window.entrances.splice(0));
      if(quiet) assert.deepEqual(moves,[]);
      else assert.ok(moves.some(m=>m.duration===275 && Math.hypot(m.end[0]-m.start[0],m.end[1]-m.start[1])>30),JSON.stringify(moves));
    };
    const transfer=async (kind,duration)=>{
      if(!quiet) await page.waitForFunction(k=>window.transfers.some(x=>x.kind===k),kind,{timeout:3500});
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
      const rows=await page.evaluate(k=>window.transfers.filter(x=>x.kind===k),kind);
      if(quiet) assert.deepEqual(rows,[]);
      else assert.ok(rows.some(x=>x.duration===duration && x.distance>6),JSON.stringify(rows));
    };
    await page.goto(origin+"/battle");
    await button("自由练习").click();
    await page.locator('[data-opening-order="first"]').click();
    await button("开始练习").click();
    await until(()=>state?.players);
    await send({kind:"FINISH_MULLIGAN"});
    await gm({op:"jump",turn:5,phase:"ACTION"});
    await place("hand","SD03-006-SR");
    await place("vanguard","SD03-012-R");
    const hand=state.players[0].hand.at(-1).instanceId;
    const cost=state.players[0].field.vanguard[0].instanceId;
    await card(cost).waitFor();
    await card(hand).click();
    await button("号召").click();
    await until(()=>state.pendingDecision?.kind==="SUMMON_PAYMENT");
    const tray=page.locator("[data-payment-tray]");
    await flight(tray);
    await page.keyboard.press("Space");
    assert.equal(state.pendingDecision.kind,"SUMMON_PAYMENT");
    await card(cost).click();
    await tray.getByText("Lv 4 / 4",{exact:true}).waitFor();
    await tray.locator("[data-cost-remove]").click();
    await tray.locator("[data-cost-remove]").waitFor({state:"detached"});
    await card(cost).click();
    await tray.getByText("Lv 4 / 4",{exact:true}).waitFor();
    await snapshot("payment");
    await page.keyboard.press("Space");
    await until(()=>state.pendingDecision?.kind==="SUMMON_DESTINATION");
    await transfer("payment",480);
    await page.locator('[data-seat="0"] [data-zone="flankLeft"] button').first().click();
    await until(()=>state.players[0].field.flankLeft[0]?.instanceId===hand);
    await place("baseCards","SD03-018-R");
    await place("retreat","SD01-008-R",6);
    await gm({op:"jump",turn:5,phase:"END_TRIGGER"});
    await until(()=>state.pendingDecision?.kind==="OPTIONAL_EFFECT");
    const offer=page.locator(".hra-cast-stage .hra-cast");
    await flight(offer);
    assert.match(await offer.innerText(),/虚空放逐/);
    await snapshot("trigger");
    await offer.locator("[data-confirm-effect]").click();
    const picker=page.locator(".hra-zone-choice");
    const cards=picker.locator("[data-effect-choice-zone]");
    await cards.first().waitFor();
    assert.ok((await picker.boundingBox()).width>(small ? 340 : 700));
    await cards.first().click();
    await cards.nth(1).click();
    assert.equal(await cards.first().getAttribute("aria-pressed"),"false");
    const picked=state.pendingDecision.choices[1];
    await page.keyboard.press("Escape");
    await page.locator('[data-ui-contract$=restore-decision]').click();
    assert.equal(await cards.nth(1).getAttribute("aria-pressed"),"true");
    assert.equal(await picker.evaluate(el=>getComputedStyle(el).backgroundColor),"rgb(248, 249, 253)");
    if (small) {
      await picker.getByRole("button",{name:"查看卡牌"}).click();
      await page.locator('[data-ui-contract$=floating-card-detail]').waitFor();
      await page.keyboard.press("Escape");
      assert.equal(await cards.nth(1).getAttribute("aria-pressed"),"true");
    }
    await snapshot("retreat");
    await button("确认目标").click();
    await until(()=>state.players[0].void.some(c=>c.instanceId===picked));
    await picker.waitFor({state:"detached"});
    assert.ok(state.pendingDecision.choices.includes(hand));
    await card(hand).click();
    await page.locator('[data-seat="0"] [data-zone="base"] > button[aria-pressed]').first().click();
    await button("确认目标").click();
    await until(()=>state.players[0].baseCards.some(c=>c.instanceId===hand));
    await gm({op:"jump",turn:6,phase:"ACTION"});
    await place("hand","SD03-012-R");
    const link=state.players[0].hand.at(-1).instanceId;
    await card(link).waitFor();
    await gm({op:"place",zone:"attached",source:{card:link},host:hand,summon:false});
    await page.locator('[data-attached-to="'+hand+'"]').first().waitFor();
    await transfer("attached",365);
    assert.deepEqual(errors,[]);
    console.log(mode,"paid, triggered, chose Retreat card, moved character");
    await context.close();
  }
} finally { await browser.close(); }
