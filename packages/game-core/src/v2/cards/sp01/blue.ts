import { conflictsWithUniqueV2 } from "../../effects/keywords";
import { sourcePlaced } from "../../effects/sourceEvents";
import { movableToBase } from "../../effects/battleBaseTargets";
import { occupiedBaseSlots } from "../../effects/baseCards";
import {
  battleRoles,
  eventOf,
  faceUpRoles,
  hasFeature,
  openFieldZones,
  opponentOf,
  parseFieldZone as parseZone,
  useKey,
  zoneChoice,
} from "../../effects/selectors";
import type { AtomicOperationV2, GameStateV2, PlayerIndex } from "../../model";
import { effectiveValueV2 } from "../../effects/effectiveValues";
import { type EffectDefinitionV2 } from "../../effects/registry";

import { machineContinuation, allFaceUpCards, modifier, type TriggerFilter, sourceSummoned, stateRetreatBySource, retreatThenDrawOne } from "./mechanisms";

const sourceMoved: TriggerFilter = (_state, _actor, source, context) =>
  eventOf(context, "BATTLE_BASE_MOVED")?.cardId === source;

function boostSelfAfterSuccess(source: string, amount: number, prefix: "electro" | "chaos-entropy"): AtomicOperationV2[] {
  return [
    { ...modifier(source, source, "range", amount, `${prefix}-range`), requiresPreviousSuccess: true },
    { ...modifier(source, source, "power", amount * 1000, `${prefix}-power`), requiresPreviousSuccess: true },
  ];
}

function devourTargets(state: GameStateV2, actor: PlayerIndex) {
  return state.players[opponentOf(actor)].retreat.filter(id =>
    effectiveValueV2(state, id, "level") === 3 && hasFeature(state, id, "人类") && !conflictsWithUniqueV2(state, actor, id));
}

// 301.28 / 304.1.d: the reveal is mandatory even when the second clause cannot resolve.
// Only Lizard's explicit reveal compares the printed Lv. A set card stays face down.
function lizardChoices(state: GameStateV2, actor: PlayerIndex) {
  const { baseCovered, retreat } = state.players[actor];
  const printedLevel = (id: string) => state.cards[id].level;
  const levels = new Set(baseCovered.map(printedLevel));
  const matches = occupiedBaseSlots(state, actor) < 6
    ? retreat.filter(id => levels.has(printedLevel(id))) : [];
  const available = new Set(matches.map(printedLevel));
  return { baseCovered, matches, requiresMatch: (id: string) => available.has(printedLevel(id)) };
}

