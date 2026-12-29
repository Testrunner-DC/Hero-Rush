import type {Card} from "@hero-rush/game-core";
type Identity=Pick<Card,"name"|"effect">;

// Compare canonical rules text, never client translations or card numbers.
export function identity(c:Identity){
  return JSON.stringify([c.name.trim().normalize("NFC"),(c.effect??"").trim().normalize("NFC")]);
}
type Locale="zh"|"en"|"th";
type Face="zh"|"en";
type Images={thumbWebp?:string;boardWebp?:string;detailWebp?:string};
type Asset={cardNo:string;contentHash?:string;primaryLanguage?:Face;variants?:Images;localized?:Partial<Record<Face,Images>>};
export function missingLocales(card:Card,asset:Asset|undefined,refs:Partial<Record<Face,string>>|undefined,
  language:(l:Locale)=>Face,text:(l:Locale,c:Card)=>{name:string;effect:string;language:string}){
  return (["zh","en","th"] as const).filter(locale=>{
    const face=language(locale);
    const img=(asset?.primaryLanguage??"zh")===face?asset?.variants:asset?.localized?.[face];
    if(!asset?.contentHash||asset.cardNo!==card.card_no||!refs?.[face]||!img?.thumbWebp||!img.boardWebp||!img.detailWebp)return true;
    try{
      const t=text(locale,card);
      return t.language!==locale||!t.name.trim()||!!card.abilityKinds&&!t.effect.trim();
    }catch{return true;}
  });
}
