import {useEffect,useRef,useState} from "react";
import {eventsRequest,type Competition,type Result} from "../transport/http/tournaments";

export const tournamentChanged="hra:competition-updated";

export function useTournaments(token?:string,refreshActive=false,notification?:string){
 const [state,set]=useState<Result>();
 const [error,show]=useState("");
 const [busy,lock]=useState(false);
 const request=useRef(0);
 async function run(action:string,d?:Competition,extra:object={}){
  const n=++request.current;
  lock(true);show("");
  try{
   const result=await eventsRequest({action,id:d?.id,version:d?.version,...extra},token);
   if(n===request.current){
    set(result);
    if(action!=="list")window.dispatchEvent(new Event(tournamentChanged));
    return true;
   }
  }catch(e){if(n===request.current)show(e instanceof Error?e.message:"Error");}
  finally{if(n===request.current)lock(false);}
 }
 useEffect(()=>{
  void run("list");
  return ()=>{request.current++;};
 },[token,notification]);
 useEffect(()=>{
  if(!refreshActive||busy||!state||error)return;
  const handle=setInterval(()=>{
    if(!document.hidden)void run("list");
  },10000);
  return ()=>clearInterval(handle);
 },[refreshActive,busy,state,token,error]);
 return {state,error,busy,run};
}
