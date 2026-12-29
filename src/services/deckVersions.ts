import type { Deck } from "@hero-rush/game-core/card";
import { loadClient } from "../transport/supabase/access";
import { createPlatformCommandId, executePlatformCommandV1, stablePlatformCommandId } from "../transport/supabase/platformCommand";
import type { DeckRow } from "../types/database";
import { createDeck } from "./deckService";

export type DeckEvent = "like"|"track"|"view"|"copy";
export type VersionReport = {
  views:number; copies:number; likes:number; samples:number; wins:number|null;
  mine:DeckEvent[]; versions:{id:string;revision:number}[];
  groups:{opponent:string;n:number;wins:number}[];
};

export async function deckReport(id:string):Promise<VersionReport> {
  const {data,error}=await (await loadClient()).rpc("deck_report",{p_id:id});
  if(error || !data) throw Error("版本暂时无法读取");
  return data;
}

export async function recordDeckEvent(user:string,id:string,revision:number,event:DeckEvent,enabled=true){
  const commandId=event==="view"||event==="copy" ? await stablePlatformCommandId([user,id,event].join(":")) : createPlatformCommandId();
  const result=await executePlatformCommandV1({
    kind:"deck.engage",commandId,scope:"deck:"+id,expectedVersion:revision,
    payload:{deckId:id,event,enabled,actor:user}
  });
  if(result.error) throw result.error;
}

export async function saveVersion(owner:string, deck:Deck, parent:DeckRow|undefined, description:string){
  const cards=[...deck.main_deck,...(deck.rush_deck??[])];
  const title=deck.name.trim();
  if(!title || parent && parent.user_id!==owner) throw Error("Invalid owner or title");
  const payload={deckId:parent?.id,title,description,cardsJson:JSON.stringify(cards)};
  const commandId=await stablePlatformCommandId(JSON.stringify(["deck.version",owner,payload]));
  const result=parent
    ? await executePlatformCommandV1<DeckRow,typeof payload>({kind:"deck.revise",scope:"deck:"+parent.id,
      expectedVersion:parent.revision,commandId,payload})
    : await createDeck(owner,title,description,cards,false,commandId);
  if(result.error || !result.data) throw result.error ?? Error("No revision");
  return result.data;
}
