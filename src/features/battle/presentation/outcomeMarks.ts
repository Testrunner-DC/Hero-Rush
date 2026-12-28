import type { BattleViewV2, GameEventV2, OfficialKeywordV2, PlayerIndex, VisibleCardV2 } from "@hero-rush/game-core";
import { effectBeats } from "./effectHistory";

export type Outcome =
  | { kind:"origin"; activation:"trigger"|"action"|"response"; delta:number }
  | { kind:"power" | "level" | "range" | "attachment" | "void"; delta:number }
  | { kind:"ability"; delta:number; keyword:OfficialKeywordV2 }
  | { kind:"moveLock" | "attackLock"; delta:-1 };

export type OutcomeGroup = {seat: PlayerIndex; card?: string; changes: Outcome[]};
export type LocatedOutcome = OutcomeGroup & { x:number; y:number; width:number; delay:number };

// The projected change, rather than a raw modifier, includes clamping, continuous
// effects, replacement and expiry. Never open a hand, inspect a cover or read the
// attributes of an attached card. A player can have at most ten face-up units.
function units(view: BattleViewV2) {
  const live = new Map<string, {seat:PlayerIndex; unit:VisibleCardV2}>();
  for (const seat of [0,1] as const) {
    const side = view.players[seat];
    for (const unit of [...Object.values(side.field).flat(), ...side.baseCards]) {
      if (unit.instanceId) live.set(unit.instanceId, {seat,unit});
    }
  }
  return live;
}

export function outcomeGroups(before:BattleViewV2, after:BattleViewV2, events:readonly unknown[]) {
  const groups: OutcomeGroup[] = [];
  if (!before.players || !after.players || after.status === "finished" || before.matchId !== after.matchId
    || before.revision >= after.revision) return groups;
  const prior = units(before);
  const live = units(after);
  const locks = new Map<string, Set<"moveLock" | "attackLock">>();
  for (const input of events) {
    const e = input as GameEventV2 | null;
    if (e?.type === "TURN_EFFECTS_EXPIRED") locks.clear();
    if (e?.type !== "CARD_MOVE_FORBIDDEN" && e?.type !== "CARD_ATTACK_FORBIDDEN") continue;
    if (!live.has(e.cardId)) continue;
    const pair = locks.get(e.cardId) ?? new Set<"moveLock" | "attackLock">();
    pair.add(e.type === "CARD_MOVE_FORBIDDEN" ? "moveLock" : "attackLock");
    locks.set(e.cardId, pair);
  }
  for (const [card, {seat,unit}] of live) {
    const old = prior.get(card)?.unit;
    const changes:Outcome[] = [];
    const add = (kind:"level"|"range"|"power"|"attachment", delta:number) => {
      if (Number.isFinite(delta) && delta) changes.push({kind,delta});
    };
    for (const kind of locks.get(card) ?? []) changes.push({kind,delta:-1});
    // Arrival comparisons use printed numbers only after the face is public.
    add("power",unit.effectivePower - (old?.effectivePower ?? unit.power));
    add("range",unit.effectiveRange - (old?.effectiveRange ?? unit.range));
    add("level",unit.effectiveLevel - (old?.effectiveLevel ?? unit.level));
    add("attachment",(after.attachments?.[card]?.length ?? 0) - (before.attachments?.[card]?.length ?? 0));
    if (old) {
      for (const keyword of old.keywords ?? []) if (!unit.keywords?.includes(keyword)) changes.push({kind:"ability",keyword,delta:-1});
      for (const keyword of unit.keywords ?? []) if (!old.keywords?.includes(keyword)) changes.push({kind:"ability",keyword,delta:1});
    } else {
      for (const keyword of unit.gainedKeywords ?? []) changes.push({kind:"ability",keyword,delta:1});
    }
    if (changes.length) groups.push({seat,card,changes});
  }
  for (const seat of [0,1] as const) {
    const delta = after.players[seat].void.length - before.players[seat].void.length;
    if (delta > 0) groups.push({seat,changes:[{kind:"void",delta}]});
  }
  // One flash per live source if a summon, hit or another skill already
  // occupies the main cue. Never invent a location for a redacted source.
  const sources = new Set<string>();
  for (const beat of effectBeats(events)) {
    const id = beat.sourceCardId;
    if (!id || sources.has(id)) continue;
    const entry = live.get(id);
    if (!entry || sources.size >= 2) continue;
    sources.add(id);
    const origin:Outcome = {kind:"origin",activation:beat.activation,delta:1};
    const group = groups.find(g=>g.card === id);
    if (group) group.changes.push(origin);
    else groups.push({seat:entry.seat,card:id,changes:[origin]});
  }
  return groups;
}

// Batch layout reads once per outcome group. Coordinates are stage-relative so
// stage scaling, compact card sizes and mirrored boards do not change targeting.
export function locateOutcomes(board:HTMLElement, groups:OutcomeGroup[], contact?:(seat:number,id?:string,zone?:string)=>number|undefined) {
  if (!groups.length) return [];
  const bounds = board.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return [];
  const cards = new Map(Array.from(board.querySelectorAll<HTMLElement>("[data-zone] [data-card-instance]"),
    node => [node.dataset.cardInstance,node] as const));
  return groups.flatMap<LocatedOutcome>(group => {
    const anchor = group.card ? cards.get(group.card)
      : board.querySelector<HTMLElement>('article[data-seat="'+group.seat+'"] [data-pile="void"]');
    if (!anchor) return [];
    const rect = anchor.getBoundingClientRect();
    if (!rect.width || !rect.height) return [];
    const delay = contact?.(group.seat,group.card,group.card ? undefined : "void") ?? 65;
    return [{
      ...group, delay, width: Math.max(72, Math.min(152,rect.width * board.clientWidth / bounds.width + 8)),
      x: (rect.left + rect.width * .5 - bounds.left) * 100 / bounds.width,
      y: (rect.top + rect.height * .62 - bounds.top) * 100 / bounds.height,
    }];
  });
}
