import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import type { CardDatabase } from "@hero-rush/game-core/card";
import { deckPublisher } from "../services/deckService";
import { getLocalDecks, saveDeckToLocal } from "../features/decks/localDecks";
import { groupCardVariants } from "../utils/cardVariants";
import { decodeDeck, encodeDeck, preconToDeck } from "../utils/deckCode";
import { publishedItem, type PublishedDeck } from "../features/decks/deckLibrary";
import { localBattleDecksV2 } from "../battle-v2/decksV2";
import { validateDeckSelectionV2 } from "../../server/src/matchmaking/deckValidationV2";
import { executePlatformCommandV1 } from "../transport/supabase/platformCommand";

vi.mock("../transport/supabase/platformCommand",()=>({
  createPlatformCommandId:()=>"sample",executePlatformCommandV1:vi.fn()
}));
it("preserves both sections through publish, public copy, sharing and server admission",async()=>{
  const read=(path:string)=>JSON.parse(readFileSync(new URL("../../public/"+path,import.meta.url),"utf8"));
  const db:CardDatabase=read("cards.json");
  const map=new Map(groupCardVariants(db.cards).map(g=>[g.cardNo,g.lowest]));
  const deck=preconToDeck(read("precon_sd01.json"),db);
  const rush=[{card_no:"BP01-121",count:6,printId:"BP01-121-SEC"},{card_no:"SD03-019",count:3}];
  const send=vi.mocked(executePlatformCommandV1);
  send.mockResolvedValue({data:{id:"deck"},error:null});
  expect(await deckPublisher("owner",deck.main_deck,rush)("Pilot","")).toBe(true);
  const json=(send.mock.calls[0][0].payload as {cardsJson:string}).cardsJson;
  const readRow=(cards_json:string)=>publishedItem({cards_json,is_published:true,title:"Pilot",created_at:"today",id:"test"} as PublishedDeck,map,"anon");
  const publicCopy=readRow(json)!.deck;
  expect(publicCopy.main_deck).toEqual(deck.main_deck);
  expect(publicCopy.rush_deck).toEqual(rush);
  const imported=decodeDeck(encodeDeck(publicCopy))!;
  expect(imported.rush_deck).toEqual(rush);
  const storage=new Map<string,string>();
  vi.stubGlobal("localStorage",{getItem:(key:string)=>storage.get(key)??null,setItem:(key:string,value:string)=>storage.set(key,value)});
  try {
    saveDeckToLocal(imported);
    expect(getLocalDecks()[0]).toMatchObject({main_deck:deck.main_deck,rush_deck:rush});
  } finally { vi.unstubAllGlobals(); }
  const [actual]=localBattleDecksV2(db,map,[imported]);
  expect(actual.rushDeck).toEqual([...Array(6).fill(map.get("BP01-121")!.id),...Array(3).fill("SD03-019-U")]);
  const requested={deck:actual.mainDeck,rushDeck:["BP01-121-SEC",...actual.rushDeck.slice(1)]};
  expect(validateDeckSelectionV2(requested,db,true)).toEqual({deck:actual.mainDeck,rushDeck:actual.rushDeck});
  expect(validateDeckSelectionV2(requested,db,true,true)).toEqual(requested);
  expect(readRow(JSON.stringify([...deck.main_deck,rush[0]]))).toBeNull();
  expect(readRow(JSON.stringify(deck.main_deck))?.deck.rush_deck).toEqual([]);
});
