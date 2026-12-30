import {useMemo,useState} from "react";
import type {SeasonRestriction} from "@hero-rush/protocol";
import {effectNumberV2} from "@hero-rush/game-core/client";
import {useCardCatalog} from "../../features/cards/CardCatalogProvider";
import {cardTextFor} from "../../i18n/cardText";

export default function SeasonRestrictions({rules,change}:{rules:SeasonRestriction[];change:(value:SeasonRestriction[])=>void}){
  const {cardMap}=useCardCatalog();
  const [query,search]=useState("");
  const [type,filter]=useState(1);
  const catalog=useMemo(()=>Array.from(cardMap.values()).map(card=>({
    card,number:effectNumberV2(card.card_no),
    text:[card.card_no,card.name,cardTextFor("en",card).name].join(" ").toLowerCase(),
  })),[cardMap]);
  const matches=catalog.filter(row=>row.card.card_type===type&&row.text.includes(query.trim().toLowerCase()));
  const update=(i:number,patch:Partial<SeasonRestriction>)=>change(rules.map((row,j)=>i===j?{...row,...patch}:row));
  return <section className="my-4 min-w-0">
    <h2>赛季禁限 · {rules.length} 项</h2>
    <p>仅适用于排位。同名角色、异画和再版合计，冲击卡按卡号计算。说明会向玩家公开。</p>
    <div className="adm-actions my-2">
      <label>种类<select value={type} onChange={e=>filter(+e.target.value)}><option value={1}>角色卡</option><option value={2}>冲击卡</option></select></label>
      <label className="grow">查找卡牌<input type="search" placeholder="卡号、中文名或英文名" value={query} onChange={e=>search(e.target.value)}/></label>
    </div>
    <details open={!!query.trim()}>
      <summary className="cursor-pointer">选择卡牌 · {matches.length} 项</summary>
      <div className="max-h-48 overflow-auto">
        {matches.slice(0,30).map(({card,number})=>{
          const exists=rules.some(row=>row.cardNo===number || (type===1 && cardMap.get(row.cardNo)?.name===card.name));
          return <button type="button" className="block py-2 text-left" key={card.card_no} disabled={exists}
            onClick={()=>{change([{cardNo:number,maxCopies:0,reason:""},...rules]);search("");}}>
            {exists?"已添加":"＋"} {card.card_no} · {card.name}{card.card_no!==number?" → "+number:""}</button>;
        })}
        {matches.length>30&&<small>显示前 30 项，请输入卡号或名称缩小范围。</small>}
        {!matches.length&&<small>没有匹配的卡牌</small>}
      </div>
    </details>
    {rules.map((row,i)=>{
      const card=cardMap.get(row.cardNo);
      return <div className="border-b py-3" key={row.cardNo}>
        <strong>{row.cardNo} · {card?.name}</strong>
        <div className="adm-actions">
          <label>构筑上限<select aria-label={row.cardNo+" 构筑上限"} value={row.maxCopies} onChange={e=>update(i,{maxCopies:+e.target.value})}>
            {Array.from({length:card?.card_type===2?9:3},(_,n)=><option key={n} value={n}>{n?"限 "+n+" 张":"禁止投入"}</option>)}
          </select></label>
          <label className="grow">公开说明<input maxLength={500} placeholder="选填" value={row.reason} onChange={e=>update(i,{reason:e.target.value})}/></label>
          <button type="button" aria-label={"解除禁限 "+row.cardNo} onClick={()=>change(rules.filter(r=>r!==row))}>解除禁限</button>
        </div>
      </div>;
    })}
  </section>;
}
