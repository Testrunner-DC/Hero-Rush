import {builderPool} from "../features/decks/builderPool";
import {DEFAULT_FILTERS} from "../features/cards/cardFilters";
import { getLocalDecks, saveDeckToLocal } from "../features/decks/localDecks";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CardDatabase, Deck } from "@hero-rush/game-core/card";
import { localBattleDecksV2 } from "../battle-v2/decksV2";
import {dressedMap,entryFace} from "../utils/outfit";
import { decodeDeck, encodeDeck, preconToDeck } from "../utils/deckCode";
import { countDeckCardsWithExactName, inspectMainDeck } from "../utils/deckBuilding";
import { groupCardVariants } from "../utils/cardVariants";
import { eligibleDeckMap, previewPrint, withDeckPrint } from "../features/decks/deckPrints";
import CardVariantImage from "../components/CardVariantImage";
import { LocaleProvider } from "../i18n/locale";

const db: CardDatabase = JSON.parse(readFileSync(new URL("../../public/cards.json", import.meta.url), "utf8"));
const starter = preconToDeck(JSON.parse(readFileSync(new URL("../../public/precon_sd01.json", import.meta.url), "utf8")), db);
const canonical = new Map(groupCardVariants(db.cards).map(group => [group.cardNo, group.lowest]));
const ordinary = canonical.get("SD01-001")!;
const alternate = db.cards.find(card => card.id === "SD01-001-SEC")!;
const rush = db.cards.find(card => card.id === "BP01-121-SEC")!;
const entitled = { canUsePremiumVariants: true };
const preference: Deck = {
  ...starter, name: "ภาพ | 测试",
  main_deck: starter.main_deck.map(entry => withDeckPrint(entry, alternate, canonical.get(entry.card_no))),
  rush_deck: [withDeckPrint({ card_no: rush.card_no, count: 9 }, rush, canonical.get(rush.card_no))],
};

