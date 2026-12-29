import type { Deck } from "@hero-rush/game-core/card";
import type { DeckRow } from "../../types/database";
import type { DeckPrintEntry } from "./deckPrints";

export function latestVersions<T extends DeckRow>(rows:readonly T[]) {
  const latest=new Map<string,T>();
  for(const row of rows){
    const prior=latest.get(row.series_id);
    if(!prior || prior.revision<row.revision) latest.set(row.series_id,row);
  }
  return [...latest.values()];
}

export function versionDiff(older:Deck,newer:Deck) {
  const changes:string[]=[];
  for(const zone of ["main_deck","rush_deck"] as const){
    const delta=new Map<string,number>();
    for(const [index,deck] of [older,newer].entries()){
      for(const entry of (deck[zone]??[]) as DeckPrintEntry[]){
        const key=entry.printId||entry.card_no;
        delta.set(key,(delta.get(key)??0)+(index===0?-1:1)*entry.count);
      }
    }
    for(const [key,count] of delta) if(count)
      changes.push((zone==="main_deck"?"主":"冲击")+" "+key+" "+(count>0?"+":"")+count);
  }
  return changes;
}
