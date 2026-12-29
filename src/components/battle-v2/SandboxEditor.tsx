import { useMemo, useState } from "react";
import type { BattleViewV2, CardDatabase, PlayerIndex, VisibleCardV2 } from "@hero-rush/game-core";
import { gmZones, type GmEdit } from "@hero-rush/protocol";
import { useCardText } from "../../i18n/cardText";
import { useLocale } from "../../i18n/locale";
import { battleLabel } from "../../i18n/battle";
import LocalizedCardFace from "../LocalizedCardFace";
import { CardControls, Count, TurnControls } from "./GmControls";
import { CaseFiles, GmBatch, type SubmitGm } from "./GmBatch";
import "./SandboxEditor.css";

export type Placement = Extract<GmEdit, { op: "place" }>;
interface Props {
  review?: boolean;
  db: CardDatabase; view: BattleViewV2; busy: boolean; actor: PlayerIndex;
  decks?: Pick<VisibleCardV2, "definitionId" | "instanceId">[][];
  submit: SubmitGm; setActor: (seat: PlayerIndex) => void;
  draw: () => void; pick: (edit: Placement) => void; close: () => void;
}

export function SandboxEditor({ review, db, view, busy, actor, decks, submit, setActor, draw, pick, close }: Props) {
  const { t } = useLocale();
  const cardText = useCardText();
  const [tab, switchTab] = useState(0);
  const [query, search] = useState("");
  const [selected, select] = useState("");
  const [live, setLive] = useState("");
  const [zone, setZone] = useState<Placement["zone"]>("hand");
  const [host, attach] = useState("");
  const [count, setCount] = useState(1);
  const [rushZone, setRushZone] = useState<"top" | "bottom" | "timeline">("timeline");
  const [summon, mode] = useState(false);
  const catalog = useMemo(() => new Map(db.cards.map(card => [card.id, card])), [db]);
  const name = (id: string) => {
    const c = catalog.get(id);
    return c ? cardText(c).name : id;
  };
  const filtered = useMemo(() => db.cards.filter(c =>
    [c.id, c.name, cardText(c).name, c.feature_text, c.effect, cardText(c).effect].join(" ").toLowerCase().includes(query.trim().toLowerCase())),
  [db, cardText, query]);
  const definition = filtered.find(c => c.id === selected) ?? filtered[0];
  const p = view.players[actor];
  const hosts = [...Object.values(p.field).flat(), ...p.baseCards];
  const groups = { ...p.field, baseCards: p.baseCards, baseCovered: p.baseCovered, attached: p.attached,
    hand: p.hand, retreat: p.retreat, void: p.void, deck: decks?.[actor] ?? [] };
  const cards = Object.values(groups).flat();
  const target = cards.find(c => c.instanceId === live) ?? cards[0];
  const current = Object.values({ ...groups, deck: [] }).flat().find(c => c.instanceId === target?.instanceId);
  const hostId = hosts.find(c => c.instanceId === host)?.instanceId ?? hosts[0]?.instanceId;
  const labels = [t("Place", "摆场", "วาง"), t("Edit", "单卡", "แก้ไข"), t("Turn", "回合", "เทิร์น"),
    t("Batch", "批量", "ชุด"), ...(review ? [] : [t("Case", "案例", "ไฟล์")])];
  const send = (edit: GmEdit) => {
    if (submit({ kind: "GM", edit }, "GM · " + labels[tab] + " · P" + (actor+1)) &&
      (edit.op === "attack" || (edit.op === "place" && edit.summon) || edit.op === "jump")) close();
  };
  const rush = definition?.card_type === 2;
  const place: Placement | null = tab === 0 ? rush ? null : definition && { op: "place", actor, zone, host: zone === "attached" ? hostId : undefined, summon,
    source: { definition: definition.id, count } } : target && { op: "place", actor, zone, host: hostId, summon,
    source: { card: target.instanceId } };
  const unavailable = view.status !== "playing" || !!view.pendingDecision;
  const controls = { view, actor, send };
  return <section className="hra-gm grid min-w-0 gap-2 text-xs" data-gm-editor>
    <div className="grid grid-cols-2 gap-2">
      {([0, 1] as const).map(seat => <button key={seat} aria-pressed={actor === seat} onClick={() => setActor(seat)}>
        {t("Player", "玩家", "ผู้เล่น")} {seat + 1}</button>)}
    </div>
    <p className="flex justify-between"><b className="truncate">{p.name}</b><span className="shrink-0">T{view.turnNumber} · {battleLabel(view.flow.kind, t)} · r{view.revision}</span></p>
    <nav className={review ? "grid grid-cols-4 gap-1" : "grid grid-cols-5 gap-1"}>{labels.map((label, i) =>
      <button key={i} aria-pressed={tab === i} onClick={() => { switchTab(i); mode(false); }}>{label}</button>)}</nav>
    {!review && tab === 4 ? <CaseFiles submit={submit} busy={busy} /> : unavailable ?
      <p>{review ? t("Finish the current choice first.", "请先完成当前选择。", "กรุณาเลือกให้เสร็จก่อน") : t("Finish the current choice or use a case.", "请先完成当前选择，或使用案例功能。", "กรุณาเลือกให้เสร็จหรือใช้ไฟล์")}</p> :
      <fieldset disabled={busy} className="grid min-w-0 gap-2">
        {tab === 0 && <>
          <input type="search" aria-label={t("Search cards", "搜索卡库", "ค้นหา")} placeholder={t("Number, name, trait or effect", "卡号、名称、特性或效果", "เลข ชื่อ คุณสมบัติหรือเอฟเฟกต์")}
            value={query} onChange={e => search(e.target.value)} />
          <select aria-label={t("Catalog", "卡库", "คลัง")} value={definition?.id ?? ""} onChange={e => select(e.target.value)}>
            {filtered.map(c => <option key={c.id} value={c.id}>{c.id} · {name(c.id)}</option>)}
          </select>
          {definition ? <div className="grid grid-cols-[76px_1fr] items-center gap-3 rounded bg-stone-50 p-2">
            <LocalizedCardFace card={definition} intent="thumb" className="block aspect-[5/7] w-full" />
            <div className="grid min-w-0 gap-1"><b>{name(definition.id)}</b>
              <span>{definition.id}{!rush && " · Lv" + definition.cost}</span>
              <Count label={t("Copies", "数量", "จำนวน")} value={rush ? Math.min(9, count) : count} min={1} max={rush ? 9 : summon ? 1 : 20} set={setCount} /></div>
          </div> : <p>{t("No results", "没有匹配的卡", "ไม่พบ")}</p>}
          {rush && <>
            <select aria-label={t("Rush deck", "冲击卡组", "เด็ครัช")} value={rushZone} onChange={e => setRushZone(e.target.value as typeof rushZone)}>
              <option value="timeline">{battleLabel("timeline",t)}</option>
              <option value="top">{t("Rush deck top", "冲击卡组顶", "บนเด็ครัช")}</option>
              <option value="bottom">{t("Rush deck bottom", "冲击卡组底", "ล่างเด็ครัช")}</option>
            </select>
            <button data-primary disabled={Math.min(count,9) > p.rushDeckCount}
              onClick={() => send({ op: "rush", actor, definition: definition.id, zone: rushZone, count: Math.min(count,9) })}>
              {t("Replace from Rush deck", "从剩余冲击卡中替换并放置", "แทนที่จากเด็ครัช")} · {p.rushDeckCount}</button>
          </>}
        </>}
        {tab === 1 && <select aria-label={t("In play", "局内卡牌", "การ์ดในเกม")} value={target?.instanceId ?? ""} onChange={e => setLive(e.target.value)}>
          {Object.entries(groups).map(([key, group]) => group.length > 0 && <optgroup label={battleLabel(key,t)} key={key}>
            {group.map((c,i) => <option key={c.instanceId} value={c.instanceId}>{battleLabel(key,t)} {i+1} · {name(c.definitionId)} · {c.definitionId}</option>)}
          </optgroup>)}
        </select>}
        {tab <= 1 && place && <>
          <label className="flex min-h-8 items-center gap-2">
            <input type="checkbox" checked={summon} onChange={e => {
              mode(e.target.checked);
              if (e.target.checked) { setZone("baseCards"); setCount(1); }
            }} />
            {t("Test call · no payment, triggers on", "测试号召 · 免支付，处理入场效果", "ทดสอบการเรียกโดยไม่จ่าย")}
          </label>
          <select aria-label={t("Destination", "放置区域", "ปลายทาง")} value={zone} onChange={e => setZone(e.target.value as Placement["zone"])}>
            {gmZones.filter(z => !summon || z in p.field || z === "baseCards").map(z => <option key={z} value={z}>{battleLabel(z,t)}</option>)}
          </select>
          {zone === "attached" && <select aria-label={t("Host", "结附对象", "เป้าหมาย")} value={hostId ?? ""} onChange={e => attach(e.target.value)}>
            {hosts.map(c => <option key={c.instanceId} value={c.instanceId}>{name(c.definitionId)} · {c.instanceId}</option>)}
          </select>}
          <div className="grid grid-cols-2 gap-2">
            <button data-primary onClick={() => send(place)} disabled={zone === "attached" && !hostId}>
              {summon ? t("Call", "测试号召", "เรียก") : t("Place directly", "直接放置", "วางทันที")}</button>
            <button disabled={Object.values(p.field).every(ids => ids.length) || (tab === 0 && count !== 1)} onClick={() => pick(place)}>
              {t("Pick field slot", "点选空战区", "เลือกตำแหน่ง")}</button>
          </div>
          {tab === 1 && target && <button onClick={() => send({ op: "remove", card: target.instanceId, actor })}>{t("Remove", "移出本局", "นำออก")}</button>}
        </>}
        {tab === 1 && current && <CardControls key={current.instanceId + view.revision} target={current} {...controls} />}
        {tab === 2 && <TurnControls key={actor + ":" + view.revision} {...controls} />}
        {tab === 3 && <GmBatch key={actor} {...controls} p={p} name={name} submit={submit} />}
        <button onClick={draw}>{t("Player draws 1", "目标玩家抽 1 张", "ให้ผู้เล่นจั่ว 1 ใบ")}</button>
      </fieldset>}
  </section>;
}
