import SeasonRestrictions from "./SeasonRestrictions";
import SeasonTiming,{displayTime} from "./SeasonTiming";
import {useEffect,useState} from "react";
import {Link} from "react-router-dom";
import type {SeasonOverview,SeasonRules} from "@hero-rush/protocol";
import {accessRequest} from "../../transport/http/adminApi";

const fields = [
  ["placement","定级场次",1,20],["initial","初始 Elo",1,9999],["factor","Elo 系数 K",1,100],
  ["gold","黄金起分",1,9999],["diamond","钻石起分",1,9999],["master","大师起分",1,9999],
] as const;

export default function SeasonSettings(){
  const [data,set]=useState<SeasonOverview>();
  const [busy,work]=useState(false);
  const [notice,note]=useState("");
  useEffect(()=>{
    let live=true;
    accessRequest<SeasonOverview>("seasons").then(row=>{if(live)set(row);},()=>{if(live)note("读取失败，请刷新重试。");});
    return ()=>{live=false;};
  },[]);
  async function save(body:object,question:string){
    if(!data||busy||!window.confirm(question))return;
    work(true);
    try{
      const next=await accessRequest<SeasonOverview>("seasons",{...body,revision:data.revision,month:data.month});
      set(next);
      note("已保存 · 版本 "+next.revision+" · "+(next.scheduled?"已预约下季":next.drafted?"下季草稿未生效":"当前赛季"));
      return true;
    }catch(error){
      const code=error instanceof Error?error.message:"";
      note(code==="INVALID_WINDOW"?"时间无效或赛季已结束，请核对起止时间。":code==="INVALID_RESTRICTION"?"卡号不存在、同款重复或投入上限无效。":
        code==="LOCKED"?"已产生排位活动，请把积分改动保存到下季。":code==="CUTOVER"?"切季前最后一分钟暂停编辑，请稍后刷新。":
        "保存未确认。请刷新核对版本、赛季和参数后再试。");
      return false;
    }finally{work(false);}
  }
  return <>
    {notice&&<p role="status" className="adm-note">{notice}</p>}
    {data?<fieldset className="min-w-0" disabled={busy}>
      <div className="adm-metrics">
        <article>当前赛季<strong>{data.month}</strong></article>
        <article>排队 / 对局<strong>{data.queued} / {data.active}</strong></article>
        <article>下赛季 · {data.nextMonth}<strong>{data.scheduled?"已预约":data.drafted?"草稿":"未预约"}</strong></article>
      </div>
      <p className="adm-note">{data.scheduled?"已预约 · 下赛季按设定时间开赛。":data.automatic?"自动月赛 · 修改结束时间或预约下季后按人工时间运行。":"人工赛季 · 未预约下季时，到期暂停排位。"} 按对局结束时间计分。赛季编号按顺序递增，与实际月份无关。<br/>
        本季 · {displayTime(data.currentWindow.startsAt)} 至 {displayTime(data.cutover)}（北京时间）{data.cutover&&data.cutover<=data.now?" · 已结束":""}</p>
      <Editor key={data.revision} data={data} save={save}/>
      <div className="adm-actions"><Link to="/admin/site/broadcast">排位广播</Link><Link to="/admin/system/audit">操作审计</Link>
        <Link to="/replays?view=rankings">查看排行榜</Link></div>
      {!!data.history.length&&<p className="mt-3">历史赛季编号 · {data.history.join("、")}</p>}
    </fieldset>:!notice&&"读取中…"}
  </>;
}

