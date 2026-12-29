import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
const [pw,chrome,mode]=process.argv.slice(2);
const {chromium}=createRequire(import.meta.url)(pw??"playwright");
const read=path=>JSON.parse(readFileSync(path,"utf8").replace(/^\uFEFF/,""));
const {cards}=read("public/cards.json");
const manifest=read("../assets/current/card-assets.manifest.json");
// Coordinates are measured on a card rendered 126px wide, from its top left.
const origin=id=>"data:image/webp;base64,"+readFileSync(resolve("../assets/store",manifest.cards[id].variants.boardWebp)).toString("base64");
const browser=await chromium.launch({headless:true,executablePath:chrome});
try{
 const page=await browser.newPage({viewport:{width:1260,height:1000}});
 const data=read("server/src/rewards/portraits.json");
 const tiles=data.map(([id,x,y,size])=>'<div><img src="'+origin(id)+'" style="left:'+(-x*100/size)+'%;top:'+(-y*100/size)+'%;width:'+(12600/size)+'%"></div>');
 await page.setViewportSize({width:1920,height:1344});
 await page.setContent('<style>body{margin:0;display:grid;grid-template-columns:repeat(10,192px)}div{width:192px;height:192px;position:relative;overflow:hidden}img{position:absolute}</style>'+tiles.join(""));
 await page.evaluate(()=>Promise.all([...document.images].map(img=>img.decode())));
 if(mode==="publish"){
  for(const [i,[id]] of data.entries())await page.locator("div").nth(i).screenshot({path:"public/assets/outfits/portrait-"+id+".jpg",quality:91});
 }
 const grid=data.map(([id],i)=>{
  const c=cards.find(c=>c.id===id);
  const photo=readFileSync("public/assets/outfits/portrait-"+id+".jpg").toString("base64");
  return '<div class="'+(i>=50?"rare":"")+'"><img src="data:image/jpeg;base64,'+photo+'">'+c.name.split("」").at(-1)+'</div>';
 });
 await page.setContent('<style>body{margin:0;display:grid;grid-template-columns:repeat(10,120px);background:#131925;color:#fff;font:13px sans-serif;text-align:center}div{height:130px}img{display:block;width:90px;height:90px;border:2px solid #7d97bb;border-radius:50%;margin:8px auto 5px}.rare{background:#2c1e2d;color:#ffd679}.rare img{border-color:#ebb74c}</style>'+grid.join(""));
 await page.evaluate(()=>Promise.all([...document.images].map(img=>img.decode())));
 await page.setViewportSize({width:1200,height:910});
 await page.screenshot({path:"../temp/portraits.png"});
}finally{await browser.close()}
