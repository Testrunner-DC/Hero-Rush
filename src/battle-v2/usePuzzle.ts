import {useEffect,useRef,useState} from "react";
import type {useSandboxBattleV2} from "../hooks/useSandboxBattleV2";
import {puzzles,solved} from "./puzzles";

export function puzzleProgress(account:string,id:string,mark=false){
  try{
    const key="hra:lesson:1:"+account+":"+id;
    if(mark)localStorage.setItem(key,"1");
    const value=localStorage.getItem(key);
    if(value===null && import.meta.env.DEV && import.meta.env.VITE_LOCAL_ACCOUNT &&
        location.origin==="http://127.0.0.1:5177") return id==="opening" || id==="call";
    return value==="1";
  }catch{return false;}
}

export function usePuzzle(id:string|undefined,sandbox:ReturnType<typeof useSandboxBattleV2>,account:string){
  const puzzle=puzzles.find(p=>p.id===id);
  const state=useRef({match:"",next:0,rev:-1});
  const [done,setDone]=useState(false);
  const [loading,setup]=useState(!!puzzle?.setup.length);
  const [saved,save]=useState(false);
  useEffect(()=>{
    const {view,status,submitting,lastError,logs,submitPayload}=sandbox;
    if(!puzzle || !view || status!=="ready" || submitting || lastError)return;
    if(state.current.match!==view.matchId){
      state.current={match:view.matchId,next:0,rev:-1};
      setDone(false);setup(!!puzzle.setup.length);
    }
    const current=state.current;
    if(current.rev===view.revision)return;
    const next=puzzle.setup[current.next];
    if(next){
      if(submitPayload(next,"准备教学局面")){
        current.rev=view.revision;
        current.next++;
      }
      return;
    }
    setup(false);
    const events=logs[logs.length-1]?.events??[];
    if(solved(puzzle,events,view.players[0].field.vanguard[0]?.instanceId) && (puzzle.id!=="breach" || view.winner===0)){
      setDone(true);
      save(puzzleProgress(account,puzzle.id,true));
    }
  },[sandbox,puzzle,account]);
  return {puzzle,done,saved,loading};
}
