import {avatar,back} from "../../utils/outfit";
import { useRef, useState } from "react";
import type { PublicBoardV2 as Board } from "@hero-rush/protocol";
import { battleLabel } from "../../i18n/battle";
import { useLocale } from "../../i18n/locale";
import { cardPrintIndex } from "../../utils/cardVariants";
import type { CardDatabase } from "@hero-rush/game-core/card";
import { loadCardCatalogResource } from "../../features/cards/cardCatalogResource";
import LocalizedCardFace from "../LocalizedCardFace";
import CardImage from "../CardImage";

const lanes = ["flankLeft", "vanguard", "rear", "flankRight", "base"] as const;
type Zone = typeof lanes[number];
type Side = Board["sides"][number];

export default function PublicBoardV2({ board, names, onInspect }: {
  board: Board;
  names: string[];
  onInspect?: () => void;
}) {
  const { t } = useLocale();
  const [flipped, setFlipped] = useState(false);
  const [print, setPrint] = useState("");
  const [catalog, setCatalog] = useState<CardDatabase>();
  const cards = catalog && cardPrintIndex(catalog);
  const detail = print && cards?.get(print);
  function requestCatalog() {
    if (!catalog) void loadCardCatalogResource().then(setCatalog).catch(() => {});
  }
  const dialog = useRef<HTMLDialogElement>(null);
  function inspect(id: string) {
    onInspect?.();
    setPrint(id);
    requestCatalog();
    dialog.current?.showModal();
  }
  function lane(side: Side, zone: Zone) {
    const label = battleLabel(zone, t);
    return <div key={zone} className="grid min-w-0 content-center gap-1 rounded bg-white/[0.05] py-1.5 text-center">
      <div className="truncate px-0.5 text-[10px] text-slate-300" title={label}>{label}</div>
      {side[zone].map(([id, power], index) =>
        <button key={index} type="button" onClick={() => inspect(id)} title={id}
          className="mx-auto w-[90%] max-w-[4.5rem] rounded text-xs text-white hover:bg-white/10">
          {cards?.has(id)
            ? <LocalizedCardFace card={cards.get(id)!} intent="thumb" className="w-full rounded" />
            : <CardImage className="aspect-[746/1041] w-full rounded object-fill" cardId={id} alt={id}
              onLoad={event => { if (event.currentTarget.dataset.artOnly) requestCatalog(); }} />}
          <span className="font-bold tabular-nums">{power}</span>
        </button>)}
      {!side[zone].length && <span className="py-2 text-slate-500" aria-hidden>—</span>}
    </div>;
  }
  return <section className="my-3 min-w-0 rounded-lg bg-slate-900 p-2 text-white sm:p-3"
    aria-label={t("Public board", "公开场面", "สนามที่เปิดเผย")}>
    <div className="flex items-center justify-between gap-2 text-xs text-slate-300">
      <span>{board.chooser !== undefined ? names[board.chooser] + t(" chooses turn order", " 获得先后手选择权", " ได้เลือกลำดับเล่น")
        : board.first !== undefined ? names[board.first] + t(" goes first"," 先攻"," เล่นก่อน")
        : t("Turn " + board.turn, "第 " + board.turn + " 回合", "เทิร์น " + board.turn)}</span>
      <button className="min-h-9 px-2 hover:text-white" type="button" onClick={() => setFlipped(value => !value)}>
        <span aria-hidden>⇅ </span>{t("Flip board", "翻转棋盘", "พลิกสนาม")}
      </button>
    </div>
    {(flipped ? [0, 1] : [1, 0]).map((seat, i) => {
      const side = board.sides[seat];
      const active = board.active === seat;
      return <div key={seat} className={"flex gap-2 border-t border-white/15 py-2 " + (i ? "flex-col-reverse" : "flex-col")}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300">
          {avatar(side.appearance?.avatar)&&<img className="size-6 rounded-full" src={avatar(side.appearance?.avatar)} alt=""/>}
          {(["main","rush"] as const).map(k=>back(side.appearance?.[k],k)&&<img key={k} className="w-4" src={back(side.appearance?.[k],k)} alt=""/>)}
          <strong className={"max-w-full truncate text-sm " + (active ? "text-amber-300" : "text-white")}>
            {active && <span aria-label={t("Active", "行动方", "ฝ่ายที่เล่น")}>● </span>}{names[seat]}
          </strong>
          <span className="font-semibold">{t("Rush", "冲击", "รัช")} {side.rush}/9</span>
          <span>{t("Deck", "牌库", "เด็ค")} {side.deck}</span>
          <span>{battleLabel("hand", t)} {side.hand}</span>
          <span>{t("Face down", "盖放", "คว่ำ")} {side.covered}</span>
          <span>{battleLabel("retreat", t)} {side.retreat}</span>
        </div>
        <div className="grid grid-cols-5 gap-1 sm:gap-2">
          {(i ? lanes : [...lanes].reverse()).map(zone => lane(side, zone))}
        </div>
      </div>;
    })}
    <dialog ref={dialog} aria-label={print} className="m-auto w-fit max-w-[95vw] rounded-lg bg-slate-900 p-2 text-white backdrop:bg-black/75"
      onClose={() => setPrint("")} onClick={event => { if (event.target === dialog.current) dialog.current.close(); }}>
      {detail ? <LocalizedCardFace card={detail} intent="detail" className="w-[min(55dvh,88vw)]" /> : print && <CardImage cardId={print} intent="detail" alt={print} className="aspect-[746/1041] w-[min(55dvh,88vw)] rounded object-fill" />}
      <div className="flex items-center justify-between gap-4 px-2 text-sm"><span>{print}</span>
        <button type="button" className="min-h-11 px-2" onClick={() => dialog.current?.close()}>{t("Close", "关闭", "ปิด")}</button>
      </div>
    </dialog>
  </section>;
}
