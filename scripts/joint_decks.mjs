// Partition each colour into groups of at most 25. Every pair of groups fits
// a two-colour main deck; verify the coverage independently from the grouping.
import assert from "node:assert/strict";
export function pairDecks(cards) {
  const unique = [...new Map(cards.filter(c=>c.card_type===1).map(c=>[c.card_no,c])).values()];
  const rush = cards.filter(c=>c.card_type===2);
  const blocks = [];
  for (const color of new Set(unique.map(c=>c.attribute))) {
    const pool = unique.filter(c=>c.attribute===color);
    for (let start=0; start<pool.length; start+=25) blocks.push(pool.slice(start,start+25));
  }
  const covered = new Set(), teams=[];
  for (let a=0; a<blocks.length; a++) for (let b=a+1; b<blocks.length; b++) {
    const main=[...blocks[a],...blocks[b]];
    const colors = new Set(main.map(c=>c.attribute));
    const order = [...unique.slice((a+b)*7),...unique.slice(0,(a+b)*7)];
    for (const c of order) {
      if (main.length===50) break;
      if (!colors.has(c.attribute) || main.includes(c)) continue;
      if (main.filter(d=>d.name===c.name).length<3) main.push(c);
    }
    assert.equal(main.length,50);
    assert.ok(new Set(main.map(c=>c.attribute)).size<=2);
    for(const c of main) {
      assert.ok(main.filter(d=>d.name===c.name).length<=3);
      for(const d of main) if(c.card_no<d.card_no) covered.add(c.card_no+"/"+d.card_no);
    }
    teams.push({name:"joint-"+a+"-"+b,mainDeck:main.map(c=>c.id),
      rushDeck:Array.from({length:9},(_,i)=>rush[(teams.length*9+i)%rush.length].id)});
  }
  assert.equal(covered.size,unique.length*(unique.length-1)/2);
  return { teams, totalPairs:covered.size };
}
