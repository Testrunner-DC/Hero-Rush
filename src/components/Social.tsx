import {useState,useEffect,useRef} from "react";
import {useNavigate} from "react-router-dom";
import {useAuth} from "../hooks/useAuth";
import {social,type Inbox,type Intent} from "../services/social";

import {avatar} from "../utils/outfit";
export function Unread({actor}:{actor:string}){
 const [count,set]=useState(0);
 useEffect(()=>{
  let active=true;
  async function poll(){
    try{const r=await social(actor,{action:"ping"}); if(active)set(r.count??0);}catch{/* retain until reconnect */}
  }
  void poll(); const timer=setInterval(poll,20000);
  return ()=>{active=false;clearInterval(timer);};
 },[actor]);
 return count>0?<strong className="ml-1 rounded-full bg-red-600 px-1.5 text-white">{count}</strong>:null;
}

export default function Social({game,room}:{game?:string;room?:string}){
 const {session}=useAuth();
 const [open,toggle]=useState(false);
 if(!session)return null;
 return <details onToggle={e=>toggle(e.currentTarget.open)} className={game?"absolute top-2 right-24 z-[80] rounded-md bg-white p-1 text-xs shadow":"max-h-[48vh] shrink-0 overflow-auto bg-white p-2 text-sm"}>
   <summary className="cursor-pointer font-semibold">{game?"局内消息":room?"邀请好友":"在线好友与约战"}</summary>
   {open&&<InboxPanel actor={session.user.id} game={game} room={room} key={session.user.id+(game??"")}/>}
 </details>;
}

function InboxPanel({actor,game,room}:{actor:string;game?:string;room?:string}){
 const [data,set]=useState<Inbox>({links:[],messages:[]});
 const [peer,choose]=useState("");
 const [body,edit]=useState("");
 const [name,rename]=useState("");
 const [info,show]=useState("");
 const [busy,lock]=useState(false);
 const navigate=useNavigate();
 const seq=useRef(0);
 const sending=useRef(false);
 const retry=useRef<{body:string;peer:string;key:string}|null>(null);
 useEffect(()=>{
  async function refresh(){
    if(sending.current)return;
    const n=++seq.current;
    try{const r=await social(actor,{action:"list",game});if(n===seq.current)set(r);}
    catch{if(seq.current===n)show(game?"仅支持已登录的双方玩家":"暂时无法连接，正在重试");}
  }
  void refresh();const timer=setInterval(refresh,game?4000:10000);
  return ()=>{clearInterval(timer);seq.current++;};
 },[actor,game]);
 async function send(intent:Intent){
  if(sending.current)return;
  const n=++seq.current;
  sending.current=true;lock(true);show("");
  try{
   const r=await social(actor,{...intent,game});
   if(n!==seq.current)return;
   set(r);
   if(intent.action==="accept"){
     if(r.code)navigate("/battle#room="+r.code);
     else show("邀请已失效或已处理");
   }
   if(intent.action==="request"){rename("");show("申请已处理");}
   if(intent.action==="invite")show("已发送邀请，5 分钟内有效");
   if(intent.action==="send"){edit("");retry.current=null;}
  }catch{if(n===seq.current)show("操作失败，请核对好友、对局状态或稍后重试");}
  finally{sending.current=false;lock(false);}
 }
 const btn="rounded border px-2 py-1 hover:text-red-700";
 const messages=data.messages.filter(m=>game||!peer||m.sender===peer||m.recipient===peer);
 const unread=messages.slice().reverse().find(m=>!m.seen && m.recipient===actor&&!m.invite);
 return <fieldset disabled={busy} className="grid max-h-[40vh] min-w-0 gap-2 overflow-auto p-2 text-left text-stone-800">
   {!game&&!room&&<form className="flex gap-1" onSubmit={e=>{e.preventDefault();void send({action:"request",body:name.trim()});}}>
    <input className="min-w-0 border px-2" required placeholder="准确昵称或用户 ID" value={name} onChange={e=>rename(e.target.value)}/>
    <button className={btn}>申请好友</button></form>}
   {!game&&data.links.filter(l=>!room||l.state==="friends").map(l=><div className="flex flex-wrap items-center gap-2" key={l.id}>
     <img alt="" src={avatar(l.avatar,l.id)} className="size-6 rounded-full"/><b>{l.name||l.id}</b>
     {l.state==="friends"&&<>{l.online?"在线":"离线"} · 交战 {l.played} 次
      {room?<button className={btn} onClick={()=>send({action:"invite",peer:l.id,key:crypto.randomUUID(),body:room})}>邀请入房</button>
      :<button className={btn} onClick={()=>{choose(peer===l.id?"":l.id);edit("");}}>{peer===l.id?"查看全部":"私聊"}</button>}</>}
     {l.state==="pending"&&<><button className={btn} onClick={()=>send({action:"approve",peer:l.id})}>同意</button>
       <button className={btn} onClick={()=>send({action:"reject",peer:l.id})}>拒绝</button></>}
     {l.state==="outgoing"&&"等待同意"}
     {!room&&<button className={btn} onClick={()=>{choose("");void send({action:l.state==="blocked"?"unblock":"block",peer:l.id});}}>{l.state==="blocked"?"解除屏蔽":"屏蔽"}</button>}
   </div>)}
   {room&&data.links.every(l=>l.state!=="friends")&&"先在聊天页添加好友"}
   {!room&&<div className="max-h-44 overflow-auto break-all" role="log">{messages.map(m=><div className="py-1" key={m.sender+m.key}>
    <img alt="" src={avatar(m.avatar,m.sender)} className="inline-block mr-2 size-7 rounded-full"/>
    {m.sender===actor?"我":game?"对手":data.links.find(l=>l.id===m.sender)?.name}：{m.body}
    {m.invite&&<>约战 · {{open:"待接受",accepted:"已接受",declined:"已拒绝",expired:"已过期"}[m.invite]}
     {m.invite==="open"&&m.recipient===actor&&<>
      <button className={btn} onClick={()=>send({action:"accept",peer:m.sender,key:m.key})}>接受</button>
      <button className={btn} onClick={()=>send({action:"decline",peer:m.sender,key:m.key})}>拒绝</button></>}</>}
   </div>)}</div>}
   {(game||data.links.some(l=>l.id===peer&&l.state==="friends"))&&<form className="flex flex-wrap gap-1" onSubmit={e=>{
     e.preventDefault();if(!body.trim())return;
     if(retry.current?.body!==body||retry.current?.peer!==peer)retry.current={body,peer,key:crypto.randomUUID()};
     void send({action:"send",...retry.current,peer:peer||undefined});
   }}>
    <input required maxLength={300} disabled={busy} className="min-w-0 border px-1" value={body} placeholder={game?"发给对手":"私聊"} onChange={e=>edit(e.target.value)}/>
    <button className={btn}>发送</button>
    {unread&&<button type="button" className={btn} onClick={()=>send({action:"read",peer:unread.sender,key:unread.key})}>标为已读</button>}
    {game&&<button type="button" className={btn} onClick={()=>send({action:"block"})}>屏蔽对手</button>}
   </form>}
   <span role="status">{info}</span>
 </fieldset>;
}