type Save=(body:object,question:string)=>Promise<boolean|undefined>;
function Editor({data,save}:{data:SeasonOverview;save:Save}){
  const [next,choose]=useState(data.drafted||data.scheduled);
  const [edited,set]=useState(data.drafted||data.scheduled?data.next:data.current);
  const [timing,when]=useState(data.drafted||data.scheduled?data.nextWindow:data.currentWindow);
  const [reason,why]=useState("");
  const [confirm,check]=useState("");
  const original=next?data.next:data.current;
  const initialWindow=next?data.nextWindow:data.currentWindow;
  const dirty=JSON.stringify(original)!==JSON.stringify(edited)||JSON.stringify(initialWindow)!==JSON.stringify(timing);
  const invalidTime=!timing.startsAt || (next&&timing.startsAt<=data.now) ||
    (timing.endsAt!==null && (!timing.endsAt||timing.endsAt<=timing.startsAt||timing.endsAt<=data.now));
  const expired=!next&&!!data.cutover&&data.cutover<=data.now;
  const locked=next&&data.scheduled;
  const valid=edited.gold<edited.diamond && edited.diamond<edited.master;
  function tab(value:boolean){
    if(value===next || (dirty&&!window.confirm("放弃未保存的修改并切换赛季？")))return;
    choose(value);when(value?data.nextWindow:data.currentWindow);set(value?data.next:data.current);why("");check("");
  }
  const previous=next?data.current:original;
  const changes=fields.filter(([k])=>previous[k]!==edited[k]).map(([k,title])=>title+" "+previous[k]+" → "+edited[k]);
  if(timing.endsAt!==initialWindow.endsAt)changes.unshift("结束时间 "+displayTime(initialWindow.endsAt)+" → "+displayTime(timing.endsAt));
  if(edited.name!==previous.name)changes.unshift("名称 "+(previous.name||data.month)+" → "+(edited.name||(next?data.nextMonth:data.month)));
  if(edited.actionMs!==previous.actionMs)changes.push("时限 "+previous.actionMs/1000+" → "+edited.actionMs/1000+" 秒");
  for(const rule of previous.restrictions){
    if(!edited.restrictions.some(r=>r.cardNo===rule.cardNo))changes.push(rule.cardNo+" 解除禁限");
  }
  for(const rule of edited.restrictions){
    const prev=previous.restrictions.find(r=>r.cardNo===rule.cardNo);
    if(prev?.maxCopies!==rule.maxCopies)changes.push(rule.cardNo+" "+(prev?.maxCopies??"常规")+" → "+(rule.maxCopies||"禁用"));
    else if(prev.reason!==rule.reason)changes.push(rule.cardNo+" 修改公开说明");
  }
  const enabled=!!reason.trim() && valid && !invalidTime && !expired;
  const cut=timing.startsAt?displayTime(timing.startsAt):"未设置";
  return <>
    <div className="adm-actions my-4">{[false,true].map(value=>
      <button key={String(value)} type="button" aria-pressed={next===value} style={{background:next===value?"#203b88":"#555f72"}}
        onClick={()=>tab(value)}>{value?"下赛季 "+data.nextMonth:"当前赛季 "+data.month}</button>)}</div>
    <form className="adm-box" onSubmit={e=>{
      e.preventDefault();
      if(!enabled||locked)return;
      void save({action:next?"draft":"current",rules:edited,window:timing,reason},next?"保存为草稿？预约后才会切换。":"确认更新当前赛季？已开局不受影响，不符禁限的排队卡组将退出匹配。");
    }}>
      <fieldset className="min-w-0" disabled={locked||expired}>
        <SeasonTiming value={timing} change={when} next={next} scheduled={data.scheduled}/>
        {expired?<p>本季已结束，请设置下赛季。</p>:invalidTime&&<p role="alert">下季开始须晚于当前时间，结束须晚于开始并在未来。</p>}
        <div className="adm-actions">
          <label>赛季名称<input maxLength={32} value={edited.name} placeholder={next?data.nextMonth:data.month}
            onChange={e=>set({...edited,name:e.target.value})}/></label>
          <label>单次操作时限（秒）<input type="number" min={0} max={3600} step="0.001" required value={edited.actionMs/1000}
            onChange={e=>set({...edited,actionMs:Math.round(+e.target.value*1000)})}/></label>
        </div>
        <small>10–3600 秒，填 0 关闭计时判负。只影响新开排位和重新恢复的排位房间。</small>
        <SeasonRestrictions key={String(next)} rules={edited.restrictions} change={restrictions=>set({...edited,restrictions})}/>
        <h2 className="mt-4 font-bold">积分与段位</h2>
        <div className="adm-actions my-3">{fields.map(([key,title,min,max])=>
          <label key={key}>{title}<input type="number" required min={min} max={max} value={edited[key]}
            disabled={!next&&data.locked} onChange={e=>set({...edited,[key]:+e.target.value})}/></label>)}</div>
        {!next&&data.locked&&<p className="adm-note">已有排队、在打或已结束的排位，积分参数锁定。请在下赛季调整。</p>}
        {!valid&&<p role="alert">门槛必须满足黄金 ＜ 钻石 ＜ 大师。</p>}
        {edited.actionMs>0&&edited.actionMs<10000&&<p role="alert">时限至少 10 秒，或设为 0。</p>}
      </fieldset>
      <h2>生效预览</h2>
      <p>同分对手，胜者 +{Math.round(edited.factor/2)} 分。完成 {edited.placement} 局定级后，低于 {edited.gold} 分为白银。</p>
      <p>{changes.join(" · ")||"积分、时限、名称和禁限无变化"}</p>
      {next&&<p>开赛 · {cut} 北京时间。{locked?"已预约，修改前请先撤销预约。":"草稿未预约时不会生效。"}
        {!invalidTime && (!data.currentWindow.endsAt||timing.startsAt<data.currentWindow.endsAt?"开赛时本季同步结束。":
          timing.startsAt>data.currentWindow.endsAt?"两季之间暂停排位。":"两季无缝衔接。")}</p>}
      <div className="adm-actions mt-4">
        <label className="grow">操作原因<input value={reason} required maxLength={160} onChange={e=>why(e.target.value)}/></label>
        {!locked&&<button disabled={!enabled||(!dirty&&(!next||data.drafted))||(edited.actionMs>0&&edited.actionMs<10000)}>
          {next?"保存下季草稿":"更新当前赛季"}</button>}
        {locked&&<button type="button" disabled={!reason.trim()} onClick={()=>void save({action:"cancel",reason},"取消预约并保留草稿？")}>撤销预约</button>}
      </div>
      {next&&data.drafted&&!dirty&&<div className="adm-actions mt-3">
        <label>确认赛季编号<input placeholder={data.nextMonth} value={confirm} onChange={e=>check(e.target.value)}/></label>
        <button type="button" disabled={!enabled||confirm!==data.nextMonth}
          onClick={()=>void save({action:"schedule",reason,confirm},"确认于北京时间 "+cut+" 切换至赛季 "+data.nextMonth+"？")}>预约切季</button>
      </div>}
    </form>
  </>;
}
