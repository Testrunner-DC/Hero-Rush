import {canUseRush, isStarterRush} from "@hero-rush/game-core/client";
import type {Card} from "@hero-rush/game-core/card";
import {filterCardGroups, type FilterState} from "../cards/cardFilters";
import {simplifiedChineseSetDates as dates} from "../cards/simplifiedChineseSetDates";
import type {CardVariantAccess, CardVariantGroup} from "../../utils/cardVariants";

type PoolGroup = CardVariantGroup & { artId:string; numbers:string[] };
type FilterArgs = Parameters<typeof filterCardGroups>;

function firstRelease(a:Card,b:Card) {
  return (dates[a.package_short] ?? "9999").localeCompare(dates[b.package_short] ?? "9999")
    || a.rarity-b.rarity || a.id.localeCompare(b.id,"en");
}

// Collapse reprints only in the builder. Keep the original numbers for quantity
// controls so editing a saved deck never silently replaces a later printing.
export function builderPool(cards:readonly Card[], filters:FilterState, locale:FilterArgs[2], text:FilterArgs[3], access:CardVariantAccess) {
  const groups=filterCardGroups(cards,filters,locale,text);
  const result:PoolGroup[]=[];
  const first=new Map<string,PoolGroup>();
  const owned=new Set(access.shop?.owned);
  for(const {cardNo,variants} of groups){
    if(variants[0].card_type===2){
      for(const card of variants){
        if(canUseRush(card,access.canUsePremiumVariants,access.shop?.owned))
          result.push({cardNo,variants:[card],lowest:card,artId:isStarterRush(card)?"":card.id,numbers:[cardNo]});
      }
      continue;
    }
    const ordinary=variants.filter(card=>!owned.has(card.id));
    if(ordinary.length){
      const lowest=ordinary[0];
      const group={cardNo,variants:ordinary,lowest,artId:"",numbers:[cardNo]};
      result.push(group);
      // Standalone illustrated editions (e.g. CR and ER) keep their own slot.
      if(filters.filterPackage==="all" && lowest.rarity<10){
        const prior=first.get(lowest.name);
        if(!prior)first.set(lowest.name,group);
        else if(firstRelease(lowest,prior.lowest)<0){
          group.numbers.push(...prior.numbers);
          first.set(lowest.name,group);
        }else prior.numbers.push(cardNo);
      }
    }
    for(const card of variants.filter(card=>owned.has(card.id))){
      const art=access.shop?.catalog.find(p=>p.kind==="art"&&p.id===card.id);
      result.push({cardNo,variants:[card],lowest:card,artId:card.id,numbers:art?.numbers??[cardNo]});
    }
  }
  return result.filter(group=>group.artId || group.lowest.rarity>=10 || !first.has(group.lowest.name) || first.get(group.lowest.name)===group);
}