export const blueEffects: EffectDefinitionV2[] = [
  {
    cardNo: "SP01-041",
    effectId: "spider-nemesis-octopus-victory",
    contract: {
      cost: "resolution-first:move-enemy-to-base", target: "movable-enemy-in-battle-with-power-at-most-4000",
      resolution: "banish-moved-enemy-if-machine-present", duration: "instant",
    },
    label: "蜘蛛宿敌·章鱼博士战胜",
    trigger: "CHARACTER_BATTLE_RESOLVED",
    sourceZones: ["field"],
    ruleRefs: ["301.15", "301.20", "301.23", "301.32", "304.1"],
    eventFilter: (_state, _actor, source, context) => eventOf(context, "CHARACTER_BATTLE_RESOLVED")?.winnerCardId === source,
    condition: (state, actor) => movableToBase(state, opponentOf(actor)).some((id) => effectiveValueV2(state, id, "power") <= 4000),
    targeting: (state, actor) => ({ choices: movableToBase(state, opponentOf(actor)).filter((id) => effectiveValueV2(state, id, "power") <= 4000), min: 1, max: 1, prompt: "选择敌方战区 1 张战力 4000 或以下角色移动至敌方基地" }),
    buildOperations: (state, _actor, source, selected) => {
      const machinePresent = allFaceUpCards(state, 0).some((id) => hasFeature(state, id, "机械")) || allFaceUpCards(state, 1).some((id) => hasFeature(state, id, "机械"));
      return [{ kind: "MOVE_BATTLE_BASE", cardId: selected[0], destination: "base" }, ...(machinePresent ? [{ kind: "BANISH" as const, cardIds: [selected[0]], sourceCardId: source, requiresPreviousSuccess: true }] : [])];
    },
  },
  {
    cardNo: "SP01-042",
    effectId: "spider-nemesis-green-goblin-infiltrate",
    contract: {
      cost: "banish-own-deck-top-one", target: "controller-and-self",
      resolution: "draw-two-then-move-self-to-enemy-base", duration: "instant",
    },
    label: "蜘蛛宿敌·绿魔潜入",
    activation: "action",
    usage: "turn_once",
    sourceZones: ["field"],
    ruleRefs: ["301.12", "301.15", "301.23", "301.32", "304.2"],
    canActivate: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "spider-nemesis-green-goblin-infiltrate"))
      && state.players[actor].deck.length > 0 && occupiedBaseSlots(state, opponentOf(actor)) < 6,
    buildOperations: (_state, actor, source) => [{ kind: "BANISH_DECK_TOP", actor, count: 1, sourceCardId: source }, { kind: "DRAW", actor, count: 2, sourceCardId: source, requiresPreviousSuccess: true }, { kind: "MOVE_TO_BASE", cardId: source, face: "up", controller: opponentOf(actor), sourceCardId: source, requiresPreviousSuccess: true }, { kind: "MARK_EFFECT_USED", key: useKey(source, "spider-nemesis-green-goblin-infiltrate"), requiresPreviousSuccess: true }],
  },
  {
    cardNo: "SP01-042",
    effectId: "spider-nemesis-green-goblin-bottom-banish",
    contract: {
      cost: "none", target: "controller-deck-bottom-three",
      resolution: "banish-bottom-three", duration: "instant",
    },
    label: "蜘蛛宿敌·绿魔卡组底裁剪",
    trigger: "TURN_STARTED",
    sourceZones: ["field", "base"],
    usage: "turn_once",
    ruleRefs: ["301.15", "301.32", "304.1"],
    eventFilter: (state, actor, source, context) => eventOf(context, "TURN_STARTED")?.actor === actor && state.cards[source]?.owner !== actor,
    condition: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "spider-nemesis-green-goblin-bottom-banish")) && state.players[actor].deck.length > 0,
    buildOperations: (state, actor, source) => [{ kind: "BANISH", cardIds: state.players[actor].deck.slice(-3), sourceCardId: source }, { kind: "MARK_EFFECT_USED", key: useKey(source, "spider-nemesis-green-goblin-bottom-banish"), requiresPreviousSuccess: true }],
  },
  {
    cardNo: "SP01-043",
    effectId: "spider-nemesis-kingpin",
    contract: {
      cost: "discard-one-hand", target: "optional-other-nemesis-in-hand-and-open-battle-zone",
      resolution: "place-nemesis-if-chosen", duration: "instant",
    },
    label: "蜘蛛宿敌·金并援军",
    activation: "response",
    usage: "turn_once",
    sourceZones: ["field"],
    ruleRefs: ["301.12", "301.13", "301.32", "304.2", "305.6"],
    canActivate: (state, actor, source) => state.players[actor].field.rear.includes(source) && !state.usage.effectUseKeysThisTurn.includes(useKey(source, "spider-nemesis-kingpin")) && state.players[actor].hand.length > 0,
    targeting: (state, actor) => ({ choices: [...state.players[actor].hand, ...openFieldZones(state, actor).map(zoneChoice)], min: 1, max: 3, prompt: "选择 1 张手牌舍弃；可再选择另一张名称含【宿敌】的手牌及其放置战区", choiceKind: "mixed" as const }),
    validateTargets: (state, actor, _source, selected) => {
      const hand = selected.filter((id) => state.players[actor].hand.includes(id));
      const zones = selected.filter((id) => id.startsWith("zone:") && openFieldZones(state, actor).includes(parseZone(id)));
      if (hand.length === 1 && zones.length === 0) return null;
      if (hand.length === 2 && new Set(hand).size === 2 && zones.length === 1 && hand.some((id) => state.cards[id]?.name.includes("宿敌"))) return null;
      return "必须选择 1 张手牌舍弃；若放置援军，还需选择另一张【宿敌】手牌和 1 个空战区";
    },
    buildOperations: (state, actor, source, selected) => {
      const hand = selected.filter((id) => state.players[actor].hand.includes(id));
      const reinforcement = hand.length === 2 ? hand.find((id) => state.cards[id]?.name.includes("宿敌")) : undefined;
      const discard = reinforcement ? hand.find((id) => id !== reinforcement)! : hand[0];
      const zone = selected.find((id) => id.startsWith("zone:"));
      return [{ kind: "DISCARD", cardIds: [discard] }, ...(reinforcement && zone ? [{ kind: "PLACE_FIELD" as const, cardId: reinforcement, destination: parseZone(zone), sourceCardId: source, requiresPreviousSuccess: true }] : []), { kind: "MARK_EFFECT_USED", key: useKey(source, "spider-nemesis-kingpin"), requiresPreviousSuccess: true }];
    },
  },
  {
    cardNo: "SP01-044",
    effectId: "spider-nemesis-electro-arrival",
    contract: {
      cost: "resolution-first:cover-base-character", target: "one-original-lv3-or-lower-in-either-base-and-self",
      resolution: "self-range-plus-three-and-power-plus-3000", duration: "turn",
    },
    label: "蜘蛛宿敌·电王入场",
    trigger: "CHARACTER_PLACED",
    sourceZones: ["field"],
    optional: true,
    ruleRefs: ["301.12", "301.32", "301.41", "304.1", "305.6"],
    eventFilter: sourcePlaced,
    condition: (state) => state.players.flatMap((player) => player.baseCards).some((id) => state.cards[id]?.level <= 3),
    targeting: (state) => ({ choices: state.players.flatMap((player) => player.baseCards).filter((id) => state.cards[id]?.level <= 3), min: 1, max: 1, prompt: "选择任一基地 1 张原本 Lv3 或以下角色盖伏" }),
    buildOperations: (_state, _actor, source, selected) => [
      { kind: "COVER", cardId: selected[0] },
      ...boostSelfAfterSuccess(source, 3, "electro"),
    ],
  },
  {
    cardNo: "SP01-046",
    effectId: "chaos-entropy-arrival",
    contract: {
      cost: "resolution-first:banish-enemy-base-character", target: "enemy-base-level-at-most-own-covered-count-and-self",
      resolution: "gain-one-range-and-1000-power-per-own-covered-card", duration: "turn",
    },
    label: "混沌熵增·入场",
    trigger: "CHARACTER_PLACED",
    sourceZones: ["field"],
    ruleRefs: ["301.15", "301.32", "301.41", "304.1"],
    eventFilter: sourcePlaced,
    condition: (state, actor) => {
      const x = state.players[actor].baseCovered.length;
      return state.players[opponentOf(actor)].baseCards.some((id) => effectiveValueV2(state, id, "level") <= x);
    },
    targeting: (state, actor) => {
      const x = state.players[actor].baseCovered.length;
      return { choices: state.players[opponentOf(actor)].baseCards.filter((id) => effectiveValueV2(state, id, "level") <= x), min: 1, max: 1, prompt: `选择敌方基地 1 张 Lv${x} 或以下角色裁剪` };
    },
    buildOperations: (state, actor, source, selected) => [
      { kind: "BANISH", cardIds: [selected[0]], sourceCardId: source },
      ...boostSelfAfterSuccess(source, state.players[actor].baseCovered.length, "chaos-entropy"),
    ],
  },
  {
    cardNo: "SP01-047",
    effectId: "symbiote-god-knull-arrival",
    destinationHint: "distinct-names-zone",
    contract: {
      cost: "resolution-first:place-self-from-hand", target: "open-battle-zone-and-any-distinct-name-symbiotes-in-own-retreat",
      resolution: "attach-selected-symbiotes-to-self", duration: "instant",
    },
    label: "共生体之神·纳尔降临",
    activation: "action",
    sourceZones: ["hand"],
    ruleRefs: ["301.12", "301.13", "301.25", "301.32", "304.2", "305.6"],
    canActivate: (state, actor, source) => openFieldZones(state, actor).length > 0 && !conflictsWithUniqueV2(state, actor, source) && state.players[actor].retreat.filter((id) => hasFeature(state, id, "共生体")).length >= 4,
    targeting: (state, actor) => {
      const symbiotes = state.players[actor].retreat.filter(id => hasFeature(state, id, "共生体") && !conflictsWithUniqueV2(state, actor, id));
      return { choices: [...openFieldZones(state, actor).map(zoneChoice), ...symbiotes], min: 1, max: 1 + symbiotes.length, prompt: "选择纳尔的放置战区，并可选择任意张名称互不相同的撤退区【共生体】角色结附", choiceKind: "mixed" as const };
    },
    validateTargets: (state, actor, _source, selected) => {
      const zones = selected.filter((id) => id.startsWith("zone:") && openFieldZones(state, actor).includes(parseZone(id)));
      const symbiotes = selected.filter((id) => state.players[actor].retreat.includes(id) && hasFeature(state, id, "共生体"));
      const distinctNames = new Set(symbiotes.map((id) => state.cards[id]?.name));
      return zones.length === 1 && selected.length === zones.length + symbiotes.length && distinctNames.size === symbiotes.length ? null : "必须选择 1 个空战区，且所选共生体角色名称不能重复";
    },
    buildOperations: (state, actor, source, selected) => {
      const zone = parseZone(selected.find((id) => id.startsWith("zone:"))!);
      const symbiotes = selected.filter((id) => state.players[actor].retreat.includes(id));
      return [{ kind: "PLACE_FIELD", cardId: source, destination: zone, sourceCardId: source }, ...symbiotes.map((cardId) => ({ kind: "ATTACH" as const, cardId, hostCardId: source, sourceCardId: source, requiresPreviousSuccess: true }))];
    },
  },
  {
    cardNo: "SP01-047",
    effectId: "symbiote-god-knull-copy",
    referenceOnly: true,
    contract: {
      cost: "none", target: "one-attachment-on-self",
      resolution: "copy-attachment-effects-to-self", duration: "turn",
    },
    label: "共生体之神·效果同化",
    activation: "response",
    usage: "turn_once",
    sourceZones: ["field"],
    ruleRefs: ["301.25", "301.32", "304.2", "305.6"],
    canActivate: (state, _actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "symbiote-god-knull-copy")) && (state.attachments[source] ?? []).length > 0,
    targeting: (state, _actor, source) => ({ choices: [...(state.attachments[source] ?? [])], min: 1, max: 1, prompt: "选择纳尔的 1 张结附卡；纳尔本回合获得该卡的全部效果" }),
    buildOperations: (state, _actor, source, selected) => [{ kind: "GRANT_COPIED_EFFECTS", grant: { id: `promo:${source}:copied-effects`, sourceCardId: source, targetCardId: source, copiedFromCardId: selected[0], copiedCardNo: state.cards[selected[0]].cardNo, duration: "turn" } }, { kind: "MARK_EFFECT_USED", key: useKey(source, "symbiote-god-knull-copy"), requiresPreviousSuccess: true }],
  },
  {
    cardNo: "SP01-048",
    effectId: "spider-ally-daredevil-draw",
    contract: {
      cost: "retreat-one-own-human-in-field", target: "controller",
      resolution: "draw-one-after-retreat", duration: "instant",
    },
    label: "蜘蛛战友·夜魔侠",
    activation: "response",
    usage: "turn_once",
    sourceZones: ["base"],
    ruleRefs: ["301.12", "301.14", "301.32", "304.2", "305.6"],
    canActivate: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "spider-ally-daredevil-draw")) && faceUpRoles(state, actor).some((id) => hasFeature(state, id, "人类")) && state.players[actor].deck.length > 0,
    targeting: (state, actor) => ({ choices: faceUpRoles(state, actor).filter((id) => hasFeature(state, id, "人类")), min: 1, max: 1, prompt: "选择我方场上 1 张【人类】角色撤退；如此做后抽 1 张" }),
    buildOperations: retreatThenDrawOne("spider-ally-daredevil-draw"),
  },
  {
    cardNo: "SP01-049",
    effectId: "spider-ally-harry-balance",
    contract: {
      cost: "resolution-first:draw-one", target: "player-with-fewer-battle-characters",
      resolution: "draw-one-then-discard-own-deck-bottom-if-available", duration: "instant",
    },
    label: "蜘蛛战友·哈利平衡",
    activation: "action",
    usage: "turn_once",
    sourceZones: ["field"],
    ruleRefs: ["301.12", "301.13", "301.32", "304.2"],
    canActivate: (state, _actor, source) => battleRoles(state, 0).length !== battleRoles(state, 1).length && !state.usage.effectUseKeysThisTurn.includes(useKey(source, "spider-ally-harry-balance")),
    buildOperations: (state, _actor, source) => {
      const beneficiary: PlayerIndex = battleRoles(state, 0).length < battleRoles(state, 1).length ? 0 : 1;
      const bottom = state.players[beneficiary].deck.at(-1);
      return [{ kind: "DRAW", actor: beneficiary, count: 1, sourceCardId: source }, ...(bottom ? [{ kind: "DISCARD" as const, cardIds: [bottom], requiresPreviousSuccess: true }] : []), { kind: "MARK_EFFECT_USED", key: useKey(source, "spider-ally-harry-balance"), requiresPreviousSuccess: true }];
    },
  },
  {
    cardNo: "SP01-050",
    effectId: "spider-nemesis-devour-summon",
    contract: {
      cost: "resolution-first:place-enemy-retreat-human", target: "lv3-human-in-enemy-retreat-and-own-open-battle-zone",
      resolution: "place-under-own-control-then-attach-self", duration: "instant",
    },
    label: "蜘蛛宿敌·吞噬夺取",
    trigger: "CHARACTER_SUMMONED",
    sourceZones: ["field", "base"],
    optional: true,
    ruleRefs: ["301.12", "301.13", "301.25", "301.32", "304.1"],
    eventFilter: sourceSummoned,
    condition: (state, actor) => openFieldZones(state, actor).length > 0 && devourTargets(state, actor).length > 0,
    targeting: (state, actor) => ({ choices: [...devourTargets(state, actor), ...openFieldZones(state, actor).map(zoneChoice)], min: 2, max: 2, prompt: "选择敌方撤退区 1 张 Lv3【人类】角色和我方 1 个空战区；放置后吞噬结附于该角色", choiceKind: "mixed" as const }),
    validateTargets: (state, actor, _source, selected) => selected.filter((id) => state.players[opponentOf(actor)].retreat.includes(id) && effectiveValueV2(state, id, "level") === 3 && hasFeature(state, id, "人类")).length === 1 && selected.filter((id) => id.startsWith("zone:") && openFieldZones(state, actor).includes(parseZone(id))).length === 1 ? null : "必须选择敌方撤退区 1 张 Lv3 人类和我方 1 个空战区",
    buildOperations: (state, actor, source, selected) => {
      const target = selected.find((id) => state.players[opponentOf(actor)].retreat.includes(id))!;
      const zone = parseZone(selected.find((id) => id.startsWith("zone:"))!);
      return [{ kind: "PLACE_FIELD", cardId: target, destination: zone, controller: actor, sourceCardId: source }, { kind: "ATTACH", cardId: source, hostCardId: target, sourceCardId: source, requiresPreviousSuccess: true }];
    },
  },
  {
    cardNo: "SP01-053",
    effectId: "spider-nemesis-riot-attach",
    contract: {
      cost: "discard-own-deck-bottom-three", target: "enemy-human-attacker-with-original-power-at-most-3000",
      resolution: "attach-self-from-hand-to-attacker", duration: "instant",
    },
    label: "蜘蛛宿敌·暴乱侵附",
    trigger: "ATTACK_DECLARED",
    sourceZones: ["hand"],
    optional: true,
    ruleRefs: ["301.13", "301.25", "301.32", "304.1", "305.6"],
    eventFilter: (state, actor, _source, context) => {
      const event = eventOf(context, "ATTACK_DECLARED");
      return Boolean(event && event.actor === opponentOf(actor) && state.cards[event.attackerId]?.power <= 3000 && hasFeature(state, event.attackerId, "人类"));
    },
    condition: (state, actor) => state.players[actor].deck.length >= 3,
    buildOperations: (state, actor, source, _selected, context) => {
      const attacker = eventOf(context, "ATTACK_DECLARED")!.attackerId;
      return [{ kind: "DISCARD", cardIds: state.players[actor].deck.slice(-3) }, { kind: "ATTACH", cardId: source, hostCardId: attacker, sourceCardId: source, requiresPreviousSuccess: true }];
    },
  },
  {
    cardNo: "SP01-054",
    effectId: "spider-nemesis-lash-move",
    contract: {
      cost: "none", target: "enemy-character-that-moved-between-battle-and-base",
      resolution: "power-minus-1000", duration: "turn",
    },
    label: "蜘蛛宿敌·皮鞭移动压制",
    trigger: "BATTLE_BASE_MOVED",
    sourceZones: ["field"],
    ruleRefs: ["301.23", "301.32", "301.41", "304.1"],
    eventFilter: (state, actor, _source, context) => {
      const event = eventOf(context, "BATTLE_BASE_MOVED");
      return Boolean(event && event.actor === opponentOf(actor));
    },
    buildOperations: (_state, _actor, source, _selected, context) => [{ ...modifier(source, eventOf(context, "BATTLE_BASE_MOVED")!.cardId, "power", -1000, "lash-move") }],
  },
  {
    cardNo: "SP01-054",
    effectId: "spider-nemesis-lash-banish",
    contract: {
      cost: "none", target: "moved-character-retreated-by-source",
      resolution: "banish-moved-character", duration: "instant",
    },
    label: "蜘蛛宿敌·皮鞭撤退裁剪",
    trigger: "CARDS_RETREATED",
    sourceZones: ["field"],
    ruleRefs: ["301.15", "301.32", "304.1"],
    eventFilter: stateRetreatBySource,
    condition: (state, _actor, _source, context) => {
      const target = eventOf(context, "CARDS_RETREATED")?.directTargetId;
      return !!target && state.players[state.cards[target].owner].retreat.includes(target);
    },
    buildOperations: (_state, _actor, source, _selected, context) => [{ kind: "BANISH", cardIds: [eventOf(context, "CARDS_RETREATED")!.directTargetId!], sourceCardId: source }],
  },
  {
    cardNo: "SP01-055",
    effectId: "spider-nemesis-vulture-move",
    contract: {
      cost: "discard-three-hand", target: "three-own-hand",
      resolution: "discard-then-select-machine", duration: "instant",
    },
    label: "蜘蛛宿敌·秃鹫回收机械",
    trigger: "BATTLE_BASE_MOVED",
    sourceZones: ["field", "base"],
    optional: true,
    usage: "turn_once",
    ruleRefs: ["301.13", "301.23", "301.25", "301.32", "304.1", "305.6"],
    eventFilter: sourceMoved,
    condition: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "spider-nemesis-vulture-move")) && state.players[actor].hand.length >= 3,
    targeting: (state, actor) => ({ choices: [...state.players[actor].hand], min: 3, max: 3, prompt: "选择 3 张手牌舍弃" }),
    buildOperations: (_state, _actor, source, selected) => [
      { kind: "DISCARD", cardIds: [...selected], sourceCardId: source },
      { kind: "MARK_EFFECT_USED", key: useKey(source, "spider-nemesis-vulture-move"), requiresPreviousSuccess: true },
    ],
  },
  machineContinuation("SP01-055", "spider-nemesis-vulture-attach", "CARDS_DISCARDED"),
  {
    cardNo: "SP01-056",
    effectId: "spider-nemesis-rhino-move",
    contract: {
      cost: "none", target: "one-random-enemy-covered-base-card",
      resolution: "retreat-random-covered-card", duration: "instant",
    },
    label: "蜘蛛宿敌·犀牛人冲撞",
    trigger: "BATTLE_BASE_MOVED",
    sourceZones: ["field", "base"],
    usage: "turn_once",
    ruleRefs: ["301.14", "301.23", "301.32", "304.1"],
    eventFilter: sourceMoved,
    condition: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "spider-nemesis-rhino-move")) && state.players[opponentOf(actor)].baseCovered.length > 0,
    buildOperations: (_state, actor, source) => [{ kind: "RETREAT_RANDOM_BASE_COVERED", actor: opponentOf(actor), sourceCardId: source }, { kind: "MARK_EFFECT_USED", key: useKey(source, "spider-nemesis-rhino-move"), requiresPreviousSuccess: true }],
  },
  {
    cardNo: "SP01-057",
    effectId: "burn-loot-hand",
    contract: {
      cost: "discard-self-from-hand", target: "entering-enemy-lv2-human",
      resolution: "retreat-entrant", duration: "instant",
    },
    label: "烧杀掳掠·手合众",
    trigger: "CHARACTER_PLACED",
    sourceZones: ["hand"],
    optional: true,
    ruleRefs: ["301.13", "301.14", "301.32", "304.1", "305.6"],
    eventFilter: (state, actor, _source, context) => {
      const event = eventOf(context, "CHARACTER_PLACED");
      return Boolean(event?.actor === opponentOf(actor) && effectiveValueV2(state, event.cardId, "level") === 2 && hasFeature(state, event.cardId, "人类"));
    },
    buildOperations: (_state, _actor, source, _selected, context) => [{ kind: "DISCARD", cardIds: [source] }, { kind: "RETREAT", cardIds: [eventOf(context, "CHARACTER_PLACED")!.cardId], requiresPreviousSuccess: true }],
  },
  {
    cardNo: "SP01-058",
    effectId: "spider-nemesis-tombstone-flanks",
    contract: {
      cost: "resolution-first:discard-from-both-deck-bottoms", target: "both-deck-bottoms-and-self",
      resolution: "discard-per-enemy-flank-then-gain-matching-range", duration: "turn",
    },
    label: "蜘蛛宿敌·墓碑侧翼压制",
    activation: "action",
    usage: "turn_once",
    sourceZones: ["field"],
    ruleRefs: ["301.13", "301.32", "301.41", "304.2"],
    canActivate: (state, actor, source) => {
      const x = state.players[opponentOf(actor)].field.flankLeft.length + state.players[opponentOf(actor)].field.flankRight.length;
      return state.players[actor].field.vanguard.includes(source) && x > 0 && state.players[actor].deck.length >= x && state.players[opponentOf(actor)].deck.length >= x && !state.usage.effectUseKeysThisTurn.includes(useKey(source, "spider-nemesis-tombstone-flanks"));
    },
    buildOperations: (state, actor, source) => {
      const x = state.players[opponentOf(actor)].field.flankLeft.length + state.players[opponentOf(actor)].field.flankRight.length;
      return [{ kind: "DISCARD", cardIds: state.players[actor].deck.slice(-x) }, { kind: "DISCARD", cardIds: state.players[opponentOf(actor)].deck.slice(-x), requiresPreviousSuccess: true }, { ...modifier(source, source, "range", x, "tombstone-flanks"), requiresPreviousSuccess: true }, { kind: "MARK_EFFECT_USED", key: useKey(source, "spider-nemesis-tombstone-flanks"), requiresPreviousSuccess: true }];
    },
  },
  {
    cardNo: "SP01-059",
    effectId: "genetic-backlash-attach",
    contract: {
      cost: "resolution-first:attach-self-from-hand", target: "one-human-on-either-field",
      resolution: "host-power-plus-1000", duration: "turn",
    },
    label: "基因反噬·人形蜘蛛结附",
    activation: "action",
    sourceZones: ["hand"],
    ruleRefs: ["301.25", "301.32", "301.41", "304.2"],
    canActivate: (state) => [...faceUpRoles(state, 0), ...faceUpRoles(state, 1)].some((id) => hasFeature(state, id, "人类")),
    targeting: (state) => ({ choices: [...faceUpRoles(state, 0), ...faceUpRoles(state, 1)].filter((id) => hasFeature(state, id, "人类")), min: 1, max: 1, prompt: "选择场上 1 张【人类】角色作为宿主，本回合战力 +1000" }),
    buildOperations: (_state, _actor, source, selected) => [{ kind: "ATTACH", cardId: source, hostCardId: selected[0], sourceCardId: source }, { ...modifier(source, selected[0], "power", 1000, "genetic-backlash"), requiresPreviousSuccess: true }],
  },
  {
    cardNo: "SP01-059",
    effectId: "genetic-backlash-end-banish",
    requiresBattleHost: true,
    contract: {
      cost: "none", target: "host-that-did-not-attack",
      resolution: "banish-host-at-own-turn-end", duration: "instant",
    },
    label: "基因反噬·未攻击裁剪",
    trigger: "END_TRIGGERS_PROCESSED",
    sourceZones: ["attachment"],
    ruleRefs: ["301.15", "301.25", "301.32", "304.1"],
    eventFilter: (state, actor, source, context) => {
      const host = Object.entries(state.attachments).find(([, cards]) => cards.includes(source))?.[0];
      const event = eventOf(context, "END_TRIGGERS_PROCESSED");
      return Boolean(host && event?.actor === actor && !(state.usage.attackedCardIdsByPlayer[actor] ?? []).includes(host));
    },
    buildOperations: (state, _actor, source) => {
      const host = Object.entries(state.attachments).find(([, cards]) => cards.includes(source))?.[0];
      return host ? [{ kind: "BANISH", cardIds: [host], sourceCardId: source }] : [];
    },
  },
  {
    cardNo: "SP01-060",
    effectId: "spider-nemesis-lizard-move",
    contract: {
      cost: "resolution-first:reveal-own-covered-base-card", target: "own-covered-card-and-same-level-own-retreat-character",
      resolution: "place-retreat-character-face-down-in-base", duration: "instant",
    },
    label: "蜘蛛宿敌·蜥蜴盖卡转化",
    trigger: "BATTLE_BASE_MOVED",
    sourceZones: ["field", "base"],
    usage: "turn_once",
    ruleRefs: ["301.12", "301.28", "301.32", "304.1"],
    eventFilter: sourceMoved,
    condition: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "spider-nemesis-lizard-move"))
      && state.players[actor].baseCovered.length > 0,
    targeting: (state, actor) => {
      const { baseCovered, matches, requiresMatch } = lizardChoices(state, actor);
      return {
        choices: [...baseCovered, ...matches], min: baseCovered.every(requiresMatch) ? 2 : 1, max: matches.length ? 2 : 1,
        prompt: "展示我方基地 1 张盖卡，能盖放时再选撤退区 1 张同 Lv 角色盖放基地", choiceKind: "mixed",
      };
    },
    validateTargets: (state, actor, _source, selected) => {
      const { baseCovered, matches, requiresMatch } = lizardChoices(state, actor);
      const covered = selected.find(id => baseCovered.includes(id));
      if (!covered) return "必须展示 1 张我方基地盖卡";
      if (!requiresMatch(covered)) return selected.length === 1 ? null : "此时只能展示 1 张盖卡";
      return selected.length === 2 && selected.some(id => matches.includes(id) && state.cards[id].level === state.cards[covered].level)
        ? null : "还须选择撤退区 1 张同 Lv 角色";
    },
    buildOperations: (state, actor, source, selected) => {
      const covered = selected.find((id) => state.players[actor].baseCovered.includes(id))!;
      const retreat = selected.find((id) => state.players[actor].retreat.includes(id));
      const operations: AtomicOperationV2[] = [
        { kind: "REVEAL", cardIds: [covered], sourceCardId: source },
        { kind: "MARK_EFFECT_USED", key: useKey(source, "spider-nemesis-lizard-move"), requiresPreviousSuccess: true },
      ];
      if (retreat) operations.push({ kind: "MOVE_TO_BASE", cardId: retreat, face: "down", sourceCardId: source, requiresPreviousSuccess: true });
      return operations;
    },
  },
];
