import {
  cardControllerV2, completeSummonV2, controlledAttachmentsV2, instantiateDeckV2,
  refreshValueSourcesV2, removeFromAllPlayerZones, retreatCardsV2, settleCommandV2,
  type Card, type GameStateV2, type PlayerIndex,
} from "@hero-rush/game-core";
import type { GmEdit } from "@hero-rush/protocol";

type Placement = Extract<GmEdit, { op: "place" | "clear" | "remove" }>;

export function requireCard(state: GameStateV2, actor: PlayerIndex, id: string) {
  if (state.cards[id]?.deckKind !== "main" || cardControllerV2(state, id) !== actor) throw new Error("请选择该方的主卡");
}

// Use normal departure cleanup (including followers), but emit no retreat triggers.
function lift(state: GameStateV2, ids: string[], erase: boolean) {
  const next = retreatCardsV2(state, ids);
  const roots = new Set(ids);
  next.players = next.players.map(p => removeFromAllPlayerZones(p, roots)) as GameStateV2["players"];
  if (erase) {
    const keep = (id: string) => !roots.has(id);
    const u = next.usage;
    u.interceptUsedCardIds = u.interceptUsedCardIds.filter(keep);
    u.attackedTargetCardIdsThisTurn = u.attackedTargetCardIdsThisTurn.filter(keep);
    for (const seat of [0, 1] as const) {
      u.attackedCardIdsByPlayer[seat] = u.attackedCardIdsByPlayer[seat].filter(keep);
      if (u.passedAttackCardIdsByPlayer) u.passedAttackCardIdsByPlayer[seat] = u.passedAttackCardIdsByPlayer[seat]?.filter(keep);
    }
    next.modifiers = next.modifiers.filter(m => keep(m.sourceCardId));
    next.keywordGrants = next.keywordGrants.filter(g => keep(g.sourceCardId));
    next.effectCopies = next.effectCopies.filter(c => keep(c.sourceCardId) && keep(c.copiedFromCardId));
    for (const id of roots) {
      next.sandboxMainCounts![next.cards[id].owner]--;
      delete next.cards[id];
    }
  }
  return next;
}

export function placeCards(state: GameStateV2, edit: Placement, definitions: Map<string, Card>) {
  const { actor } = edit;
  state.sandboxMainCounts ??= [50, 50];
  if (edit.op !== "place") {
    const p = state.players[actor];
    const ids = edit.op === "remove" ? [edit.card]
      : edit.zone === "field" ? Object.values(p.field).flat()
      : edit.zone === "base" ? [...p.baseCovered, ...p.baseCards]
      : edit.zone === "attached" ? controlledAttachmentsV2(state, actor) : p[edit.zone];
    for (const id of ids) requireCard(state, actor, id);
    if (!ids.length) throw new Error("该区域已经为空");
    return { state: lift(state, ids, true), events: [] };
  }
  const { source, zone, host, summon } = edit;
  const ids: string[] = [];
  if ("card" in source) {
    requireCard(state, actor, source.card);
    ids.push(source.card);
    state = lift(state, ids, false);
  } else {
    const card = definitions.get(source.definition);
    if (card?.card_type !== 1) throw new Error("未找到角色卡");
    if (state.sandboxMainCounts[actor] + source.count > 100) throw new Error("每方最多 100 张主卡");
    const cards: GameStateV2["cards"] = {};
    const [template] = instantiateDeckV2([card.id], actor, "main", cards, definitions);
    for (let i = 0; i < source.count; i++) {
      let suffix = state.revision;
      while (state.cards[`gm-${actor}-${suffix}-${i}`]) suffix++;
      const instanceId = `gm-${actor}-${suffix}-${i}`;
      ids.push(instanceId);
      state.cards[instanceId] = { ...cards[template], instanceId };
    }
    state.sandboxMainCounts[actor] += ids.length;
  }

  const p = state.players[actor];
  const field = zone === "vanguard" || zone === "flankLeft" || zone === "flankRight" || zone === "rear";
  if (field && (ids.length !== 1 || p.field[zone].length)) throw new Error("请选择一个空战区，每次仅放置一张");
  if ((zone === "baseCards" || zone === "baseCovered") && p.baseCards.length + p.baseCovered.length + ids.length > 6)
    throw new Error("基地最多 6 张");
  if (summon) {
    if (ids.length !== 1 || (!field && zone !== "baseCards") || state.flow.kind !== "ACTION" || actor !== state.activePlayer)
      throw new Error("测试号召仅限行动方在行动阶段向战区或正面基地放置一张");
    p.hand.push(ids[0]);
    const result = settleCommandV2(state, completeSummonV2(state, actor, ids[0], field ? zone : "base", [], "action"), "SUMMON_CHARACTER");
    if (!result.ok) throw new Error(result.message);
    result.state.usage.summonsThisTurn = state.usage.summonsThisTurn;
    return result;
  }
  const owner = state.players[state.cards[ids[0]].owner];
  if (field) p.field[zone] = ids;
  else if (zone === "attached") {
    if (!host || ![...Object.values(p.field).flat(), ...p.baseCards].includes(host)) throw new Error("请选择正面角色作为结附对象");
    (state.attachments[host] ??= []).push(...ids);
  } else if (zone === "top") owner.deck.unshift(...ids);
  else if (zone === "bottom") owner.deck.push(...ids);
  else if (zone === "baseCards" || zone === "baseCovered") p[zone].push(...ids);
  else owner[zone].push(...ids);
  return { state: refreshValueSourcesV2(state), events: [] };
}
