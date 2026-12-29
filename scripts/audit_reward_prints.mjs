// Local, read-only shortlist. Never publish art based on a file hash alone.
import {readFile,stat} from "node:fs/promises";
import {createServer} from "vite";
const load=async path=>JSON.parse((await readFile(new URL(path,import.meta.url),"utf8")).replace(/^\uFEFF/,""));
export async function auditRewardPrints(){
const {cards}=await load("../public/cards.json");
const refs=await load("../contracts/print-references.v1.json");
const manifest=await load("../../assets/current/card-assets.manifest.json");
async function intact(variants,bytes){
  for(const tier of ["thumbWebp","boardWebp","detailWebp"]){
    const path=variants?.[tier];
    if(!/^objects\/[0-9a-f]{2}\/[0-9a-f]{64}\/[\w-]+\.webp$/.test(path??""))return false;
    const info=await stat(new URL("../../assets/store/"+path,import.meta.url)).catch(()=>null);
    if(!info?.isFile()||!info.size||info.size!==bytes?.[tier])return false;
  }
  return true;
}
const vite=await createServer({configFile:false,appType:"custom",server:{middlewareMode:true,hmr:false,watch:null},
  optimizeDeps:{noDiscovery:true},cacheDir:".tmp/reward-audit"});
try{
  const {cardTextFor}=await vite.ssrLoadModule("/src/i18n/cardText.ts");
  const {faceLanguageFor}=await vite.ssrLoadModule("/src/lib/cardAssets.ts");
  const {identity,missingLocales}=await vite.ssrLoadModule("/server/src/rewards/identity.ts");
  const groups=Map.groupBy(cards,identity);
  const numbers=Map.groupBy(cards,c=>c.card_no);
  const free=new Set([...numbers.values()].map(g=>g.sort((a,b)=>a.rarity-b.rarity||a.id.localeCompare(b.id))[0].id));
  const candidates=[],excluded=[];
  const hashes=new Set();
  const fields=["card_type","cost","attribute","pp_value","dp_value","power","r","signal_color","feature","abilityKinds"];
  const images=c=>{const f=manifest.cards[c.id];return [f?.contentHash,f?.localizedMetadata?.en?.contentHash,f?.localizedMetadata?.zh?.contentHash].filter(Boolean)};
  for(const c of cards)if(free.has(c.id))for(const h of images(c))hashes.add(h);
  for(const group of groups.values()){
    const bases=group.filter(c=>free.has(c.id));
    for(const print of group){
      if(free.has(print.id))continue;
      const face=manifest.cards[print.id];
      const issues=missingLocales(print,face,refs[print.id],faceLanguageFor,cardTextFor);
      for(const lang of ["zh","en"]){
        const primary=(face?.primaryLanguage??"zh")===lang;
        const ok=await intact(primary?face?.variants:face?.localized?.[lang],
          primary?face?.bytes:face?.localizedMetadata?.[lang]?.bytes);
        if(!ok)for(const locale of ["zh","en","th"]){
          if(faceLanguageFor(locale)===lang&&!issues.includes(locale))issues.push(locale);
        }
      }
      if(!bases.length||group.some(c=>fields.some(k=>c[k]!==print[k])))issues.push("rulesReview");
      if(images(print).some(h=>hashes.has(h)))issues.push("sameImage");
      if(issues.length)excluded.push({id:print.id,issues});
      else{
        for(const h of images(print))hashes.add(h);
        candidates.push({id:print.id,bases:bases.map(c=>c.id),name:print.name,rarity:print.rarity_code});
      }
    }
  }
  return {review:candidates,blocked:excluded,assetVersion:manifest.assetVersion,prints:cards.length,numbers:numbers.size,
    identities:groups.size,extra:cards.length-free.size,candidates:candidates.length,excluded:excluded.length,
    reasons:Object.fromEntries(["zh","en","th","sameImage","rulesReview"].map(k=>[k,excluded.filter(p=>p.issues.includes(k)).length])),
    byRarity:candidates.reduce((a,p)=>({...a,[p.rarity]:(a[p.rarity]??0)+1}),{}),
  };
}finally{await vite.close()}
}
if(process.argv[1]?.replaceAll("\\","/").endsWith("/audit_reward_prints.mjs")){
  const {review,blocked,...summary}=await auditRewardPrints();
  console.log(JSON.stringify({...summary,...(process.argv.includes("--list")?{review,blocked}:{sample:review.slice(0,2)})},null,2));
}
