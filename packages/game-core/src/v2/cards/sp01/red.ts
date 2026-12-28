import {
  battleRoles,
  eventOf,
  faceUpRoles,
  fieldChoices,
  fieldZoneOf,
  hasFeature,
  openFieldZones,
  opponentOf,
  parseFieldZone as parseZone,
  parseZone as parseLocation,
  useKey,
  zoneChoice,
} from "../../effects/selectors";
import { ifSuccessful, placeOnField } from "../../effects/combinations";
import type { AtomicOperationV2, GameStateV2, PlayerIndex } from "../../model";
import { effectiveValueV2 } from "../../effects/effectiveValues";
import { retreatClosureCardIdsV2 } from "../../effects/attachmentClosure";
import { conflictsWithUniqueV2 } from "../../effects/keywords";
import { effectTargetFilter } from "../../effects/targeting";
import { type EffectContextV2, type EffectDefinitionV2 } from "../../effects/registry";

import { attachmentCards, allFaceUpCards, modifier, followedHostToRetreat, hostAttacked, retreatThenDrawOne } from "./mechanisms";

// 304.2.e and 301.42: test UNIQUE against survivors, not the pre-payment board.
function phoenixCosts(state: GameStateV2, actor: PlayerIndex, source: string) {
  const controlled = allFaceUpCards(state, actor);
  return battleRoles(state, actor).filter(id => {
    if (effectiveValueV2(state, id, "level") !== 6) return false;
    const leaving = retreatClosureCardIdsV2(state, [id]);
    return !conflictsWithUniqueV2(state, actor, source, controlled.filter(card => !leaving.includes(card)));
  });
}

function retreatedFromField(context: EffectContextV2 | undefined, source: string): boolean {
  const event = eventOf(context, "CARDS_RETREATED");
  return Boolean(event?.cardIds.includes(source) && (event.fromFieldCardIds?.includes(source) ?? ["battle", "state"].includes(event.reason)));
}

// Read each deck on resolution. The engine stops on a deck-out between operations.
function banishBothDeckTops(count: 1 | 3): EffectDefinitionV2["buildOperations"] {
  return (_state, actor, sourceCardId) => [
    { kind: "BANISH_DECK_TOP", actor, count, sourceCardId },
    { kind: "BANISH_DECK_TOP", actor: opponentOf(actor), count, sourceCardId },
  ];
}

