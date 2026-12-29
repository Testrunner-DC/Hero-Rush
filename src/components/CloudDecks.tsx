import { useState } from "react";
import type { Deck, Card } from "@hero-rush/game-core/card";
import { useDecks } from "../hooks/useDecks";
import { latestVersions, versionDiff } from "../features/decks/versions";
import { readDeckRow } from "../features/decks/deckLibrary";
import { saveVersion } from "../services/deckVersions";
import { inspectMainDeck, validRushSelection } from "../utils/deckBuilding";
import { useDeckWorkspace } from "../features/decks/DeckWorkspaceProvider";

const button="rounded-lg border px-3 py-2 disabled:opacity-40";
export default function CloudDecks({owner,local,cardMap,published}:{
  owner:string; local?:Deck; cardMap:Map<string,Card>; published:()=>void
}){
  const [open,setOpen]=useState(false);
  return <div className="w-full text-xs">
    <button className="font-semibold text-red-700" aria-expanded={open} onClick={()=>setOpen(!open)}>云端与版本 {open?"−":"＋"}</button>
    {open && <Versions owner={owner} local={local} cardMap={cardMap} published={published}/>}
  </div>;
}

function Versions({owner,local,cardMap,published}:Parameters<typeof CloudDecks>[0]){
  const {decks,isLoading,refresh,error}=useDecks("mine");
  const {importDeck}=useDeckWorkspace();
  const [series,choose]=useState("");
  const [selected,select]=useState("");
  const [status,notify]=useState("");
  const [guide,write]=useState("");
  const [busy,setBusy]=useState(false);
  const history=decks.filter(row=>row.series_id===series && row.user_id===owner).sort((a,b)=>b.revision-a.revision);
  const head=history[0];
  const prior=history.find(row=>row.id===selected)??head;
  const restore=prior && readDeckRow(prior,cardMap,"")?.deck;
  const compare=restore && local ? versionDiff(restore,local):null;
  const valid=local && inspectMainDeck(local.main_deck,cardMap).allValid && validRushSelection(local.rush_deck??[],cardMap);
  const save=async()=>{
    if(!valid || !local || busy || (series && !head)) return;
    if(head?.is_published && !confirm("发布为新的公开版本？旧链接仍展示原构筑。")) return;
    notify(""); setBusy(true);
    try{
      const saved=await saveVersion(owner,local,head,head?.is_published?guide:"");
      choose(saved.series_id); select(saved.id); refresh();
      if(saved.is_published) published();
      notify((saved.is_published?"已公开":"已私人保存")+" · v"+saved.revision);
    }catch(e){
      if(String((e as Error)?.message).includes("VERSION_CONFLICT")){
        notify("其他设备已更新。已保留本地草稿和对方版本，请比较后另存或更新。"); refresh();
      }else notify("保存失败，草稿未改变。可重试。");
    }finally{ setBusy(false); }
  };
  return <div className="mt-2 grid gap-2 rounded-lg bg-[var(--msa-bg)] p-3">
    <p>本机来源：{local?.name??"未选择"} · 保存和还原均需主动操作，还原将另存本机副本。</p>
    <div className="flex flex-wrap gap-2">
      <select className={button+" max-w-full"} disabled={busy||isLoading} aria-label="目标卡组" value={series} onChange={e=>{
        choose(e.target.value);select("");notify("");
        write(latestVersions(decks).find(r=>r.series_id===e.target.value)?.description??"");
      }}>
        <option value="">新增私人云端卡组</option>
        {latestVersions(decks).map(row=><option key={row.id} value={row.series_id}>
          {row.is_published?"公开":"私人"} · {row.title} · v{row.revision} · {row.id.slice(0,6)}
        </option>)}
      </select>
      <button className={button} disabled={busy||isLoading} onClick={refresh}>刷新</button>
      {head && <select className={button} aria-label="历史版本" value={prior.id} onChange={e=>select(e.target.value)}>
        {history.map(row=><option key={row.id} value={row.id}>v{row.revision} · {new Date(row.created_at).toLocaleString()}</option>)}
      </select>}
      {restore && <button className={button} disabled={busy} onClick={()=>{
        const copy=importDeck({name:restore.name,main_deck:restore.main_deck,rush_deck:restore.rush_deck,created_at:""});
        notify(copy?"已还原为："+copy.name:"本机保存失败");
      }}>还原此版本</button>}
    </div>
    {compare && <p className="max-h-24 overflow-auto break-words">所选版本 → 本机：{compare.join("，")||"卡牌及印次相同"}</p>}
    {head?.is_published && <label>关键卡与对局思路
      <textarea className={button+" w-full"} maxLength={500} value={guide} onChange={e=>write(e.target.value)}/>
    </label>}
    <div><button className={button+" bg-red-700 text-white"} disabled={busy||isLoading||!!error||!valid||!!series&&!head} onClick={save}>
      {isLoading?"正在读取…":head?.is_published?"发布新版本":head?"追加私人版本":"私人保存"}
    </button></div>
    {error && <span role="alert">云端读取失败，请刷新。</span>}
    <span role="status">{status}</span>
  </div>;
}
