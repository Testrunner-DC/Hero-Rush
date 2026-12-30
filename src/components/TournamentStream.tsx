import {useEffect,useState} from "react";
import {useLocale} from "../i18n/locale";
import {eventsRequest,type Result} from "../transport/http/tournaments";
import PublicBoard from "./battle-v2/PublicBoardV2";

export default function TournamentStream({token,id,no,names}:{token?:string;id:string;no:number;names:string[]}){
 const {t}=useLocale();
 const [frame,set]=useState<Result["frame"]>();
 const [error,fail]=useState("");
 useEffect(()=>{
  let active=true;
  let timer=0;
  async function poll(){
   try{
    const result=await eventsRequest({action:"watch",id,no},token);
    if(active){set(result.frame);fail("");}
   }catch(e){if(active){set(null);fail((e as Error).message);}}
   if(active)timer=window.setTimeout(poll,3000);
  }
  void poll();return ()=>{active=false;clearTimeout(timer);};
 },[id,no,token]);
 return <div className="rounded bg-stone-900 p-3 text-white">{frame?<><p>{t("Delayed","延迟画面","ภาพย้อนหลัง")} · {new Date(frame.at).toLocaleTimeString()} · {frame.cast}</p><PublicBoard board={frame.board} names={names}/></>:error||t("Waiting for the first frame (30 s)","等待首个延迟画面（30 秒）","รอภาพแรก (30 วินาที)")}</div>;
}