export const redEffects: EffectDefinitionV2[] = [
  {
    cardNo: "SP01-001",
    effectId: "spider-nemesis-carnage-return",
    contract: {
      cost: "discard-one-hand", target: "own-original-lv5-or-lower-human-in-field",
      resolution: "attach-self-from-retreat", duration: "instant",
    },
    label: "蜘蛛宿敌·卡耐基回归",
    trigger: "CARDS_RETREATED",
    sourceZones: ["retreat"],
    optional: true,
    ruleRefs: ["301.13", "301.14", "301.25", "301.32", "304.1", "305.6"],
    eventFilter: (_state, _actor, source, context) => retreatedFromField(context, source),
    condition: (state, actor) => state.players[actor].hand.length > 0 && faceUpRoles(state, actor).some((id) => state.cards[id].level <= 5 && hasFeature(state, id, "人类")),
    targeting: (state, actor) => ({ choices: [...state.players[actor].hand, ...faceUpRoles(state, actor).filter((id) => state.cards[id].level <= 5 && hasFeature(state, id, "人类"))], min: 2, max: 2, prompt: "选择 1 张手牌舍弃，并选择 1 张原本 Lv5 或以下【人类】角色作为结附宿主", choiceKind: "mixed" as const }),
    validateTargets: (state, actor, _source, selected) => selected.filter((id) => state.players[actor].hand.includes(id)).length === 1 && selected.filter((id) => faceUpRoles(state, actor).includes(id) && state.cards[id].level <= 5 && hasFeature(state, id, "人类")).length === 1 ? null : "必须分别选择 1 张手牌和 1 张合法【人类】宿主",
    buildOperations: (state, actor, source, selected) => {
      const hand = selected.find((id) => state.players[actor].hand.includes(id))!;
      const host = selected.find((id) => faceUpRoles(state, actor).includes(id))!;
      return [{ kind: "DISCARD", cardIds: [hand] }, { kind: "ATTACH", cardId: source, hostCardId: host, requiresPreviousSuccess: true }];
    },
  },
  {
    cardNo: "SP01-001",
    effectId: "spider-nemesis-carnage-pressure",
    contract: {
      cost: "none", target: "one-lowest-power-enemy-in-battle",
      resolution: "power-minus-2000", duration: "turn",
    },
    label: "蜘蛛宿敌·卡耐基压制",
    trigger: "CARD_ATTACHED",
    sourceZones: ["attachment"],
    ruleRefs: ["301.25", "301.32", "301.41", "304.1"],
    eventFilter: (state, actor, source, context) => {
      const event = eventOf(context, "CARD_ATTACHED");
      return Boolean(event?.cardId === source && event.hostCardId && battleRoles(state, actor).includes(event.hostCardId));
    },
    condition: (state, actor) => battleRoles(state, opponentOf(actor)).length > 0,
    targeting: (state, actor) => {
      const enemies = battleRoles(state, opponentOf(actor));
      const minimum = Math.min(...enemies.map((id) => effectiveValueV2(state, id, "power")));
      return { choices: enemies.filter((id) => effectiveValueV2(state, id, "power") === minimum), min: 1, max: 1, prompt: "选择敌方战区战力最低的 1 张角色，本回合战力 -2000" };
    },
    buildOperations: (_state, _actor, source, targets) => [modifier(source, targets[0], "power", -2000, "carnage-pressure")],
  },
  {
    cardNo: "SP01-002",
    effectId: "spider-nemesis-mysterio-illusion",
    contract: {
      cost: "resolution-first:reveal-red-hand", target: "one-red-hand-and-open-battle-zone-if-levels-match",
      resolution: "place-revealed-card-if-same-level", duration: "instant",
    },
    label: "蜘蛛宿敌·神秘客",
    trigger: "CARD_ATTACHED",
    sourceZones: ["field"],
    usage: "turn_once",
    ruleRefs: ["301.12", "301.28", "301.32", "304.1", "305.6"],
    eventFilter: (_state, _actor, source, context) => eventOf(context, "CARD_ATTACHED")?.hostCardId === source,
    mandatoryHandCheck: true,
    condition: (state, _actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "spider-nemesis-mysterio-illusion")),
    targeting: (state, actor, source) => {
      const red = state.players[actor].hand.filter((id) => state.cards[id]?.attribute === 1);
      const zones = openFieldZones(state, actor);
      if (!red.length) return { choices: [], min: 0, max: 0, prompt: "没有可展示的红色手牌" };
      const canPlace = zones.length > 0 && red.some((id) => effectiveValueV2(state, id, "level") === effectiveValueV2(state, source, "level")
        && !conflictsWithUniqueV2(state, actor, id));
      return {
        choices: canPlace ? [...red, ...zones.map(zoneChoice)] : red, min: 1, max: canPlace ? 2 : 1,
        prompt: canPlace ? "展示 1 张红色手牌，若与此卡 Lv 相同，同时选择其放置战区" : "展示 1 张红色手牌",
        choiceKind: "mixed" as const,
      };
    },
    validateTargets: (state, actor, source, selected) => {
      const red = selected.filter((id) => state.players[actor].hand.includes(id) && state.cards[id]?.attribute === 1);
      const zones = selected.filter((id) => id.startsWith("zone:"));
      if (red.length !== 1) return "必须选择 1 张红色手牌展示";
      const sameLevel = effectiveValueV2(state, red[0], "level") === effectiveValueV2(state, source, "level");
      if (!sameLevel) return selected.length === 1 ? null : "Lv 不同时不能选择放置战区";
      const open = openFieldZones(state, actor);
      if (!open.length || conflictsWithUniqueV2(state, actor, red[0])) return selected.length === 1 ? null : "无法放置，仅展示 1 张红色手牌";
      return selected.length === 2 && zones.length === 1 && open.includes(parseZone(zones[0])) ? null : "Lv 相同时必须选择 1 个空战区放置该角色";
    },
    buildOperations: (state, actor, source, selected) => {
      const hand = state.players[actor].hand;
      const shown = selected.find((id) => hand.includes(id));
      if (!shown) {
        if (selected.length || hand.some(id => state.cards[id]?.attribute === 1)) return [];
        // 304.1.l: reveal only at resolution, never during trigger collection.
        return [
          ...(hand.length ? [{ kind: "REVEAL" as const, cardIds: [...hand] }] : []),
          { kind: "MARK_EFFECT_USED", key: useKey(source, "spider-nemesis-mysterio-illusion") },
        ];
      }
      const zone = selected.find((id) => id.startsWith("zone:"));
      return [
        { kind: "REVEAL", cardIds: [shown], sourceCardId: source },
        ...(zone ? [{ kind: "PLACE_FIELD" as const, cardId: shown, destination: parseZone(zone), sourceCardId: source, requiresPreviousSuccess: true }] : []),
        { kind: "MARK_EFFECT_USED", key: useKey(source, "spider-nemesis-mysterio-illusion"), requiresPreviousSuccess: true },
      ];
    },
  },
  {
    cardNo: "SP01-003",
    effectId: "phoenix-host-return",
    contract: {
      cost: "retreat-one-own-lv6-battle-character", target: "self-in-retreat-and-post-cost-field-position",
      resolution: "place-self-on-field", duration: "instant",
    },
    label: "凤凰宿主·回归",
    activation: "action",
    sourceZones: ["retreat"],
    ruleRefs: ["301.12", "301.14", "301.32", "304.2", "305.6"],
    canActivate: (state, actor, source) => battleRoles(state, actor).length < battleRoles(state, opponentOf(actor)).length && phoenixCosts(state, actor, source).length > 0,
    targeting: (state, actor, source) => {
      const costs = phoenixCosts(state, actor, source);
      const released = costs.map(id => zoneChoice(fieldZoneOf(state, actor, id)!));
      return { choices: [...costs, ...fieldChoices(state, actor), ...released], min: 2, max: 2,
        prompt: "选择我方战区 1 张 Lv6 角色撤退，并选择此卡的场上落点", choiceKind: "mixed" };
    },
    validateTargets: (state, actor, _source, selected) => {
      const cost = selected.find(id => phoenixCosts(state, actor, _source).includes(id));
      const zone = selected.find(id => id.startsWith("zone:"));
      return cost && zone && (fieldChoices(state, actor).includes(zone) || zoneChoice(fieldZoneOf(state, actor, cost)!) === zone)
        ? null : "必须选择 1 张己方 Lv6 角色及其撤退后可用的场上落点";
    },
    buildOperations: (state, actor, source, selected) => {
      const cost = selected.find(id => battleRoles(state, actor).includes(id))!;
      const destination = parseLocation(selected.find(id => id.startsWith("zone:"))!);
      return ifSuccessful({ kind: "RETREAT", cardIds: [cost] }, placeOnField(source, destination, source));
    },
  },
  {
    cardNo: "SP01-003",
    effectId: "phoenix-host-arrival",
    contract: {
      cost: "resolution-first:retreat-enemy-lv6", target: "one-enemy-lv6-in-battle-and-one-own-hand",
      resolution: "bottom-own-hand-card-then-forbid-self-as-summon-payment", duration: "turn",
    },
    label: "凤凰宿主·降临",
    trigger: "CARD_PLACED_FIELD_BY_EFFECT",
    sourceZones: ["field"],
    ruleRefs: ["301.14", "301.32", "304.1"],
    eventFilter: (_state, _actor, source, context) => {
      const event = eventOf(context, "CARD_PLACED_FIELD_BY_EFFECT");
      return Boolean(event && event.cardId === source && event.fromZone === "retreat");
    },
    condition: (state, actor) => battleRoles(state, opponentOf(actor)).some((id) => effectiveValueV2(state, id, "level") === 6) && state.players[actor].hand.length > 0,
    targeting: (state, actor) => ({ choices: [...battleRoles(state, opponentOf(actor)).filter((id) => effectiveValueV2(state, id, "level") === 6), ...state.players[actor].hand], min: 2, max: 2, prompt: "选择敌方战区 1 张 Lv6 角色撤退，并选择我方 1 张手牌移回卡组底", choiceKind: "mixed" as const }),
    validateTargets: (state, actor, _source, selected) => selected.filter((id) => battleRoles(state, opponentOf(actor)).includes(id) && effectiveValueV2(state, id, "level") === 6).length === 1 && selected.filter((id) => state.players[actor].hand.includes(id)).length === 1 ? null : "必须分别选择敌方 Lv6 角色和己方手牌各 1 张",
    buildOperations: (state, actor, source, selected) => {
      const enemy = selected.find((id) => battleRoles(state, opponentOf(actor)).includes(id))!;
      const hand = selected.find((id) => state.players[actor].hand.includes(id))!;
      return [
        { kind: "RETREAT", cardIds: [enemy] },
        { kind: "MOVE_TO_DECK_BOTTOM", cardId: hand, requiresPreviousSuccess: true },
        { kind: "FORBID_SUMMON_PAYMENT", cardId: source, requiresPreviousSuccess: true },
      ];
    },
  },
  {
    cardNo: "SP01-004",
    effectId: "top-assassin-elektra-arrival",
    contract: {
      cost: "resolution-first:place-self-from-hand", target: "open-battle-zone-and-triggering-enemy-human",
      resolution: "banish-entrant-if-own-daredevil-present", duration: "instant",
    },
    label: "顶级刺客·入场",
    trigger: "CHARACTER_PLACED",
    sourceZones: ["hand"],
    optional: true,
    ruleRefs: ["301.12", "301.15", "301.32", "304.1"],
    eventFilter: (state, actor, _source, context) => {
      const event = eventOf(context, "CHARACTER_PLACED");
      return Boolean(event && event.actor === opponentOf(actor) && effectiveValueV2(state, event.cardId, "level") <= 3 && hasFeature(state, event.cardId, "人类"));
    },
    condition: (state, actor) => openFieldZones(state, actor).length > 0,
    targeting: (state, actor) => ({ choices: openFieldZones(state, actor).map(zoneChoice), min: 1, max: 1, prompt: "选择我方 1 个空战区放置此卡", choiceKind: "field_location" as const }),
    validateTargets: (state, actor, _source, selected) => selected.length === 1 && selected[0].startsWith("zone:") && openFieldZones(state, actor).includes(parseZone(selected[0])) ? null : "必须选择 1 个空战区",
    buildOperations: (state, actor, source, selected, context) => {
      const enemy = eventOf(context, "CHARACTER_PLACED")!.cardId;
      const hasDaredevil = faceUpRoles(state, actor).some((id) => state.cards[id]?.name.includes("夜魔侠"));
      return [{ kind: "PLACE_FIELD", cardId: source, destination: parseZone(selected[0]), sourceCardId: source }, ...(hasDaredevil ? [{ kind: "BANISH" as const, cardIds: [enemy], sourceCardId: source, requiresPreviousSuccess: true }] : [])];
    },
  },
  {
    cardNo: "SP01-004",
    effectId: "top-assassin-elektra-legacy",
    contract: {
      cost: "none", target: "one-own-face-up-field-character",
      resolution: "range-plus-one", duration: "turn",
    },
    label: "顶级刺客·余势",
    trigger: "CARDS_RETREATED",
    sourceZones: ["retreat"],
    ruleRefs: ["301.14", "301.32", "301.41", "304.1"],
    eventFilter: (_state, _actor, source, context) => retreatedFromField(context, source) && eventOf(context, "CARDS_RETREATED")?.reason === "effect",
    condition: (state, actor) => faceUpRoles(state, actor).length > 0,
    targeting: (state, actor) => ({ choices: faceUpRoles(state, actor), min: 1, max: 1, prompt: "选择我方场上 1 张角色，本回合 R+1" }),
    buildOperations: (_state, _actor, source, targets) => [modifier(source, targets[0], "range", 1, "elektra-legacy")],
  },
  {
    cardNo: "SP01-005",
    effectId: "endgame-iron-man-arrival",
    contract: {
      cost: "resolution-first:retreat-all-own-armor-nonempty", target: "own-armor-cards-and-open-battle-zone",
      resolution: "place-self-from-hand", duration: "instant",
    },
    label: "终局之战",
    activation: "response",
    sourceZones: ["hand"],
    ruleRefs: ["301.12", "301.14", "301.32", "304.2", "305.6"],
    canActivate: (state, actor, source) => openFieldZones(state, actor).length > 0
      && allFaceUpCards(state, actor).some(id => state.cards[id]?.name.includes("装甲"))
      && !conflictsWithUniqueV2(state, actor, source),
    targeting: (state, actor) => ({ choices: openFieldZones(state, actor).map(zoneChoice), min: 1, max: 1, prompt: "选择我方 1 个破绽放置此卡", choiceKind: "field_location" as const }),
    validateTargets: (state, actor, _source, selected) => selected.length === 1 && selected[0].startsWith("zone:") && openFieldZones(state, actor).includes(parseZone(selected[0])) ? null : "必须选择我方 1 个破绽",
    buildOperations: (state, actor, source, selected) => {
      const armors = allFaceUpCards(state, actor).filter((id) => state.cards[id]?.name.includes("装甲"));
      if (!armors.length) return []; // 301.46.b: zero cannot satisfy “If you do”.
      return ifSuccessful({ kind: "RETREAT", cardIds: armors },
        { kind: "PLACE_FIELD", cardId: source, destination: parseZone(selected[0]), sourceCardId: source });
    },
  },
  {
    cardNo: "SP01-006",
    effectId: "spider-nemesis-red-goblin",
    contract: {
      cost: "banish-self-and-one-other-own-face-up-card", target: "enemy-in-battle-at-combined-level",
      resolution: "banish-matching-enemy", duration: "instant",
    },
    label: "蜘蛛宿敌·红魔",
    activation: "action",
    usage: "turn_once",
    sourceZones: ["field"],
    ruleRefs: ["301.15", "301.25", "301.32", "304.2"],
    canActivate: (state, actor, source) => {
      if (state.usage.effectUseKeysThisTurn.includes(useKey(source, "spider-nemesis-red-goblin"))) return false;
      const others = allFaceUpCards(state, actor).filter((id) => id !== source);
      const enemies = battleRoles(state, opponentOf(actor));
      return others.some((other) => enemies.some((enemy) => effectiveValueV2(state, enemy, "level") === effectiveValueV2(state, source, "level") + effectiveValueV2(state, other, "level")));
    },
    targeting: (state, actor, source) => {
      const others = allFaceUpCards(state, actor).filter((id) => id !== source);
      const sums = new Set(others.map((id) => effectiveValueV2(state, source, "level") + effectiveValueV2(state, id, "level")));
      const enemies = battleRoles(state, opponentOf(actor)).filter((id) => sums.has(effectiveValueV2(state, id, "level")));
      return { choices: [...others, ...enemies], min: 2, max: 2, prompt: "选择我方另 1 张场上角色或结附卡，并选择敌方战区 1 张 Lv 等于裁剪合计值的角色", choiceKind: "mixed" as const };
    },
    validateTargets: (state, actor, source, selected) => {
      const others = selected.filter((id) => id !== source && allFaceUpCards(state, actor).includes(id));
      const enemies = selected.filter((id) => battleRoles(state, opponentOf(actor)).includes(id));
      if (others.length !== 1 || enemies.length !== 1) return "必须分别选择己方其他场上卡和敌方战区角色各 1 张";
      const total = effectiveValueV2(state, source, "level") + effectiveValueV2(state, others[0], "level");
      return effectiveValueV2(state, enemies[0], "level") === total ? null : "敌方角色 Lv 必须等于本效果裁剪卡牌的 Lv 合计";
    },
    buildOperations: (state, actor, source, selected) => {
      const other = selected.find((id) => id !== source && allFaceUpCards(state, actor).includes(id))!;
      const enemy = selected.find((id) => battleRoles(state, opponentOf(actor)).includes(id))!;
      return [{ kind: "BANISH", cardIds: [source, other], sourceCardId: source }, { kind: "BANISH", cardIds: [enemy], sourceCardId: source, requiresPreviousSuccess: true }, { kind: "MARK_EFFECT_USED", key: useKey(source, "spider-nemesis-red-goblin"), requiresPreviousSuccess: true }];
    },
  },
  {
    cardNo: "SP01-007",
    effectId: "spider-companion-flower-web-boost",
    contract: {
      cost: "resolution-first:boost-own-character", target: "one-own-face-up-field-character",
      resolution: "power-plus-2000-then-retreat-self", duration: "turn",
    },
    label: "蜘蛛伴侣·花网",
    activation: "response",
    usage: "turn_once",
    sourceZones: ["field", "base", "attachment"],
    ruleRefs: ["301.14", "301.25", "301.32", "301.41", "304.2", "305.4"],
    canActivate: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "spider-companion-flower-web-boost")) && faceUpRoles(state, actor).length > 0,
    targeting: (state, actor) => ({ choices: faceUpRoles(state, actor), min: 1, max: 1, prompt: "选择我方场上 1 张角色，本回合战力 +2000" }),
    buildOperations: (_state, _actor, source, targets) => [{ ...modifier(source, targets[0], "power", 2000, "flower-web-boost") }, { kind: "RETREAT", cardIds: [source], requiresPreviousSuccess: true }, { kind: "MARK_EFFECT_USED", key: useKey(source, "spider-companion-flower-web-boost"), requiresPreviousSuccess: true }],
  },
  {
    cardNo: "SP01-008",
    effectId: "spider-companion-silver-sable-draw",
    contract: {
      cost: "retreat-one-own-base-card-including-covered", target: "controller",
      resolution: "draw-one-after-retreat", duration: "instant",
    },
    label: "蜘蛛伴侣·西尔弗",
    trigger: "CARDS_RETREATED",
    sourceZones: ["field", "base"],
    optional: true,
    usage: "turn_once",
    ruleRefs: ["301.13", "301.14", "301.32", "304.1", "305.6"],
    eventFilter: (state, actor, _source, context) => {
      const event = eventOf(context, "CARDS_RETREATED");
      return Boolean(event?.fromFieldCardIds?.some((id) => (event.previousControllers?.[id] ?? state.cards[id]?.owner) === actor && hasFeature(state, id, "人类")));
    },
    condition: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "spider-companion-silver-sable-draw")) && state.players[actor].baseCards.length + state.players[actor].baseCovered.length > 0 && state.players[actor].deck.length > 0,
    targeting: (state, actor) => ({ choices: [...state.players[actor].baseCards, ...state.players[actor].baseCovered], min: 1, max: 1, prompt: "选择我方基地 1 张卡撤退；如此做后抽 1 张" }),
    buildOperations: retreatThenDrawOne("spider-companion-silver-sable-draw"),
  },
  {
    cardNo: "SP01-009",
    effectId: "spider-ally-black-panther-rebind",
    contract: {
      cost: "none", target: "own-attachment-and-new-host",
      resolution: "reattach-to-self-or-from-self-to-own-battle-character", duration: "instant",
    },
    label: "蜘蛛战友·黑豹",
    activation: "action",
    usage: "turn_once",
    sourceZones: ["field"],
    ruleRefs: ["301.25", "301.32", "304.2"],
    canActivate: (state, actor, source) => {
      if (state.usage.effectUseKeysThisTurn.includes(useKey(source, "spider-ally-black-panther-rebind"))) return false;
      const sourceAttached = state.attachments[source] ?? [];
      const otherAttached = attachmentCards(state, actor).filter((id) => !sourceAttached.includes(id));
      return otherAttached.length > 0 || (sourceAttached.length > 0 && battleRoles(state, actor).some((id) => id !== source));
    },
    targeting: (state, actor, source) => ({ choices: [...attachmentCards(state, actor), ...battleRoles(state, actor)], min: 2, max: 2, prompt: "选择 1 张结附卡及合法的新宿主", choiceKind: "mixed" as const }),
    validateTargets: (state, actor, source, selected) => {
      const attached = selected.filter((id) => attachmentCards(state, actor).includes(id));
      const hosts = selected.filter((id) => battleRoles(state, actor).includes(id));
      if (attached.length !== 1 || hosts.length !== 1) return "必须选择 1 张结附卡和 1 张战区宿主";
      const currentHost = Object.entries(state.attachments).find(([, cards]) => cards.includes(attached[0]))?.[0];
      const destination = hosts[0];
      const legalToSource = destination === source && currentHost !== source;
      const legalFromSource = currentHost === source && destination !== source;
      return legalToSource || legalFromSource ? null : "只能把其他结附卡移到此卡，或把此卡的结附卡移给其他战区角色";
    },
    buildOperations: (state, actor, source, selected) => {
      const attached = selected.find((id) => attachmentCards(state, actor).includes(id))!;
      const host = selected.find((id) => battleRoles(state, actor).includes(id))!;
      return [{ kind: "ATTACH", cardId: attached, hostCardId: host, sourceCardId: source }, { kind: "MARK_EFFECT_USED", key: useKey(source, "spider-ally-black-panther-rebind"), requiresPreviousSuccess: true }];
    },
  },
  {
    cardNo: "SP01-009",
    effectId: "spider-ally-black-panther-mill",
    contract: {
      cost: "none", target: "opponent-deck-top-two",
      resolution: "discard-top-two", duration: "instant",
    },
    label: "蜘蛛战友·黑豹舍弃",
    trigger: "CARD_ATTACHED",
    sourceZones: ["field"],
    ruleRefs: ["301.13", "301.25", "301.32", "304.1"],
    eventFilter: (_state, _actor, source, context) => {
      const event = eventOf(context, "CARD_ATTACHED");
      return Boolean(event && event.hostCardId === source && event.sourceCardId === source);
    },
    // 304.1: resolve as far as possible. The discard atom handles a last card and deck-out.
    condition: (state, actor) => state.players[opponentOf(actor)].deck.length > 0,
    buildOperations: (_state, actor) => [{ kind: "DISCARD_DECK_TOP", actor: opponentOf(actor), count: 2 }],
  },
  {
    cardNo: "SP01-010",
    effectId: "spider-ally-jessica-random-reveal",
    contract: {
      cost: "none", target: "one-random-enemy-hand-card",
      resolution: "reveal-random-card-with-source", duration: "instant",
    },
    label: "蜘蛛战友·杰西卡随机展示",
    activation: "action",
    usage: "turn_once",
    sourceZones: ["field"],
    ruleRefs: ["301.12", "301.28", "301.32", "304.2", "305.6"],
    canActivate: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "spider-ally-jessica-random-reveal")) && state.players[opponentOf(actor)].hand.length > 0,
    buildOperations: (_state, actor, source) => [
      { kind: "REVEAL_RANDOM_HAND", actor: opponentOf(actor), count: 1, sourceCardId: source },
      { kind: "MARK_EFFECT_USED", key: useKey(source, "spider-ally-jessica-random-reveal"), requiresPreviousSuccess: true },
    ],
  },
  {
    cardNo: "SP01-010",
    effectId: "spider-ally-jessica-cover",
    contract: {
      cost: "none", target: "own-retreat-character-at-revealed-level",
      resolution: "place-face-down-in-own-base", duration: "instant",
    },
    label: "蜘蛛战友·杰西卡盖放",
    trigger: "CARDS_REVEALED",
    sourceZones: ["field"],
    ruleRefs: ["301.12", "301.28", "301.32", "304.1"],
    eventFilter: (_state, _actor, source, context) => eventOf(context, "CARDS_REVEALED")?.sourceCardId === source,
    condition: (state, actor, _source, context) => {
      const shown = eventOf(context, "CARDS_REVEALED")?.cards[0]?.instanceId;
      return Boolean(shown && state.players[actor].baseCards.length + state.players[actor].baseCovered.length < 6
        && state.players[actor].retreat.some((id) => effectiveValueV2(state, id, "level") === effectiveValueV2(state, shown, "level")));
    },
    targeting: (state, actor, _source, context) => {
      const shown = eventOf(context, "CARDS_REVEALED")!.cards[0].instanceId;
      return { choices: state.players[actor].retreat.filter((id) => effectiveValueV2(state, id, "level") === effectiveValueV2(state, shown, "level")), min: 1, max: 1, prompt: "选择我方撤退区 1 张与展示手牌 Lv 相同的角色，盖放进我方基地" };
    },
    buildOperations: (_state, _actor, _source, selected) => [{ kind: "MOVE_TO_BASE", cardId: selected[0], face: "down" }],
  },
  {
    cardNo: "SP01-011",
    effectId: "killing-intent-hulk",
    contract: {
      cost: "discard-hand-equal-to-enemy-battle-count", target: "self",
      resolution: "gain-level-and-range-per-enemy-and-1000-power-each", duration: "turn",
    },
    label: "杀意解放",
    activation: "action",
    usage: "turn_once",
    sourceZones: ["field"],
    ruleRefs: ["301.13", "301.32", "301.41", "304.2"],
    canActivate: (state, actor, source) => {
      const count = battleRoles(state, opponentOf(actor)).length;
      return !state.usage.effectUseKeysThisTurn.includes(useKey(source, "killing-intent-hulk")) && state.players[actor].hand.length >= count;
    },
    targeting: (state, actor) => {
      const count = battleRoles(state, opponentOf(actor)).length;
      return { choices: state.players[actor].hand, min: count, max: count, prompt: count > 0 ? `选择 ${count} 张手牌舍弃` : "敌方战区没有角色，无需舍弃手牌" };
    },
    buildOperations: (state, actor, source, selected) => {
      const count = battleRoles(state, opponentOf(actor)).length;
      const bonuses: AtomicOperationV2[] = [
        modifier(source, source, "level", count, "killing-intent-level"),
        modifier(source, source, "range", count, "killing-intent-range"),
        modifier(source, source, "power", count * 1000, "killing-intent-power"),
        { kind: "MARK_EFFECT_USED", key: useKey(source, "killing-intent-hulk") },
      ];
      return count ? ifSuccessful({ kind: "DISCARD", cardIds: [...selected] }, ...bonuses) : bonuses;
    },
  },
  {
    cardNo: "SP01-012",
    effectId: "spider-ally-magik",
    contract: {
      cost: "retreat-one-own-human-in-battle", target: "enemy-lv3-or-lower-in-battle-if-outnumbered-after-retreat",
      resolution: "banish-enemy-if-outnumbered", duration: "instant",
    },
    label: "蜘蛛战友·秘客",
    activation: "action",
    usage: "turn_once",
    sourceZones: ["field"],
    ruleRefs: ["301.14", "301.15", "301.32", "304.2", "305.6"],
    canActivate: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "spider-ally-magik")) && battleRoles(state, actor).some((id) => hasFeature(state, id, "人类")),
    targeting: (state, actor, source) => {
      const costs = battleRoles(state, actor).filter((id) => hasFeature(state, id, "人类"));
      const afterCostIsFewer = battleRoles(state, actor).length - 1 < battleRoles(state, opponentOf(actor)).length;
      const enemies = afterCostIsFewer ? battleRoles(state, opponentOf(actor)).filter(effectTargetFilter(state, source)).filter((id) => effectiveValueV2(state, id, "level") <= 3) : [];
      return { choices: [...costs, ...enemies], min: 1, max: enemies.length ? 2 : 1, prompt: enemies.length ? "选择己方 1 张【人类】角色撤退；并选择敌方 1 张 Lv3 或以下角色裁剪" : "选择己方战区 1 张【人类】角色撤退", choiceKind: "mixed" as const };
    },
    validateTargets: (state, actor, source, selected) => {
      const costs = selected.filter((id) => battleRoles(state, actor).includes(id) && hasFeature(state, id, "人类"));
      const afterCostIsFewer = battleRoles(state, actor).length - 1 < battleRoles(state, opponentOf(actor)).length;
      const legalEnemies = battleRoles(state, opponentOf(actor)).filter(effectTargetFilter(state, source)).filter((id) => effectiveValueV2(state, id, "level") <= 3);
      const enemies = selected.filter((id) => legalEnemies.includes(id));
      if (costs.length !== 1) return "必须选择己方 1 张【人类】角色撤退";
      if (afterCostIsFewer && legalEnemies.length > 0) return enemies.length === 1 && selected.length === 2 ? null : "我方角色较少时必须选择敌方 1 张 Lv3 或以下角色";
      return selected.length === 1 ? null : "当前不处理敌方裁剪目标";
    },
    buildOperations: (state, actor, source, selected) => {
      const cost = selected.find((id) => battleRoles(state, actor).includes(id))!;
      const enemy = selected.find((id) => battleRoles(state, opponentOf(actor)).includes(id));
      return [{ kind: "RETREAT", cardIds: [cost] }, ...(enemy ? [{ kind: "BANISH" as const, cardIds: [enemy], sourceCardId: source, requiresPreviousSuccess: true }] : []), { kind: "MARK_EFFECT_USED", key: useKey(source, "spider-ally-magik"), requiresPreviousSuccess: true }];
    },
  },
  {
    cardNo: "SP01-014",
    effectId: "shadow-rescue-follow-retreat",
    contract: {
      cost: "none", target: "one-own-lv3-or-lower-web-in-retreat-or-void",
      resolution: "place-face-up-in-own-base", duration: "instant",
    },
    label: "暗影救援·跟随撤退",
    trigger: "CARDS_RETREATED",
    sourceZones: ["retreat"],
    ruleRefs: ["301.14", "301.25", "301.32", "304.1"],
    eventFilter: followedHostToRetreat,
    condition: (state, actor) => state.players[actor].baseCards.length + state.players[actor].baseCovered.length < 6
      && [...state.players[actor].retreat, ...state.players[actor].void].some((id) => effectiveValueV2(state, id, "level") <= 3 && hasFeature(state, id, "蛛网")),
    targeting: (state, actor) => ({ choices: [...state.players[actor].retreat, ...state.players[actor].void].filter((id) => effectiveValueV2(state, id, "level") <= 3 && hasFeature(state, id, "蛛网")), min: 1, max: 1, prompt: "选择我方撤退区或虚空区 1 张 Lv3 或以下【蛛网】角色，放置进我方基地" }),
    buildOperations: (_state, _actor, _source, selected) => [{ kind: "MOVE_TO_BASE", cardId: selected[0], face: "up" }],
  },
  {
    cardNo: "SP01-014",
    effectId: "shadow-rescue-covered-return",
    contract: {
      cost: "discard-self-from-hand", target: "one-own-covered-base-card",
      resolution: "return-to-hand", duration: "instant",
    },
    label: "暗影救援·回收盖卡",
    activation: "action",
    sourceZones: ["hand"],
    ruleRefs: ["301.13", "301.14", "301.32", "304.2"],
    canActivate: (state, actor) => state.players[actor].baseCovered.length > 0,
    targeting: (state, actor) => ({ choices: state.players[actor].baseCovered, min: 1, max: 1, prompt: "舍弃此卡，并选择我方基地 1 张盖卡移回手牌" }),
    buildOperations: (_state, _actor, source, selected) => [
      { kind: "DISCARD", cardIds: [source] },
      { kind: "RETURN_TO_HAND", cardIds: [selected[0]], requiresPreviousSuccess: true },
    ],
  },
  {
    cardNo: "SP01-015",
    effectId: "destiny-pull-attack-mill",
    contract: {
      cost: "none", target: "both-decks-top-one",
      resolution: "banish-own-top-then-opponent-top", duration: "instant",
    },
    label: "命运牵引·攻击裁剪",
    trigger: "ATTACK_DECLARED",
    sourceZones: ["attachment"],
    optional: true,
    ruleRefs: ["301.15", "301.25", "301.32", "304.1", "305.6"],
    eventFilter: hostAttacked,
    buildOperations: banishBothDeckTops(1),
  },
  {
    cardNo: "SP01-015",
    effectId: "destiny-pull-web-placement-mill",
    contract: {
      cost: "none", target: "both-decks-top-three",
      resolution: "banish-own-top-three-then-opponent-top-three", duration: "instant",
    },
    label: "命运牵引·蛛网放置裁剪",
    trigger: "CARD_PLACED_FIELD_BY_EFFECT",
    sourceZones: ["field"],
    optional: true,
    ruleRefs: ["301.15", "301.23", "301.32", "304.1", "305.6"],
    eventFilter: (state, _actor, source, context) => {
      const event = eventOf(context, "CARD_PLACED_FIELD_BY_EFFECT");
      return Boolean(event?.cardId === source && event.sourceCardId && hasFeature(state, event.sourceCardId, "蛛网"));
    },
    buildOperations: banishBothDeckTops(3),
  },
  {
    cardNo: "SP01-016",
    effectId: "spider-ally-luke-cage",
    contract: {
      cost: "none", target: "self-and-one-enemy-face-up-field-character",
      resolution: "self-range-plus-one-and-enemy-power-minus-500", duration: "turn",
    },
    label: "蜘蛛战友·卢克·凯奇",
    trigger: "CARDS_PLACED_IN_BASE",
    sourceZones: ["field"],
    usage: "turn_once",
    ruleRefs: ["301.12", "301.32", "301.41", "304.1"],
    eventFilter: (_state, actor, _source, context) => eventOf(context, "CARDS_PLACED_IN_BASE")?.actor === actor,
    allowNoTargets: true,
    condition: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "spider-ally-luke-cage")),
    targeting: (state, actor) => ({ choices: faceUpRoles(state, opponentOf(actor)), min: faceUpRoles(state, opponentOf(actor)).length ? 1 : 0, max: 1, prompt: "选择敌方场上 1 张角色，本回合战力 -500" }),
    buildOperations: (_state, _actor, source, targets) => [modifier(source, source, "range", 1, "luke-cage-range"), ...(targets.length ? [modifier(source, targets[0], "power", -500, "luke-cage-power")] : []), { kind: "MARK_EFFECT_USED", key: useKey(source, "spider-ally-luke-cage") }],
  },
  {
    cardNo: "SP01-019",
    effectId: "spider-companion-silver-sable-flank",
    contract: {
      cost: "retreat-self-and-other-own-flank-with-range-at-least-two", target: "one-enemy-flank-or-rear-lv5-or-lower",
      resolution: "retreat-enemy", duration: "instant",
    },
    label: "蜘蛛伴侣·银貂侧翼协攻",
    activation: "action",
    usage: "turn_once",
    sourceZones: ["field"],
    ruleRefs: ["301.14", "301.32", "301.41", "304.2"],
    canActivate: (state, actor, source) => {
      const onFlank = state.players[actor].field.flankLeft.includes(source) || state.players[actor].field.flankRight.includes(source);
      const partner = [...state.players[actor].field.flankLeft, ...state.players[actor].field.flankRight].some((id) => id !== source && effectiveValueV2(state, id, "range") >= 2);
      const enemy = [...state.players[opponentOf(actor)].field.flankLeft, ...state.players[opponentOf(actor)].field.flankRight, ...state.players[opponentOf(actor)].field.rear].some((id) => effectiveValueV2(state, id, "level") <= 5);
      return onFlank && partner && enemy && !state.usage.effectUseKeysThisTurn.includes(useKey(source, "spider-companion-silver-sable-flank"));
    },
    targeting: (state, actor, source) => ({
      choices: [
        ...[...state.players[actor].field.flankLeft, ...state.players[actor].field.flankRight].filter((id) => id !== source && effectiveValueV2(state, id, "range") >= 2),
        ...[...state.players[opponentOf(actor)].field.flankLeft, ...state.players[opponentOf(actor)].field.flankRight, ...state.players[opponentOf(actor)].field.rear].filter((id) => effectiveValueV2(state, id, "level") <= 5),
      ],
      min: 2,
      max: 2,
      prompt: "选择我方另一张侧翼 R2 或以上角色，与此卡一同撤退；再选择敌方侧翼或后卫 1 张 Lv5 或以下角色",
      choiceKind: "mixed" as const,
    }),
    validateTargets: (state, actor, source, selected) => {
      const partner = selected.filter((id) => id !== source && [...state.players[actor].field.flankLeft, ...state.players[actor].field.flankRight].includes(id) && effectiveValueV2(state, id, "range") >= 2);
      const enemy = selected.filter((id) => [...state.players[opponentOf(actor)].field.flankLeft, ...state.players[opponentOf(actor)].field.flankRight, ...state.players[opponentOf(actor)].field.rear].includes(id) && effectiveValueV2(state, id, "level") <= 5);
      return partner.length === 1 && enemy.length === 1 ? null : "必须分别选择合法的我方侧翼角色与敌方侧翼/后卫角色";
    },
    buildOperations: (state, actor, source, selected) => {
      const partner = selected.find((id) => [...state.players[actor].field.flankLeft, ...state.players[actor].field.flankRight].includes(id))!;
      const enemy = selected.find((id) => [...state.players[opponentOf(actor)].field.flankLeft, ...state.players[opponentOf(actor)].field.flankRight, ...state.players[opponentOf(actor)].field.rear].includes(id))!;
      return [{ kind: "RETREAT", cardIds: [source, partner] }, { kind: "RETREAT", cardIds: [enemy], requiresPreviousSuccess: true }, { kind: "MARK_EFFECT_USED", key: useKey(source, "spider-companion-silver-sable-flank"), requiresPreviousSuccess: true }];
    },
  },
  {
    cardNo: "SP01-020",
    effectId: "spider-nemesis-tarantula-cover",
    contract: {
      cost: "resolution-first:cover-enemy-base-human", target: "one-enemy-base-human-at-most-self-level",
      resolution: "cover-target-then-self", duration: "instant",
    },
    label: "蜘蛛宿敌·狼蛛盖伏",
    activation: "action",
    usage: "turn_once",
    sourceZones: ["base"],
    ruleRefs: ["301.12", "301.32", "304.2"],
    canActivate: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "spider-nemesis-tarantula-cover"))
      && state.players[opponentOf(actor)].baseCards.some((id) => effectiveValueV2(state, id, "level") <= effectiveValueV2(state, source, "level") && hasFeature(state, id, "人类")),
    targeting: (state, actor, source) => ({ choices: state.players[opponentOf(actor)].baseCards.filter((id) => effectiveValueV2(state, id, "level") <= effectiveValueV2(state, source, "level") && hasFeature(state, id, "人类")), min: 1, max: 1, prompt: "选择敌方基地 1 张 Lv 不高于此卡的【人类】角色盖伏" }),
    buildOperations: (_state, _actor, source, selected) => [{ kind: "COVER", cardId: selected[0] }, { kind: "COVER", cardId: source, requiresPreviousSuccess: true }, { kind: "MARK_EFFECT_USED", key: useKey(source, "spider-nemesis-tarantula-cover"), requiresPreviousSuccess: true }],
  },
];
