import {useRef} from "react";
import type {Card} from "@hero-rush/game-core";
import type {BattleDeckOptionV2 as Option} from "../../battle-v2/decksV2";
import {useLocale} from "../../i18n/locale";
import {deckLabel} from "../../i18n/deck";
import DeckArtwork from "../DeckArtwork";

export default function DeckPicker({label,decks,selected,cardMap,disabled,onPick,fallback,onReset}:{
  label:string;decks:Option[];selected?:Option|null;cardMap:Map<string,Card>;disabled?:boolean;fallback?:string;onReset?:()=>void;onPick:(deck:Option)=>void;
}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const {t, locale}=useLocale();
  const presets = decks.filter(deck => deck.source === "practice");
  const title = presets.length ? t("Choose a deck", "选择卡组", "เลือกเด็ค") : t("My decks", "我的卡组", "เด็คของฉัน");
  const tile=(deck?:Option|null, option=false)=> {
    const name = deck ? deckLabel(deck.name, locale) : fallback ?? title;
    return (
    <button key={deck?.id} type="button" className="hra-deck-tile hra-deck-pick relative overflow-hidden"
      aria-label={option ? name : label + " · " + name} disabled={disabled || (option && !!deck?.problem)}
      aria-pressed={option ? selected?.id===deck?.id : undefined} aria-haspopup={option?undefined:"dialog"}
      onClick={()=>{
        if(option && deck) {dialog.current?.close();onPick(deck);}
        else dialog.current?.showModal();
      }}>
      <span className="w-full" style={{background:deck?.color}}/>
      {deck?.artwork && <DeckArtwork deck={deck.artwork} cardMap={deck.artworkMap??cardMap}/>}
      <span className="flex w-full min-w-0 items-end justify-between gap-2 bg-gradient-to-t from-[#06091b] via-[#06091bc7] to-transparent px-4 pb-3 pt-10 text-left">
        <span className="truncate">{name}</span>
        <span>{option ? deck?.problem ? t("Invalid","不可用","ไม่พร้อม") : selected?.id===deck?.id?"✓":"" : "❯"}</span>
      </span>
    </button>);
  };
  return <div className="min-w-0 text-left"><span className="mb-2 block">{label}</span>{tile(selected)}
    <dialog ref={dialog} aria-label={title} className="hra-deck-dialog">
      <div className="sticky top-0 z-10 mb-3 flex items-center justify-between bg-[var(--msa-surface)]">
        <strong>{title}</strong><button type="button" className="size-11 text-2xl" aria-label={t("Close","关闭","ปิด")} onClick={()=>dialog.current?.close()}>×</button>
      </div>
      {onReset && <button className="mb-3 min-h-11 font-semibold underline" onClick={()=>{dialog.current?.close();onReset();}}>{fallback}</button>}
      {presets.length > 0 && <section className="mb-4" aria-label={t("Built-in starters", "内置预组", "เด็คเริ่มต้นในเกม")}>
        <h3 className="mb-2 text-sm font-semibold">{t("Built-in starters", "内置预组", "เด็คเริ่มต้นในเกม")}</h3>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{presets.map(deck => tile(deck, true))}</div>
      </section>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{decks.filter(deck => deck.source !== "practice").map(deck => tile(deck, true))}</div>
      {!decks.length && <a href="/plaza">{t("Manage decks","管理卡组","จัดการเด็ค")}</a>}
    </dialog>
  </div>;
}
