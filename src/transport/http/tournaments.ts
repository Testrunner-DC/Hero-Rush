import type {PublicBoardV2} from "@hero-rush/protocol";
import {accessRequest} from "./adminApi";
import {battleV2HttpOrigin} from "./battleV2Http";
export type Competition={
 id:string;version:number;title:string;format:string;round:number;phase:string;broadcast:boolean;
 players:{id:string;name:string;drop:boolean;ready:boolean;locked?:{deck:string[];rushDeck:string[]}}[];
 standings:{id:string;score:number;tie:number;drop:boolean}[];
 tables:{no:number;round:number;players:string[];winner?:string;linked:boolean;match?:string;paused?:boolean;appeal?:string;note?:string;confirmed:string[]}[];
 awards:{id:string;title:string;player:string}[];log?:{at:number;by:string;action:string;no?:number;note?:string}[];
};
export type Result={me:string;events:Competition[];frame?:{at:number;board:PublicBoardV2;cast:string}|null};
export async function eventsRequest(body:object,token?:string):Promise<Result>{
 if(!token)return accessRequest<Result>("tournaments",body);
 const response=await fetch(battleV2HttpOrigin()+"/api/tournaments",{method:"POST",redirect:"error",
  headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(body)});
 const data=await response.json();
 if(!response.ok)throw Error(data.error??"赛事服务异常");
 return data;
}
