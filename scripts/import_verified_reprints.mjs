// Run from the project root. Read only the manager-supplied archive, never request images.
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import assert from "node:assert/strict";
import { newFaces, newColors, newTraits, reviewedPrints } from "./expansion_faces.mjs";

const folder = "../downloads/en-official-20261227";
const json = file => JSON.parse(readFileSync(file, "utf8"));
const archive = json(join(folder, "manifest.json")).images;
const db = json("public/cards.json");
const aliases = {};
const base = db.cards.filter(c => !c.archiveFace);
const next = [];
const names = { LP01: "LP01 轻量包", CB01: "CB01 命运交汇", BP02: "BP02 末日", EB01: "EB01 赛事包", SD05: "SD05 灵魂", SD06: "SD06 力量" };
const rank = { ...db.rarities, 14: { code: "CR", cn: "CR", color: "#8377BF" }, 15: { code: "ER", cn: "赛事稀有", color: "#A78543" } };
const rarity = code => Number(Object.keys(rank).find(i => rank[i].code === code));
const rows = no => archive.filter(c => c.card_no === no).sort((a,b) => rarity(a.rarity)-rarity(b.rarity));
const formatted = (code,n) => code + "-" + String(n).padStart(3,"0");
const norm = s => s.normalize("NFKC").replace(/\s/g,"");
const exceptions = {
  "EB01-011": "COUNTER without reminder text",
  "CB01-005": "BLOCK with brackets",
  "LP01-002": "attached card wording",
  "LP01-006": "verified English image says cards in BASE, CSV says characters",
  "LP01-039": "into vs onto BATTLE",
};
const digest = value => createHash("sha256").update(value).digest("hex");
names.PB02 = "PB02 推广包";
Object.assign(db.attributes, newColors);
Object.assign(db.feature_map, newTraits);

function insert(no, original) {
  const all = rows(no);
  assert(all.length, no);
  const face = all[0];
  if (reviewedPrints[no]) {
    const incoming = all.map(({name,feature,effect,level,attack_range,power,attribute,rarity,sha256}) =>
      [name,feature,effect,level,attack_range,power,attribute,rarity,sha256]);
    assert.equal(digest(JSON.stringify(incoming)),reviewedPrints[no],no+" review changed metadata");
  }
  const fresh = newFaces[no];
  let src = original ? base.find(c => c.card_no === original) ?? next.find(c => c.card_no === original) : base.find(c => c.card_type === 2);
  if (fresh) {
    const [name,feature,abilityKinds,effect] = fresh;
    const [color,attr] = Object.entries(db.attributes).find(([,a])=>a.en===face.attribute);
    assert.equal(face.card_type, "character");
    const traits = feature.split(",").map(k=>db.feature_map[k]);
    assert(traits.every(Boolean));
    src = {name,card_type:1,card_type_name:"角色卡",cost:+face.level,cost_name:"Lv"+face.level,
      attribute:+color,attribute_name:attr.name,attribute_color:attr.color,
      pp_value:+face.attack_range+1,dp_value:+face.power/500,power:face.power,r:+face.attack_range,
      signal_color:1,signal_color_text:"有信号色（与属性同色宝石）",feature,feature_text:traits.join("/"),effect,abilityKinds};
  }
  assert(src, no);
  if (original) {
    const from = rows(original)[0];
    for (const v of all) {
      for (const field of ["name","level","power","attack_range","attribute","card_type"]) assert.equal(v[field],from[field],no+" "+field);
      assert.equal(v.feature.replace("Mutants/", "Mutant/"),from.feature,no);
      if (!exceptions[no]) assert.equal(norm(v.effect),norm(from.effect),no);
    }
    aliases[no] = original;
  } else if (!fresh) {
    assert.equal(face.name,"RUSH POINT");
    assert(face.card_type==="impact" || /^SD0[56]-019$/.test(no));
    assert(/^-?$/.test(face.effect.trim()));
  }
  const id = face.file.split("/").pop().replace(/\.png$/,"");
  assert(id === no+"-"+face.rarity || id === no+"-"+face.rarity+"-v1");
  assert.equal(digest(readFileSync(join(folder,face.file))),face.sha256,id);
  const r = rarity(face.rarity);
  assert(r, id);
  next.push({...src,id,card_no:no,package:names[face.series],package_short:face.series,
    rarity:r,rarity_code:face.rarity,rarity_cn:rank[r].cn,rarity_color:rank[r].color,
    image_url:"", archiveFace:face.sha256});
}
for (let i=1;i<=72;i++) {
  // The printed duration on this one differs. Keep it out of the shared implementation.
  if (i!==56) insert(formatted("LP01",i),formatted("SD0"+Math.ceil(i/18),(i-1)%18+1));
}
for (const [i,no] of ["BP01-016","SD02-004","BP01-066","BP01-005"].entries()) insert(formatted("EB01",10+i),no);
for (const [i,no] of [27,26,25,43,23,42].entries()) insert(formatted("CB01",i+1),formatted("SP01",no));
for (const [series,start,end] of [["EB01",1,3],["LP01",73,105],["BP02",101,120],["SD05",19,19],["SD06",19,19]]) {
  for (let i=start;i<=end;i++) insert(formatted(series,i));
}
for (const no of Object.keys(newFaces)) insert(no);
insert("CB01-007","PB02-021");
// Both SP01-065 faces match EB01-014, despite the English directory copying SP01-064.
const echo = next.find(c => c.card_no === "EB01-014");
const echoes = base.filter(c => c.card_no === "SP01-065");
assert.deepEqual(echoes.map(c => c.rarity_code).sort(), ["GR", "MR"]);
for (const card of echoes) {
  for (const key of ["name", "cost", "attribute", "r", "feature"]) assert.equal(card[key], echo[key], key);
  assert.equal(Number(card.power), Number(echo.power));
  Object.assign(card, { effect: echo.effect, abilityKinds: echo.abilityKinds });
}
aliases["SP01-065"] = "EB01-014";
assert.equal(new Set(next.map(x=>x.card_no)).size,next.length);
assert(!base.some(c=>next.some(v=>v.card_no===c.card_no)));
db.cards=[...base,...next];
db.packages=[...new Set(db.cards.map(c=>c.package))].sort();
db.rarities=rank;
db.card_groups={};
for(const c of db.cards) (db.card_groups[c.card_no]??=[]).push(c.id);
db.total_cards=Object.keys(db.card_groups).length;
db.total_variants=db.cards.length;
const out=(name,value)=> {
  const text = JSON.stringify(value,null,2)+"\n";
  if(process.argv.includes("--write")) writeFileSync(name,text);
  else assert.equal(readFileSync(name,"utf8").trim(),text.trim(),name);
};
out("public/cards.json",db);
out("packages/game-core/src/v2/cards/reprints.json",aliases);
out("src/utils/expansionNumbers.json",Object.keys(newFaces).sort());
console.log("Verified",next.length,"new faces,",Object.keys(aliases).length,"shared implementations.");