describe("deck artwork and print entitlements", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("shows one early base print, independent editions and owned artwork, and restores reprints by product",()=>{
    const id="BP01-018-MR";
    const shop={owned:[id],catalog:[{id,kind:"art" as const,price:200,numbers:["BP01-018","LP01-014","SD01-014"]}],equipped:{},decks:{}};
    const groups=(filterPackage="all")=>builderPool(db.cards,{...DEFAULT_FILTERS,filterType:1,filterPackage},"zh",c=>({name:c.name,effect:"",englishEffect:""}),{shop,canUsePremiumVariants:false});
    const all=groups();
    const iron=all.filter(g=>g.lowest.name===canonical.get("SD01-014")!.name);
    expect(iron.map(g=>g.lowest.id)).toEqual(["BP01-018-R",id]);
    expect(iron[0].numbers.sort()).toEqual(["BP01-018","LP01-014","SD01-014"]);
    expect(all.some(g=>g.cardNo==="SD03-006")).toBe(true);
    expect(all.some(g=>g.cardNo==="LP01-042")).toBe(false);
    expect(all.some(g=>g.cardNo==="EB01-013")).toBe(true);
    expect(all.some(g=>g.cardNo==="CB01-005")).toBe(true);
    expect(groups("LP01").some(g=>g.cardNo==="LP01-042")).toBe(true);
    expect(groups("LP01").every(g=>g.lowest.package_short==="LP01")).toBe(true);
  });

  it("offers six starter Rush prints, honors individual purchases and checks exact print access in battle",()=>{
    const pool=(owned:string[],filterPackage="all")=>builderPool(db.cards,{...DEFAULT_FILTERS,filterType:2,filterPackage},"zh",c=>({name:c.name,effect:"",englishEffect:""}),
      {shop:{owned,catalog:[],equipped:{},decks:{}},canUsePremiumVariants:false}).map(g=>g.lowest.id);
    expect(pool([]).sort()).toEqual(["SD01-019-U","SD02-019-U","SD03-019-U","SD04-019-U","SD05-019-C","SD06-019-C"]);
    expect(pool([],"BP01")).toEqual([]);
    expect(pool([rush.id,"BP01-121-U"],"BP01").sort()).toEqual([rush.id,"BP01-121-U"]);
    const play=(owned:string[])=>localBattleDecksV2(db,canonical,[preference],{shop:{owned,catalog:[],equipped:{},decks:{}},canUsePremiumVariants:false})[0].rushDeck;
    expect(play([rush.id])).toEqual(Array(9).fill(rush.id));
    expect(play(["BP01-121-U"])).toEqual(Array(9).fill("SD01-019-U"));
  });

  it("keeps default codes unchanged and preserves mixed-language titles, main and Rush choices", () => {
    const old = { ...starter, name: "Plain", main_deck: [{ card_no: "SD01-001", count: 1 }] };
    expect(encodeDeck(old)).toBe(btoa("Plain|SD01-001:1"));
    const decoded = decodeDeck(encodeDeck(preference))!;
    expect(decoded).toMatchObject({ name: preference.name, main_deck: preference.main_deck, rush_deck: preference.rush_deck });
    const entry = decoded.main_deck.find(item => item.card_no === ordinary.card_no)!;
    expect(previewPrint(db, ordinary, entry)).toBe(alternate);
    expect(withDeckPrint(entry, ordinary, ordinary)).not.toHaveProperty("printId");
    const data = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (key: string) => data.get(key), setItem: (key: string, value: string) => data.set(key, value) });
    saveDeckToLocal(decoded);
    expect(getLocalDecks()).toEqual([decoded]);
  });

  it("saves redeemed art per deck across numbers without granting access or changing the battle ID",()=>{
    const id="BP01-018-MR",no="SD01-014";
    const shop={catalog:[{id,kind:"art" as const,price:500,numbers:[no,"BP01-018"]}],owned:[id],equipped:{},decks:{}};
    const deck=decodeDeck(encodeDeck({...starter,main_deck:starter.main_deck.flatMap(e=>e.card_no===no?[{...e,count:2},{...e,count:1,printId:id}]:[e])}))!;
    const access={shop,canUsePremiumVariants:false};
    const [selected,plain]=localBattleDecksV2(db,canonical,[deck,starter],access);
    expect(selected.deckArt?.filter(x=>x===id)).toEqual([id]);
    expect(selected.deckArt).toHaveLength(50);
    expect(plain.deckArt).toEqual([]);
    expect(selected.mainDeck).toEqual(plain.mainDeck);
    expect(entryFace(selected.artworkMap!,{card_no:no,count:1,printId:id})).toMatchObject({card_no:no,id});
    expect(dressedMap(db,canonical,{...shop,owned:[]},deck.main_deck)).toBe(canonical);
  });

  it("resolves restricted art only with access, leaving rule checks and the shared map unchanged", () => {
    const saved = decodeDeck(encodeDeck(preference))!;
    const normal = localBattleDecksV2(db, canonical, [saved])[0];
    const allowed = localBattleDecksV2(db, canonical, [saved], entitled)[0];
    expect(normal.problem).toBeUndefined();
    expect(normal.mainDeck).toContain(ordinary.id);
    expect(normal.mainDeck).not.toContain(alternate.id);
    expect(normal.rushDeck).toEqual(Array(9).fill("SD01-019-U"));
    expect(allowed.mainDeck).toContain(alternate.id);
    const mixed={...starter,main_deck:starter.main_deck.flatMap(e=>e.card_no===ordinary.card_no
      ?[{...e,count:1},{...e,count:1,printId:alternate.id}]:[{...e,count:e.card_no==="SD01-002"?1:e.count}])};
    const main=localBattleDecksV2(db,canonical,[mixed],entitled)[0].mainDeck;
    expect(main.filter(id=>id===ordinary.id)).toHaveLength(1);
    expect(main.filter(id=>id===alternate.id)).toHaveLength(1);
    expect(allowed.rushDeck).toEqual(Array(9).fill(rush.id));
    expect(canonical.get(ordinary.card_no)).toBe(ordinary);
    expect(inspectMainDeck(saved.main_deck, canonical)).toEqual(inspectMainDeck(starter.main_deck, canonical));
    const copies = [ordinary, alternate].map(card => withDeckPrint({ card_no: ordinary.card_no, count: 2 }, card, ordinary));
    expect(countDeckCardsWithExactName(copies, canonical, ordinary.name)).toBe(4);
    expect(inspectMainDeck(copies, canonical).nameValid).toBe(false);
  });

  it.each(["missing", "BP01-121-SEC", "SD01-002-UR", "../unknown"])("drops unavailable or mismatched print %s", printId => {
    const entry = { card_no: ordinary.card_no, count: 1, printId };
    expect(previewPrint(db, ordinary, entry)).toBe(ordinary);
    expect(eligibleDeckMap(db, canonical, [entry], entitled).get(ordinary.card_no)).toBe(ordinary);
  });

  it.each([["zh", "仅预览"], ["en", "Preview only"], ["th", "ดูตัวอย่างเท่านั้น"]])(
    "restores %s preview labels even if rarity filtering hides the standard print", (locale, label) => {
      vi.stubGlobal("localStorage", { getItem: () => locale });
      const render = (locked: boolean) => renderToStaticMarkup(<LocaleProvider>
        <CardVariantImage variants={[alternate]} selectedId={alternate.id} lowestId={ordinary.id} lockedToLowest={locked} />
      </LocaleProvider>);
      expect(render(true)).toContain(label);
      expect(render(false)).not.toContain(label);
    },
  );
});
