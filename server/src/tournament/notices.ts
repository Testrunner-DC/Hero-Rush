import type {TournamentNotice} from "@hero-rush/protocol";
import type {EventDoc} from "./event.js";

type Table=EventDoc["tables"][number];

// Stable log positions survive refreshes and simultaneous updates from other tables.
// Never project judge notes, deck snapshots, account IDs or unrelated tables.
export function personalNotices(doc:EventDoc,actor:string,
  waitingSince:(no:number,opponent:string)=>number|undefined){
  const result:TournamentNotice[]=[];
  const player=doc.players.find(p=>p.id===actor);
  if(!player)return result;
  const own=doc.tables.filter(t=>t.players.includes(actor));
  let round=0;
  for(const [index,log] of doc.log.entries()){
    const table=own.find(t=>t.no===log.no);
    function add(kind:TournamentNotice["kind"],target?:Table,place?:number){
      const other=target?.players.find(id=>id!==actor);
      result.push({
        id:doc.id+":"+index+":"+kind,eventId:doc.id,title:doc.title,at:log.at,kind,read:false,
        round:target?.round,table:target?.no,opponent:doc.players.find(p=>p.id===other)?.name,place,
      });
    }
    if(log.action==="next"){
      round++;
      const pair=own.find(t=>t.round===round);
      if(pair){
        add(pair.players.length===1?"bye":"pairing",pair);
        const other=pair.players.find(id=>id!==actor);
        if(other&&round===doc.round&&!pair.match&&!pair.winner&&!pair.appeal){
          const at=waitingSince(pair.no,other);
          if(at)result.push({...result[result.length-1],at,id:doc.id+":"+index+":waiting",kind:"waiting"});
        }
      }
      else if(round===1&&!player.ready&&!player.drop)add("missed");
    }
    if(log.action==="join"&&log.by===actor&&doc.phase==="open"&&!player.ready&&!player.drop)add("checkIn");
    if(log.action==="check"&&log.by===actor)add("ready");
    if(log.action==="drop"){
      if(log.by===actor){add("withdrawn");break;}
      const pair=own.find(t=>t.round===round&&t.players.includes(log.by)&&t.winner===actor&&!t.match&&!t.note);
      if(pair)add("opponentLeft",pair);
    }
    if(table){
      if(log.action==="startTable")add("started",table);
      if(log.action==="pause")add("paused",table);
      if(log.action==="resume")add("resumed",table);
      if(log.action==="appeal")add("appeal",table);
      if(log.action==="rule")add("ruling",table);
      if(log.action==="result")add("result",table);
      if(log.action==="review")add("review",table);
    }
    if(log.action==="close"&&player.ready)add("closed",undefined,doc.awards.findIndex(a=>a.player===actor)+1||undefined);
  }
  return result.reverse();
}
