import {PackOpening,wrapper} from "./PackOpening";
import {useEffect,useRef,useState} from "react";
import {Link} from "react-router-dom";
import {useAuth} from "../hooks/useAuth";
import {useLocale} from "../i18n/locale";
import {useCardText} from "../i18n/cardText";
import {avatar,back,defaultBack} from "../utils/outfit";
import type {CardDatabase} from "@hero-rush/game-core/card";
import type {Product,Rewards,ShopIntent,Pack} from "../transport/http/rewards";
import LocalizedCardFace from "./LocalizedCardFace";
import {Coin,Mark,outfitNames,RewardDialog} from "./RewardKit";
import "./OutfitShop.css";

export default function OutfitShop({view,db,send,disabled,ownedOnly,deck,initial,now}:{view:Rewards;db:CardDatabase;now:number;
 send:(command:ShopIntent)=>void;disabled:boolean;ownedOnly:boolean;deck?:string;initial?:string}){
 const {t,locale}=useLocale(),label=useCardText();
 const {user}=useAuth();
 const target=useRef<HTMLElement>(null);
 useEffect(()=>{
   if(initial==="avatar"||initial==="pair")target.current?.scrollIntoView({block:"nearest"});
 },[initial]);
 const [preview,show]=useState<string>();
 const [backPage,turnBackPage]=useState(0);
 const [order,setOrder]=useState<string>();
 const [receipt,setReceipt]=useState<Rewards["receipt"]>();
 useEffect(()=>{
   if(order&&view.receipt?.order===order){setReceipt(view.receipt);setOrder(undefined);}
 },[order,view.receipt]);
 const s=view.shop;
 if(!s)return null;
 const picked=deck?s.decks["deck:"+deck]??{}:s.equipped;
 const types={art:t("Alternate art","异画","ภาพพิเศษ"),avatar:t("Avatars","头像","อวตาร"),pair:t("Card backs","卡背","หลังการ์ด")};
 const titles=outfitNames(t);
 const rushTitle=t("Rush","冲击卡","การ์ดรัช");
 const tiers:Record<string,string>={MR:"MR",SEC:"SEC",standard:t("Standard","普通","ทั่วไป"),premium:t("Mythic","秘稀","ระดับตำนาน"),exclusive:t("Special","特稀","พิเศษ")};
 const slots:Record<string,string>={main:t("Main","主卡背","เด็คหลัก"),rush:t("Rush","冲击卡背","เด็ครัช"),pair:t("Both","整套","ทั้งคู่")};
 const equip=(slot:string,id:string)=>{
   send({action:"equip",version:view.version,id,slot,deck});
   show(undefined);
 };
 const products=s.catalog.filter(p=>(!deck||p.kind==="pair")&&(!ownedOnly||s.owned.includes(p.id))).map(p=>{
   const card=p.kind==="art"?db.cards.find(c=>c.id===p.id):undefined;
   const source=card??(p.kind==="avatar"?db.cards.find(c=>"portrait-"+c.id===p.id):undefined);
   const title=source?label(source).name.split("」").pop()!:p.names?t(p.names.en,p.names.zh,p.names.th):titles[p.id]??p.id;
   const slot=p.kind==="art"?"art:"+p.numbers[0]:p.kind;
   const owned=s.owned.includes(p.id);
   return {p,card,title:card?.card_type===2?rushTitle+" "+card.card_no:card?label(card).name:title,slot,owned};
 });
 type Item=typeof products[number];
 const direct=products.filter(({p})=>s.offers?.includes(p.id));
 const featured=direct.find(({p})=>p.kind==="pair");
 const matches=ownedOnly?products:direct.filter(item=>item.p.kind!=="pair"||item===featured);
 const current=matches.find(x=>x.p.id===preview);
 const defaultSlot=ownedOnly&&preview==="default-avatar"?"avatar":ownedOnly&&preview==="default-pair"?"pair":undefined;
 const pack=ownedOnly?undefined:s.packs?.find(x=>x.id===preview);
 const buy=(item:Product|Pack)=>{
   const requestId=crypto.randomUUID();
   if("left" in item)setOrder(requestId);
   send({action:"buy",version:view.version,id:item.id,price:item.price,requestId});
   show(undefined);
 };
 const got=receipt?.rewards.flatMap(id=>products.filter(item=>item.p.id===id))??[];
 const hours=Math.max(0,Math.ceil((view.nextWeek-now)/3600000));
 const edition=({p,card}:Item)=>card?.card_type===2?card.card_no:p.tier?tiers[p.tier]:"";
 const packFace=(p:Pack)=><span className="rq-stage rq-mystery" data-box={p.kind}>
   <img src={wrapper(p.id)} alt=""/>
 </span>;
 const effective={...s.equipped,...picked};
 const portrait=avatar(effective.avatar,user?.id,user?.avatar_url);
 const original=t("Default","默认","ค่าเริ่มต้น");
 const defaultTitle={avatar:t("Default avatar","默认头像","อวตารเริ่มต้น"),pair:t("Default card backs","默认卡背","หลังการ์ดเริ่มต้น")};
 const follow=t("Follow account","跟随账号","ตามบัญชี");
 const restore=t("Restore default","恢复默认","คืนค่าเริ่มต้น");
 const on=(key:string,id:string)=>key==="pair"?effective.main===id&&effective.rush===id:effective[key]===id;
 const isDefault=(slot:string)=>{
   if(slot==="avatar")return effective.avatar==="default"||(!avatar(effective.avatar)&&!user?.avatar_url);
   if(slot==="pair")return !back(effective.main,"main")&&!back(effective.rush,"rush");
   const side=slot==="rush"?"rush":"main";
   return !back(effective[side],side);
 };
 const defaultPicture=(kind:"avatar"|"pair")=><span className="rq-stage" data-kind={kind}>
   {kind==="avatar"?<img src={avatar(undefined,user?.id)} alt={defaultTitle.avatar}/>:
     (["main","rush"] as const).map(slot=><img key={slot} src={defaultBack(slot)} alt={slots[slot]}/>)}
 </span>;
 const badge=({p,slot}:Item)=>{
   if(p.kind==="art")return t("Unlocked","已解锁","ปลดล็อกแล้ว");
   if(on(slot,p.id))return t("Equipped","已装备","ใช้อยู่");
   if(p.kind==="pair")return (["main","rush"] as const).map(k=>on(k,p.id)?slots[k]:"").find(Boolean);
 };
 function picture({p,card,title}:Item,full=false){
   return <span className="rq-stage" data-kind={p.kind} data-rare={p.tier}>
     {card?<LocalizedCardFace card={card} intent={full?"detail":"board"} className="rq-face" loading={full?"eager":undefined}/>:p.kind==="avatar"?
       <img alt={title} src={avatar(p.id)}/>:
       (["main","rush"] as const).map(k=><img key={k} src={back(p.id,k)} alt={slots[k]} loading={full?"eager":"lazy"}/>)}
   </span>;
 }
 function actions({p,owned,slot}:Item){
   if(!owned){
     const short=p.price-view.balance;
     return <>
       <button onClick={()=>show(undefined)}>{t("Cancel","取消","ยกเลิก")}</button>
       <button className="rq-primary" disabled={disabled||short>0} onClick={()=>buy(p)}>{short>0?t("Need ","还差 ","ขาด ")+short:t("Confirm redemption","确认兑换","ยืนยันการแลก")}</button>
     </>;
   }
   if(p.kind==="art")return <Link className="rq-build" to="/builder" state={{rush:p.tier==="rushHigh"||p.tier==="rushLow"}}>{t("Choose in deck builder","前往组卡器选图","เลือกในตัวจัดเด็ค")}</Link>;
   const apply=(key:string)=>{
     const active=key==="pair"?picked.main===p.id&&picked.rush===p.id:picked[key]===p.id;
     return <button key={key} disabled={disabled||active} aria-pressed={active} className="rq-primary" onClick={()=>equip(key,p.id)}>
       {active&&<Mark name="check"/>}{slots[key]??""}{active?t(" Equipped"," 已装备"," ใช้อยู่"):t(" Equip"," 使用"," ใช้")}</button>;
   };
   const reset=p.kind==="pair"?picked.main||picked.rush:picked[slot];
   return <>
    {apply(slot)}
    {p.kind==="pair"&&!(picked.main===p.id&&picked.rush===p.id)&&[apply("main"),apply("rush")]}
    {reset&&<button disabled={disabled} onClick={()=>equip(slot,"")}>{deck?follow:restore}</button>}
    {deck&&<button disabled={disabled} onClick={()=>equip(slot,"default")}>
     {t("Original pair","原始双卡背","หลังการ์ดเดิม")}
    </button>}
   </>;
 }
 function shelf(kind:Product["kind"]){
   const backs=kind==="pair";
   const entries=matches.filter(x=>x.p.kind===kind);
   const pageSize=6;
   const last=Math.max(0,Math.ceil(entries.length/pageSize)-1);
   const activePage=Math.min(backPage,last);
   const list=backs?entries.slice(activePage*pageSize,(activePage+1)*pageSize):entries;
   const draws=ownedOnly?[]:s?.packs?.filter(pack=>pack.kind===kind)??[];
   const row=(rush:boolean)=>{
    const items=list.filter(item=>(item.card?.card_type===2)===rush);
    const packs=draws.filter(draw=>(draw.id==="rush-pack")===rush);
    if(rush&&!items.length&&!packs.length)return null;
    const cards=packs.map(draw=><button key={draw.id}
      disabled={draw.left<draw.count} className="rq-open" data-product={draw.id} onClick={()=>show(draw.id)}>
      {packFace(draw)}<span className="rq-edition">{titles[draw.id]}</span>
      <span className="rq-ticket">{draw.left<draw.count?t("Sold out","已售罄","หมด"):<><Coin/>{draw.price.toLocaleString(locale)}</>}</span>
    </button>);
    return <div className="rq-goods" data-row={rush?"rush":kind}>
     {ownedOnly&&kind!=="art"&&<button type="button" className="rq-open" data-default-outfit={kind} data-active={isDefault(kind)}
       onClick={()=>show("default-"+kind)} aria-label={defaultTitle[kind]}>
       {defaultPicture(kind)}<span className="rq-item-label">{defaultTitle[kind]}</span>
       <span className="rq-ticket">{isDefault(kind)&&<Mark name="check"/>}{defaultTitle[kind]}</span>
     </button>}
     {items.map(item=>{
       const {p,title,owned}=item;
       const active=badge(item);
       const price=owned?(active||t("Owned","已拥有","เป็นเจ้าของ")):p.price.toLocaleString(locale);
       return <button key={p.id} data-product={p.id} data-active={!!active&&kind!=="art"} data-short={!owned&&view.balance<p.price}
         className="rq-open" onClick={()=>show(p.id)} aria-label={title+" · "+price}>
         {picture(item)}
         {p.tier&&<span className="rq-edition" data-tier={p.tier}>{item.card?.card_type===1?p.set+" · ":""}{edition(item)}</span>}
         {!ownedOnly&&backs&&<span className="rq-edition">{t("Direct redemption","指定直兑","แลกโดยตรง")}</span>}
         <span className="rq-ticket">{owned?(active&&<Mark name="check"/>):<Coin/>}{price}</span>
         <span className="rq-item-label">{title}{item.card?.card_type===1&&<small>{p.id}</small>}</span>
       </button>;
     })}
     {cards}
    </div>;
   };
   return <section className="rq-shelf" ref={kind===initial?target:undefined} key={kind} data-shelf={kind} aria-label={types[kind]}>
    <header><h2>{types[kind]}</h2></header>
    {row(false)}
    {kind==="art"&&row(true)}
    {ownedOnly&&backs&&last>0&&<nav className="rq-back-pages" aria-label={types.pair}>
      <button disabled={activePage===0} onClick={()=>turnBackPage(activePage-1)}>{t("Previous","上一页","ก่อนหน้า")}</button>
      <span>{activePage+1} / {last+1}</span>
      <button disabled={activePage===last} onClick={()=>turnBackPage(activePage+1)}>{t("Next","下一页","ถัดไป")}</button>
    </nav>}
    {!list.length&&kind==="art"&&<div className="rq-vacant">
     {ownedOnly?<Link to={"/rewards?tab=store&kind="+kind}>{t("Visit shop","前往兑换","ไปที่ร้านค้า")} · {types[kind]} <Mark name="play"/></Link>:
      t("Nothing here yet.","暂无可兑换物品","ยังไม่มีรายการ")}
    </div>}
   </section>;
 }
 return <section className="rq-shop" data-deck={!!deck}>
  {ownedOnly&&<div className="rq-loadout">
   {!deck&&<div>
    {portrait?<img className="rq-portrait" src={portrait} alt=""/>:<strong className="rq-portrait">{user?.nickname?.charAt(0).toUpperCase()||"?"}</strong>}
    <span>{types.avatar}<b>{products.find(x=>x.p.id===effective.avatar)?.title??original}</b></span>
   </div>}
   {(["main","rush"] as const).map(k=><div key={k}>
    <img src={back(effective[k],k)??defaultBack(k)} alt=""/>
    <span>{slots[k]}<b>{products.find(x=>x.p.id===effective[k])?.title??original}</b></span>
   </div>)}
   {!deck&&<div><Mark name="check"/><span>{t("Unlocked art","已解锁异画","ภาพที่ปลดล็อก")}<b>{products.filter(i=>i.p.kind==="art").length}</b></span></div>}
  </div>}
  {deck&&<p className="rq-deck-name">{t("For this deck name only: ","仅此卡组（按名称保存）：","เฉพาะชื่อเด็คนี้: ")}{deck}</p>}
  {!ownedOnly&&<div className="rq-week"><strong>{t("Weekly selection","本周精选","รายการประจำสัปดาห์")}</strong>
   {t("Monday 00:00 UTC+8","每周一 00:00（北京时间）换货","จันทร์ 00:00 UTC+8")} · {Math.floor(hours/24)}{t("d ","天 ","วัน ")}{hours%24}{t("h","小时","ชม.")}</div>}
  <div className="rq-counter" data-weekly={!ownedOnly}>
    {!deck&&shelf("art")}
    {!deck&&shelf("avatar")}
    {shelf("pair")}
  </div>
  <p className="rq-caption">{deck?t("Changes apply next game","卡背从下一局生效","มีผลเกมถัดไป"):t("Choose art in the deck builder. Equip avatars and card backs here.","异画在组卡器中选择，头像和卡背在此装备。","เลือกภาพในตัวจัดเด็ค สวมใส่อวตารและหลังการ์ดที่นี่")}</p>
  {defaultSlot&&<RewardDialog title={defaultTitle[defaultSlot]} close={()=>show(undefined)}>
    {defaultPicture(defaultSlot)}
    <footer className="rq-actions">
     {(defaultSlot==="avatar"?["avatar"]:["pair","main","rush"]).map(slot=>{
       const active=isDefault(slot);
       return <button type="button" key={slot} className="rq-primary" aria-pressed={active} disabled={disabled||active}
         onClick={()=>equip(slot,slot==="avatar"||deck?"default":"")}>
         {active&&<Mark name="check"/>}{slots[slot]??defaultTitle.avatar}{active?t(" Equipped"," 已装备"," ใช้อยู่"):t(" Equip"," 使用"," ใช้")}
       </button>;
     })}
     {defaultSlot==="avatar"&&user?.avatar_url&&<button type="button" disabled={disabled||!picked.avatar} onClick={()=>equip("avatar","")}>
       {t("Use uploaded avatar","使用我上传的头像","ใช้อวตารที่อัปโหลด")}
     </button>}
     {defaultSlot==="pair"&&deck&&<button type="button" disabled={disabled||(!picked.main&&!picked.rush)} onClick={()=>equip("pair","")}>{follow}</button>}
    </footer>
  </RewardDialog>}
  {pack&&<RewardDialog title={titles[pack.id]} close={()=>show(undefined)}>
    {packFace(pack)}
    <div className="rq-copy">
     <h3>{pack.id==="rush-pack"?t("3 new Rush prints","获得 3 种未拥有的冲击卡异画","รับการ์ดรัชใหม่ 3 แบบ"):pack.kind==="art"?t("3 new character prints","获得 3 种未拥有的角色卡异画","รับภาพตัวละครใหม่ 3 แบบ"):pack.kind==="pair"?t("1 new card-back pair","获得 1 对未拥有的卡背","รับหลังการ์ดใหม่ 1 คู่"):t("1 new avatar","获得 1 个未拥有的头像","รับอวตารใหม่ 1 รูป")}</h3>
     <p>{t("Equal chance per unowned item across the full pool. No duplicates.","从全部未拥有款式中等概率抽取，不限本周直兑，不重复。","สุ่มเท่ากันจากทั้งหมดที่ยังไม่มี ไม่ซ้ำ")}</p>
     <div className="rq-line">{t("Points","积分余额","คะแนน")}<b>{view.balance}{view.balance>=pack.price&&" → "+(view.balance-pack.price)}</b></div>
    </div>
    <footer className="rq-actions">
     <button onClick={()=>show(undefined)}>{t("Cancel","取消","ยกเลิก")}</button>
     <button className="rq-primary" disabled={disabled||pack.left<pack.count||view.balance<pack.price} onClick={()=>buy(pack)}>
       {view.balance<pack.price?t("Need ","还差 ","ขาด ")+(pack.price-view.balance):t("Redeem & open","兑换并开启","แลกและเปิด")} · {pack.price}
     </button>
    </footer>
  </RewardDialog>}
  {receipt&&got.length>0&&<PackOpening key={receipt.order} id={receipt.id} title={titles[receipt.id]} close={()=>setReceipt(undefined)}
    items={got.map(item=>({id:item.p.id,tier:item.p.tier,label:edition(item),name:item.card?.card_type===2?rushTitle:item.title,face:picture(item,true)}))}>
      {got[0].p.kind!=="art"?<button className="rq-primary" disabled={disabled} onClick={()=>{equip(got[0].p.kind,got[0].p.id);setReceipt(undefined);}}>{t("Equip","立即装备","สวมใส่")}</button>:
       <Link className="rq-build" to="/builder" state={{rush:receipt.id==="rush-pack"}}>{t("Choose in deck builder","前往组卡器选图","เลือกในตัวจัดเด็ค")}</Link>}
  </PackOpening>}
  {current&&<RewardDialog title={current.owned?t("Preview","外观预览","ดูตัวอย่าง"):t("Redeem","兑换外观","แลกของรางวัล")} close={()=>show(undefined)}>
    {picture(current,true)}
    <div className="rq-copy">
     <h3>{current.title}{current.card?.card_type!==2&&" "+edition(current)}</h3>
     {current.card?.card_type===1&&<p>{current.p.id} · {t("Applies to","适用编号","ใช้กับ")} {current.p.numbers.join(" / ")}</p>}
     {current.card?.card_type===2?<p>{t("Select this Rush print in the deck builder to use all 9 copies.","在组卡器的「冲击卡」栏选择此异画，整组 9 张一起使用。","เลือกการ์ดรัชนี้ในตัวจัดเด็คเพื่อใช้ทั้ง 9 ใบ")}</p>:current.p.kind==="art"?<p>{t("Choose this art in the deck builder. Each deck saves its own selection.","在组卡器的「当前构筑」中选择异画，随卡组保存。","เลือกภาพในตัวจัดเด็ค บันทึกแยกตามเด็ค")}</p>:current.owned&&<p>{deck?deck+" · ":""}{t("Changes apply next game","换装从下一局生效","มีผลเกมถัดไป")}</p>}
     {!current.owned&&<>
       <div className="rq-line"><span>{t("Cost","消耗积分","ราคา")}</span><span className="rq-value"><Coin/>{current.p.price}</span></div>
       <div className="rq-line">{t("Balance","积分余额","คงเหลือ")}<b>{view.balance.toLocaleString(locale)}{view.balance>=current.p.price&&" → "+(view.balance-current.p.price).toLocaleString(locale)}</b></div>
       <p>{t("Preview only · Resets on restart","仅限体验服，重启预览后重置。","ทดลองเท่านั้น · รีเซ็ตเมื่อเริ่มใหม่")}</p>
     </>}
    </div>
    <footer className="rq-actions">{actions(current)}</footer>
  </RewardDialog>}
 </section>;
}
