import { sourcePlaced } from "../../effects/sourceEvents";
import { movableToBase } from "../../effects/battleBaseTargets";
import {
  battleRoles,
  canMoveByEffect,
  battleBaseDestinations,
  eventOf,
  faceUpRoles,
  fieldZones,
  hasFeature,
  openFieldZones,
  opponentOf,
  ownPrunedCharacters,
  parseFieldZone as parseZone,
  useKey,
  zoneChoice,
} from "../../effects/selectors";
import { ifSuccessful } from "../../effects/combinations";
import type { AtomicOperationV2, GameStateV2, PlayerIndex } from "../../model";
import { effectiveValueV2 } from "../../effects/effectiveValues";
import { conflictsWithUniqueV2 } from "../../effects/keywords";
import { cardControllerV2 } from "../../control";
import { type EffectContextV2, type EffectDefinitionV2 } from "../../effects/registry";

import { allFaceUpCards, modifier, sourceAttached, sourceSummoned, ownWebPlaced } from "./mechanisms";

function shockerBaseTargets(state: GameStateV2, enemy: PlayerIndex) {
  return state.players[enemy].baseCards.filter(id => effectiveValueV2(state, id, "level") <= 3
    && battleBaseDestinations(state, enemy, id).length > 0);
}

function discardOnAttachment(count: 2 | 3): Required<Pick<EffectDefinitionV2, "eventFilter" | "condition" | "buildOperations">> {
  return {
    eventFilter: sourceAttached,
    condition: (state, actor) => state.players[actor].deck.length > 0,
    buildOperations: (_state, actor) => [{ kind: "DISCARD_DECK_TOP", actor, count }],
  };
}

const attachSelfToChosenHost: EffectDefinitionV2["buildOperations"] = (_state, _actor, source, selected) => [
  { kind: "ATTACH", cardId: source, hostCardId: selected[0], sourceCardId: source },
];

// Both effects select the extra discard up front, but pay it only after placement.
function multiversePlacement(mode: "repair" | "sense"): Pick<EffectDefinitionV2,
  "canActivate" | "condition" | "targeting" | "validateTargets" | "buildOperations"> {
  const repair = mode === "repair";
  const effectId = "multiverse-repair-strange";
  const initialDiscards = repair ? 1 : 0;
  const prompt = repair
    ? "选择 1 张手牌舍弃、1 张虚空区【多元】角色及其放置战区；若角色 Lv4 以上，再选择另 1 张手牌"
    : "裁剪场上的此卡，选择本次进入虚空的【蛛网】角色及空战区；Lv4 以上再选择 1 张手牌舍弃";

  function options(state: GameStateV2, actor: PlayerIndex, source: string, context?: EffectContextV2) {
    const player = state.players[actor];
    const zones = openFieldZones(state, actor).map(zoneChoice);
    // 301.42: pruning Silk frees her own battle slot, never her host's.
    const freed = !repair && fieldZones.find(zone => player.field[zone].includes(source));
    if (freed) zones.push(zoneChoice(freed));
    const liveSource = repair ? battleRoles(state, actor).includes(source) : allFaceUpCards(state, actor).includes(source);
    const candidates = repair ? player.void : ownPrunedCharacters(state, actor, context);
    const required = new Map<string, number>();
    if (liveSource && zones.length) {
      for (const id of candidates) {
        if (!hasFeature(state, id, repair ? "多元" : "蛛网")) continue;
        if (repair && conflictsWithUniqueV2(state, actor, id)) continue;
        const count = initialDiscards + (effectiveValueV2(state, id, "level") >= 4 ? 1 : 0);
        if (count <= player.hand.length) required.set(id, count);
      }
    }
    return { required, zones, hand: player.hand };
  }

  function resolve(state: GameStateV2, actor: PlayerIndex, source: string, selected: readonly string[], context?: EffectContextV2) {
    const { required, zones, hand } = options(state, actor, source, context);
    const role = selected.find((id) => required.has(id));
    const zone = selected.find((id) => zones.includes(id));
    const discards = selected.filter((id) => hand.includes(id));
    if (!role || !zone || required.get(role) !== discards.length || selected.length !== discards.length + 2
      || new Set(selected).size !== selected.length) return null;
    return { role, destination: parseZone(zone), discards };
  }

  return {
    ...(repair ? {
      canActivate: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, effectId))
        && options(state, actor, source).required.size > 0,
    } : {
      condition: (state, actor, source, context) => options(state, actor, source, context).required.size > 0,
    }),
    targeting: (state, actor, source, context) => {
      const { required, zones, hand } = options(state, actor, source, context);
      // A refreshed trigger with no valid group must be skipped, not auto-resolved.
      if (!required.size) return { choices: [], min: 2, max: 2, prompt, choiceKind: "mixed" };
      const min = 2 + Math.min(...required.values());
      const max = 2 + Math.max(...required.values());
      const roles = [...required.keys()];
      const choices = repair ? [...hand, ...roles, ...zones] : [...roles, ...zones, ...(max > 2 ? hand : [])];
      return { choices, min, max, prompt, choiceKind: "mixed" };
    },
    validateTargets: (state, actor, source, selected, context) => resolve(state, actor, source, selected, context) ? null : prompt,
    buildOperations: (state, actor, source, selected, context) => {
      const match = resolve(state, actor, source, selected, context);
      if (!match) return [];
      const { role, destination, discards } = match;
      const operations: AtomicOperationV2[] = [
        repair ? { kind: "DISCARD", cardIds: [discards[0]] } : { kind: "BANISH", cardIds: [source], sourceCardId: source },
        { kind: "PLACE_FIELD", cardId: role, destination, sourceCardId: source, controller: actor, requiresPreviousSuccess: true },
      ];
      const extra = discards[initialDiscards];
      if (extra) operations.push({ kind: "DISCARD", cardIds: [extra], requiresPreviousSuccess: true });
      if (repair) operations.push({ kind: "MARK_EFFECT_USED", key: useKey(source, effectId), requiresPreviousSuccess: true });
      return operations;
    },
  };
}

function multiverseReversalTargets(state: GameStateV2, actor: PlayerIndex, source: string) {
  const player = state.players[actor];
  const web = (id: string) => hasFeature(state, id, "蛛网");
  // SP01-077 discards itself before either branch. A Web source joins RETREAT.
  const retreat = player.retreat.filter(web);
  if (player.hand.includes(source) && web(source)) retreat.push(source);
  const fromVoid = player.void.filter(web);
  const choices = [
    ...(retreat.length ? ["mode:banish-retreat"] : []),
    ...(fromVoid.length ? ["mode:return-void"] : []),
  ];
  return { retreat, fromVoid, choices };
}

function destinySwaps(): EffectDefinitionV2[] {
  const cardNo = "SP01-064", prefix = "dual-destiny", name = "二重命运";
  const actionId = `${prefix}-action-swap`;
  const turnId = `${prefix}-turn-swap`;
  const webHost = (state: GameStateV2, source: string) =>
    Object.entries(state.attachments).find(([host, cards]) => cards.includes(source) && canMoveByEffect(state, source, host) && hasFeature(state, host, "蛛网"))?.[0];
  const webAttachments = (state: GameStateV2, source: string) => !canMoveByEffect(state, source) ? [] :
    (state.attachments[source] ?? []).filter((id) => canMoveByEffect(state, id) && hasFeature(state, id, "蛛网"));
  const unused = (state: GameStateV2, source: string, id: string) =>
    !state.usage.effectUseKeysThisTurn.includes(useKey(source, id));

  function swap(source: string, attached: string, host: string): AtomicOperationV2[] {
    const action = source === attached;
    return [
      { kind: "SWAP_POSITIONS", cardIds: [attached, host], sourceCardId: source, requireAttachment: true },
      {
        kind: "GRANT_KEYWORD",
        grant: {
          id: `promo:${source}:${prefix}-${action ? "air-raid" : "intercept"}`,
          sourceCardId: source, targetCardId: attached,
          keyword: action ? "airRaid" : "intercept", duration: "turn",
        },
        requiresPreviousSuccess: true,
      },
      { kind: "MARK_EFFECT_USED", key: useKey(source, action ? actionId : turnId), requiresPreviousSuccess: true },
    ];
  }

  return [
    {
      cardNo, effectId: actionId, label: `${name}·主动替换`,
      activation: "action", usage: "turn_once", sourceZones: ["attachment"],
      ruleRefs: ["301.18", "301.23", "301.25", "301.32", "304.2", "305.5"],
      contract: {
        condition: "attached-to-web-character", cost: "none", target: "self-and-host",
        resolution: "swap-then-grant-self-air-strike", duration: "turn", visibility: "public-event",
      },
      canActivate: (state, _actor, source) => unused(state, source, actionId) && Boolean(webHost(state, source)),
      buildOperations: (state, _actor, source) => {
        const host = webHost(state, source);
        return host && unused(state, source, actionId) ? swap(source, source, host) : [];
      },
    },
    {
      cardNo, effectId: turnId, label: `${name}·敌方回合替换`,
      trigger: "TURN_STARTED", usage: "turn_once", sourceZones: ["field", "base"],
      ruleRefs: ["301.18", "301.23", "301.25", "301.32", "304.1", "305.2"],
      contract: {
        condition: "opponent-turn-start-with-web-attachment", cost: "none", target: "one-web-attachment",
        resolution: "swap-then-grant-new-host-block", duration: "turn", visibility: "public-event",
      },
      eventFilter: (_state, actor, _source, context) => {
        const event = eventOf(context, "TURN_STARTED");
        return event?.actor === opponentOf(actor);
      },
      condition: (state, _actor, source) => unused(state, source, turnId) && webAttachments(state, source).length > 0,
      targeting: (state, _actor, source) => ({
        choices: webAttachments(state, source), min: 1, max: 1, prompt: "选择此卡 1 张【蛛网】结附卡与此卡互相替换",
      }),
      buildOperations: (state, _actor, source, [selected]) =>
        unused(state, source, turnId) && webAttachments(state, source).includes(selected) ? swap(source, selected, source) : [],
    },
  ];
}

export const greenEffects: EffectDefinitionV2[] = [
  {
    cardNo: "SP01-061",
    effectId: "spider-nemesis-negative-hand-arrival",
    contract: {
      cost: "resolution-first:place-self-on-open-flank", target: "own-open-flank-and-all-own-base-cards",
      resolution: "place-self-then-flip-entire-base", duration: "instant",
    },
    label: "蜘蛛宿敌·底片先生降临",
    activation: "action",
    sourceZones: ["hand"],
    ruleRefs: ["301.12", "301.28", "301.32", "304.2"],
    canActivate: (state, actor) => state.usage.summonsThisTurn[actor] === 0 && state.players[actor].baseCovered.length === state.players[actor].baseCards.length && (["flankLeft", "flankRight"] as const).some((zone) => state.players[actor].field[zone].length === 0),
    targeting: (state, actor) => ({ choices: (["flankLeft", "flankRight"] as const).filter((zone) => state.players[actor].field[zone].length === 0).map(zoneChoice), min: 1, max: 1, prompt: "选择我方 1 个空侧翼区放置底片先生；随后翻面我方基地全部卡牌", choiceKind: "field_location" as const }),
    buildOperations: (state, actor, source, selected) => [
      { kind: "PLACE_FIELD", cardId: source, destination: parseZone(selected[0]), sourceCardId: source },
      ...state.players[actor].baseCards.map((cardId) => ({ kind: "COVER" as const, cardId, requiresPreviousSuccess: true })),
      ...state.players[actor].baseCovered.map((cardId) => ({ kind: "FLIP_BASE_FACE_UP" as const, cardId, requiresPreviousSuccess: true })),
    ],
  },
  {
    cardNo: "SP01-061",
    effectId: "spider-nemesis-negative-payment-lock",
    contract: {
      cost: "none", target: "controller",
      resolution: "forbid-lv5-or-higher-as-summon-payment", duration: "turn",
    },
    label: "蜘蛛宿敌·底片先生支付封锁",
    trigger: "CHARACTER_PLACED",
    sourceZones: ["field"],
    ruleRefs: ["301.23", "301.32", "304.1"],
    eventFilter: (_state, actor, source, context) => {
      const event = eventOf(context, "CHARACTER_PLACED");
      return event?.actor === actor && event.cardId === source;
    },
    buildOperations: (_state, actor) => [{ kind: "FORBID_HIGH_LEVEL_SUMMON_PAYMENT", actor, minimumLevel: 5 }],
  },
  {
    cardNo: "SP01-062",
    effectId: "hell-lord-mephisto-banish-draw",
    contract: {
      cost: "banish-one-human-from-hand", target: "controller",
      resolution: "draw-one-with-banished-level-for-follow-up", duration: "instant",
    },
    label: "地狱之王·人类献祭",
    activation: "action",
    usage: "turn_once",
    sourceZones: ["base"],
    ruleRefs: ["301.13", "301.15", "301.32", "304.2", "305.6"],
    canActivate: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "hell-lord-mephisto-banish-draw")) && state.players[actor].hand.some((id) => hasFeature(state, id, "人类")) && state.players[actor].deck.length > 0,
    targeting: (state, actor) => ({ choices: state.players[actor].hand.filter((id) => hasFeature(state, id, "人类")), min: 1, max: 1, prompt: "选择我方手牌 1 张【人类】角色裁剪；随后抽 1 张" }),
    buildOperations: (state, actor, source, selected) => {
      const level = effectiveValueV2(state, selected[0], "level");
      return [{ kind: "BANISH", cardIds: [selected[0]], sourceCardId: source }, { kind: "MARK_EFFECT_USED", key: useKey(source, "hell-lord-mephisto-banish-draw"), requiresPreviousSuccess: true }, { kind: "DRAW", actor, count: 1, sourceCardId: source, contextValue: level, requiresPreviousSuccess: true }];
    },
  },
  {
    cardNo: "SP01-062",
    effectId: "hell-lord-mephisto-place", follows: "hell-lord-mephisto-banish-draw",
    contract: {
      cost: "none", target: "effectless-hand-character-at-banished-level-and-open-battle-zone",
      resolution: "place-from-hand-in-battle", duration: "instant",
    },
    label: "地狱之王·等阶降临",
    trigger: "TURN_CARDS_DRAWN",
    sourceZones: ["base"],
    optional: true,
    ruleRefs: ["301.12", "301.32", "304.1", "305.6"],
    eventFilter: (_state, actor, source, context) => {
      const event = eventOf(context, "TURN_CARDS_DRAWN");
      return event?.actor === actor && event.count === 1 && event.sourceCardId === source && event.contextValue !== undefined;
    },
    condition: (state, actor, _source, context) => {
      const level = eventOf(context, "TURN_CARDS_DRAWN")?.contextValue;
      return level !== undefined && openFieldZones(state, actor).length > 0 && state.players[actor].hand.some((id) => effectiveValueV2(state, id, "level") === level && !state.cards[id]?.hasEffectText);
    },
    targeting: (state, actor, _source, context) => {
      const level = eventOf(context, "TURN_CARDS_DRAWN")!.contextValue!;
      return { choices: [...state.players[actor].hand.filter((id) => effectiveValueV2(state, id, "level") === level && !state.cards[id]?.hasEffectText), ...openFieldZones(state, actor).map(zoneChoice)], min: 2, max: 2, prompt: `选择手牌 1 张 Lv${level}、不拥有效果的角色及其放置战区`, choiceKind: "mixed" as const };
    },
    validateTargets: (state, actor, _source, selected, context) => {
      const level = eventOf(context, "TURN_CARDS_DRAWN")!.contextValue!;
      const roles = selected.filter((id) => state.players[actor].hand.includes(id) && effectiveValueV2(state, id, "level") === level && !state.cards[id]?.hasEffectText);
      const zones = selected.filter((id) => id.startsWith("zone:") && openFieldZones(state, actor).includes(parseZone(id)));
      return roles.length === 1 && zones.length === 1 ? null : `必须选择 1 张 Lv${level} 无效果角色和 1 个空战区`;
    },
    buildOperations: (state, actor, source, selected) => [{ kind: "PLACE_FIELD", cardId: selected.find((id) => state.players[actor].hand.includes(id))!, destination: parseZone(selected.find((id) => id.startsWith("zone:"))!), sourceCardId: source }],
  },
  {
    cardNo: "SP01-063",
    effectId: "spider-companion-black-cat-arrival",
    contract: {
      cost: "none", target: "self-in-hand-and-open-battle-zone-or-base",
      resolution: "place-self-in-chosen-location", duration: "instant",
    },
    label: "蜘蛛伴侣·黑猫入场",
    trigger: "CHARACTER_PLACED",
    sourceZones: ["hand"],
    optional: true,
    ruleRefs: ["301.12", "301.32", "304.1", "305.6"],
    eventFilter: ownWebPlaced,
    condition: (state, actor, source) => !conflictsWithUniqueV2(state, actor, source) && (openFieldZones(state, actor).length > 0 || state.players[actor].baseCards.length + state.players[actor].baseCovered.length < 6),
    targeting: (state, actor) => ({ choices: [...openFieldZones(state, actor).map(zoneChoice), ...(state.players[actor].baseCards.length + state.players[actor].baseCovered.length < 6 ? ["zone:base"] : [])], min: 1, max: 1, prompt: "选择黑猫放置进我方战区或基地", choiceKind: "field_location" as const }),
    buildOperations: (_state, _actor, source, selected) => selected[0] === "zone:base"
      ? [{ kind: "MOVE_TO_BASE", cardId: source, face: "up", sourceCardId: source }]
      : [{ kind: "PLACE_FIELD", cardId: source, destination: parseZone(selected[0]), sourceCardId: source }],
  },
  {
    cardNo: "SP01-063",
    effectId: "spider-companion-black-cat-random-cover",
    contract: {
      cost: "none", target: "one-random-enemy-hand-card",
      resolution: "place-face-down-in-enemy-base", duration: "instant",
    },
    label: "蜘蛛伴侣·黑猫随机盖手牌",
    trigger: "CHARACTER_PLACED",
    sourceZones: ["field", "base"],
    ruleRefs: ["301.12", "301.32", "304.1"],
    eventFilter: sourcePlaced,
    condition: (state, actor) => state.players[opponentOf(actor)].hand.length > 0 && state.players[opponentOf(actor)].baseCards.length + state.players[opponentOf(actor)].baseCovered.length < 6,
    buildOperations: (_state, actor, source) => [{ kind: "COVER_RANDOM_HAND", actor: opponentOf(actor), sourceCardId: source }],
  },
  ...destinySwaps(),
  {
    cardNo: "SP01-066",
    effectId: "multiverse-repair-strange",
    contract: {
      cost: "discard-one-hand", target: "one-own-multiverse-in-void-and-open-battle-zone-and-extra-hand-if-lv4-or-higher",
      resolution: "place-from-void-then-discard-one-hand-if-lv4-or-higher", duration: "instant",
    },
    label: "多元修复·奇异博士",
    activation: "action",
    usage: "turn_once",
    sourceZones: ["field"],
    ruleRefs: ["301.13", "301.23", "301.32", "304.2"],
    destinationHint: "discard-count-zone",
    ...multiversePlacement("repair"),
  },
  {
    cardNo: "SP01-067",
    effectId: "spider-ally-anti-venom-attach",
    contract: {
      cost: "none", target: "one-other-character-on-either-field",
      resolution: "attach-self-from-battle", duration: "instant",
    },
    label: "蜘蛛战友·反毒液结附",
    trigger: "CHARACTER_SUMMONED",
    sourceZones: ["field"],
    optional: true,
    ruleRefs: ["301.12", "301.25", "301.32", "304.1"],
    eventFilter: sourceSummoned,
    condition: (state, _actor, source) => ([0, 1] as const).some((seat) => faceUpRoles(state, seat).some((id) => id !== source)),
    targeting: (state, _actor, source) => ({ choices: ([0, 1] as const).flatMap((seat) => faceUpRoles(state, seat)).filter((id) => id !== source), min: 1, max: 1, prompt: "选择场上 1 张角色，使战区的反毒液结附于该角色" }),
    buildOperations: attachSelfToChosenHost,
  },
  {
    cardNo: "SP01-068",
    effectId: "responsibility-inheritance-defeat",
    contract: {
      cost: "none", target: "one-enemy-in-battle",
      resolution: "attach-self-from-retreat", duration: "instant",
    },
    label: "责任继承·战败寄生",
    trigger: "CHARACTER_BATTLE_RESOLVED",
    sourceZones: ["retreat"],
    ruleRefs: ["301.20", "301.25", "301.32", "304.1"],
    eventFilter: (_state, _actor, source, context) => eventOf(context, "CHARACTER_BATTLE_RESOLVED")?.defeatedCardIds.includes(source) ?? false,
    condition: (state, actor) => battleRoles(state, opponentOf(actor)).length > 0,
    targeting: (state, actor) => ({ choices: battleRoles(state, opponentOf(actor)), min: 1, max: 1, prompt: "选择敌方战区 1 张角色，把撤退区的此卡结附于该角色" }),
    buildOperations: attachSelfToChosenHost,
  },
  {
    cardNo: "SP01-068",
    effectId: "responsibility-inheritance-attach",
    contract: {
      cost: "resolution-first:move-host-to-base", target: "battle-host-with-power-at-most-4000",
      resolution: "cover-moved-host-if-another-machine-present", duration: "instant",
    },
    label: "责任继承·宿主移动",
    trigger: "CARD_ATTACHED",
    sourceZones: ["attachment"],
    ruleRefs: ["301.12", "301.23", "301.25", "301.32", "304.1"],
    eventFilter: (state, _actor, source, context) => {
      const event = eventOf(context, "CARD_ATTACHED");
      return Boolean(event?.cardId === source && battleRoles(state, cardControllerV2(state, event.hostCardId) ?? 0).includes(event.hostCardId) && effectiveValueV2(state, event.hostCardId, "power") <= 4000);
    },
    condition: (state, _actor, _source, context) => {
      const host = eventOf(context, "CARD_ATTACHED")!.hostCardId;
      const controller = cardControllerV2(state, host);
      return controller !== null && movableToBase(state, controller).includes(host);
    },
    buildOperations: (state, _actor, source, _selected, context) => {
      const host = eventOf(context, "CARD_ATTACHED")!.hostCardId;
      const machinePresent = [...allFaceUpCards(state, 0), ...allFaceUpCards(state, 1)].some((id) => id !== source && hasFeature(state, id, "机械"));
      return [{ kind: "MOVE_BATTLE_BASE", cardId: host, destination: "base" }, ...(machinePresent ? [{ kind: "COVER" as const, cardId: host, requiresPreviousSuccess: true }] : [])];
    },
  },
  {
    cardNo: "SP01-069",
    effectId: "spider-companion-mary-jane",
    contract: {
      cost: "resolution-first:boost-web", target: "one-own-web-in-field",
      resolution: "range-plus-one-and-power-plus-500-then-cover-self", duration: "turn",
    },
    label: "蜘蛛伴侣·玛丽简支援",
    activation: "response",
    usage: "turn_once",
    sourceZones: ["base"],
    ruleRefs: ["301.12", "301.32", "301.41", "304.2", "305.6"],
    canActivate: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "spider-companion-mary-jane")) && faceUpRoles(state, actor).some((id) => hasFeature(state, id, "蛛网")),
    targeting: (state, actor) => ({ choices: faceUpRoles(state, actor).filter((id) => hasFeature(state, id, "蛛网")), min: 1, max: 1, prompt: "选择我方场上 1 张【蛛网】角色，本回合 R+1、战力+500" }),
    buildOperations: (_state, _actor, source, selected) => ifSuccessful({ ...modifier(source, selected[0], "range", 1, "mary-jane-range") }, modifier(source, selected[0], "power", 500, "mary-jane-power"), { kind: "COVER", cardId: source }, { kind: "MARK_EFFECT_USED", key: useKey(source, "spider-companion-mary-jane") }),
  },
  {
    cardNo: "SP01-070",
    effectId: "multiverse-sense-attach-mill",
    contract: {
      cost: "none", target: "own-deck-top-three",
      resolution: "discard-top-three", duration: "instant",
    },
    label: "多元感应·结附舍弃",
    trigger: "CARD_ATTACHED",
    sourceZones: ["attachment"],
    ruleRefs: ["301.13", "301.25", "301.32", "304.1"],
    ...discardOnAttachment(3),
  },
  {
    cardNo: "SP01-070",
    effectId: "multiverse-sense-void-return",
    contract: {
      cost: "banish-self", target: "just-banished-own-web-and-open-battle-zone-and-hand-if-lv4-or-higher",
      resolution: "place-web-then-discard-one-hand-if-lv4-or-higher", duration: "instant",
    },
    label: "多元感应·蛛网回场",
    trigger: "CARDS_BANISHED",
    sourceZones: ["field", "base", "attachment"],
    optional: true,
    ruleRefs: ["301.12", "301.13", "301.15", "301.32", "304.1", "305.6"],
    eventFilter: (state, actor, _source, context) => ownPrunedCharacters(state, actor, context).some(id => hasFeature(state, id, "蛛网")),
    destinationHint: "discard-count-zone",
    ...multiversePlacement("sense"),
  },
  {
    cardNo: "SP01-071",
    effectId: "venom-2099-retaliation",
    requiresBattleHost: true,
    contract: {
      cost: "none", target: "one-enemy-face-up-field-character",
      resolution: "reduce-power-by-current-host-power", duration: "turn",
    },
    label: "毒液2099·减益反噬",
    trigger: "CARD_VALUE_CHANGED",
    sourceZones: ["attachment"],
    ruleRefs: ["301.32", "301.41", "304.1"],
    eventFilter: (state, actor, source, context) => {
      const host = Object.entries(state.attachments).find(([, cards]) => cards.includes(source))?.[0];
      const event = eventOf(context, "CARD_VALUE_CHANGED");
      return Boolean(host && event?.targetCardId === host && event.valueType === "power" && event.delta < 0 && cardControllerV2(state, event.sourceCardId) === opponentOf(actor));
    },
    condition: (state, actor) => faceUpRoles(state, opponentOf(actor)).length > 0,
    targeting: (state, actor) => ({ choices: faceUpRoles(state, opponentOf(actor)), min: 1, max: 1, prompt: "选择敌方场上 1 张角色，本回合失去等同宿主当前战力的战力" }),
    buildOperations: (state, _actor, source, selected) => {
      const host = Object.entries(state.attachments).find(([, cards]) => cards.includes(source))?.[0];
      return host ? [modifier(source, selected[0], "power", -effectiveValueV2(state, host, "power"), "venom-2099")] : [];
    },
  },
  {
    cardNo: "SP01-071",
    effectId: "venom-2099-response-attach",
    contract: {
      cost: "resolution-first:attach-self-to-human", target: "own-human-in-field-and-one-enemy-in-battle",
      resolution: "enemy-level-minus-three-after-attachment", duration: "turn",
    },
    label: "毒液2099·应对侵附",
    activation: "response",
    sourceZones: ["hand"],
    ruleRefs: ["301.25", "301.32", "301.41", "304.2"],
    canActivate: (state, actor) => faceUpRoles(state, actor).some((id) => hasFeature(state, id, "人类")) && battleRoles(state, opponentOf(actor)).length > 0,
    targeting: (state, actor) => ({ choices: [...faceUpRoles(state, actor).filter((id) => hasFeature(state, id, "人类")), ...battleRoles(state, opponentOf(actor))], min: 2, max: 2, prompt: "选择我方场上【人类】宿主，并选择敌方战区 1 张角色本回合 Lv-3", choiceKind: "mixed" as const }),
    validateTargets: (state, actor, _source, selected) => selected.filter((id) => faceUpRoles(state, actor).includes(id) && hasFeature(state, id, "人类")).length === 1 && selected.filter((id) => battleRoles(state, opponentOf(actor)).includes(id)).length === 1 ? null : "必须选择我方人类宿主和敌方战区角色各 1 张",
    buildOperations: (state, actor, source, selected) => {
      const host = selected.find((id) => faceUpRoles(state, actor).includes(id))!;
      const enemy = selected.find((id) => battleRoles(state, opponentOf(actor)).includes(id))!;
      return [{ kind: "ATTACH", cardId: source, hostCardId: host, sourceCardId: source }, { ...modifier(source, enemy, "level", -3, "venom-2099-level"), requiresPreviousSuccess: true }];
    },
  },
  {
    cardNo: "SP01-072",
    effectId: "top-hater-jameson-move",
    contract: {
      cost: "resolution-first:move-ally-to-base", target: "movable-own-web-or-nemesis-in-battle",
      resolution: "draw-one-after-move", duration: "instant",
    },
    label: "头号黑粉·战基移动",
    activation: "action",
    usage: "turn_once",
    sourceZones: ["field"],
    ruleRefs: ["301.12", "301.23", "301.32", "304.2"],
    canActivate: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "top-hater-jameson-move")) && movableToBase(state, actor).some((id) => (hasFeature(state, id, "蛛网") || state.cards[id]?.name.includes("宿敌"))) && state.players[actor].deck.length > 0,
    targeting: (state, actor) => ({ choices: movableToBase(state, actor).filter((id) => (hasFeature(state, id, "蛛网") || state.cards[id]?.name.includes("宿敌"))), min: 1, max: 1, prompt: "选择我方战区 1 张【蛛网】或名称含【宿敌】的角色移动至基地；如此做后抽 1 张" }),
    buildOperations: (_state, actor, source, selected) => [{ kind: "MOVE_BATTLE_BASE", cardId: selected[0], destination: "base" }, { kind: "DRAW", actor, count: 1, sourceCardId: source, requiresPreviousSuccess: true }, { kind: "MARK_EFFECT_USED", key: useKey(source, "top-hater-jameson-move"), requiresPreviousSuccess: true }],
  },
  {
    cardNo: "SP01-074", effectId: "endgame-blip-attach", label: "终局烁灭·结附弃顶", trigger: "CARD_ATTACHED", sourceZones: ["attachment"], ruleRefs: ["301.13", "301.25", "301.32", "304.1"],
    contract: {
      cost: "none", target: "own-deck-top-two",
      resolution: "discard-top-two", duration: "instant",
    },
    ...discardOnAttachment(2),
  },
  {
    cardNo: "SP01-074", effectId: "endgame-blip-action", label: "终局烁灭·蛛网换随机盖卡", activation: "action", usage: "turn_once", sourceZones: ["field"], ruleRefs: ["301.13", "301.32", "304.2"],
    contract: {
      cost: "discard-one-web-from-hand", target: "one-random-enemy-covered-base-card",
      resolution: "retreat-random-covered-card", duration: "instant",
    },
    canActivate: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "endgame-blip-action")) && state.players[actor].hand.some((id) => hasFeature(state, id, "蛛网")) && state.players[opponentOf(actor)].baseCovered.length > 0,
    targeting: (state, actor) => ({ choices: state.players[actor].hand.filter((id) => hasFeature(state, id, "蛛网")), min: 1, max: 1, prompt: "选择我方手牌 1 张蛛网角色舍弃，随后随机撤退敌方基地 1 张盖卡" }),
    buildOperations: (_state, actor, source, selected) => [{ kind: "DISCARD", cardIds: [selected[0]] }, { kind: "RETREAT_RANDOM_BASE_COVERED", actor: opponentOf(actor), sourceCardId: source, requiresPreviousSuccess: true }, { kind: "MARK_EFFECT_USED", key: useKey(source, "endgame-blip-action"), requiresPreviousSuccess: true }],
  },
  {
    cardNo: "SP01-075", effectId: "spider-nemesis-jackal-banish", label: "蜘蛛宿敌·胡狼裁剪", activation: "action", usage: "turn_once", sourceZones: ["field"], ruleRefs: ["301.15", "301.32", "304.2"],
    contract: {
      cost: "resolution-first:banish-human-from-hand", target: "one-own-human-in-hand",
      resolution: "banish-with-source-for-same-name-placement", duration: "instant",
    },
    canActivate: (state, actor, source) => state.players[actor].field.rear.includes(source) && !state.usage.effectUseKeysThisTurn.includes(useKey(source, "spider-nemesis-jackal-banish")) && state.players[actor].hand.some((id) => hasFeature(state, id, "人类")),
    targeting: (state, actor) => ({ choices: state.players[actor].hand.filter((id) => hasFeature(state, id, "人类")), min: 1, max: 1, prompt: "选择我方手牌 1 张人类角色裁剪" }),
    buildOperations: (_state, _actor, source, selected) => [{ kind: "BANISH", cardIds: [selected[0]], sourceCardId: source }, { kind: "MARK_EFFECT_USED", key: useKey(source, "spider-nemesis-jackal-banish"), requiresPreviousSuccess: true }],
  },
  {
    cardNo: "SP01-075", effectId: "spider-nemesis-jackal-place", follows: "spider-nemesis-jackal-banish", label: "蜘蛛宿敌·同名角色入场", trigger: "CARDS_BANISHED", sourceZones: ["field"], optional: true, ruleRefs: ["301.12", "301.32", "304.1"],
    contract: {
      cost: "none", target: "same-name-own-character-in-hand-or-retreat-and-open-battle-zone-or-base",
      resolution: "place-chosen-character-in-field", duration: "instant",
    },
    eventFilter: (_state, _actor, source, context) => eventOf(context, "CARDS_BANISHED")?.sourceCardId === source,
    condition: (state, actor, _source, context) => { const name = state.cards[eventOf(context, "CARDS_BANISHED")!.cardIds[0]]?.name; return Boolean(name && [...state.players[actor].hand, ...state.players[actor].retreat].some((id) => state.cards[id]?.name === name) && (openFieldZones(state, actor).length > 0 || state.players[actor].baseCards.length + state.players[actor].baseCovered.length < 6)); },
    targeting: (state, actor, _source, context) => { const name = state.cards[eventOf(context, "CARDS_BANISHED")!.cardIds[0]]?.name; return { choices: [...state.players[actor].hand.filter((id) => state.cards[id]?.name === name), ...state.players[actor].retreat.filter((id) => state.cards[id]?.name === name), ...openFieldZones(state, actor).map(zoneChoice), ...(state.players[actor].baseCards.length + state.players[actor].baseCovered.length < 6 ? ["zone:base"] : [])], min: 2, max: 2, prompt: "选择我方手牌或撤退区 1 张与裁剪角色同名的角色及其场上放置位置", choiceKind: "mixed" as const }; },
    validateTargets: (state, actor, _source, selected, context) => {
      const name = state.cards[eventOf(context, "CARDS_BANISHED")!.cardIds[0]]?.name;
      const cards = selected.filter((id) => (state.players[actor].hand.includes(id) || state.players[actor].retreat.includes(id)) && state.cards[id]?.name === name);
      const locations = selected.filter((id) => id === "zone:base" ? state.players[actor].baseCards.length + state.players[actor].baseCovered.length < 6 : id.startsWith("zone:") && openFieldZones(state, actor).includes(parseZone(id)));
      return cards.length === 1 && locations.length === 1 ? null : "必须选择 1 张同名角色和 1 个当前可用的战区或基地位置";
    },
    buildOperations: (state, actor, source, selected) => { const card = selected.find((id) => state.players[actor].hand.includes(id) || state.players[actor].retreat.includes(id))!; const location = selected.find((id) => id.startsWith("zone:"))!; return [location === "zone:base" ? { kind: "MOVE_TO_BASE", cardId: card, face: "up", sourceCardId: source } : { kind: "PLACE_FIELD", cardId: card, destination: parseZone(location), sourceCardId: source }]; },
  },
  {
    cardNo: "SP01-076", effectId: "spider-nemesis-morbius-return", label: "蜘蛛宿敌·莫比亚斯返场", activation: "action", sourceZones: ["retreat"], ruleRefs: ["301.12", "301.32", "304.2"],
    contract: {
      cost: "retreat-one-own-human-in-battle", target: "self-in-retreat-and-open-or-vacated-battle-zone",
      resolution: "place-self-in-battle", duration: "instant",
    },
    canActivate: (state, actor) => battleRoles(state, actor).some((id) => hasFeature(state, id, "人类")),
    targeting: (state, actor) => { const humans = battleRoles(state, actor).filter((id) => hasFeature(state, id, "人类")); const zones = [...new Set([...openFieldZones(state, actor), ...humans.map((id) => fieldZones.find((zone) => state.players[actor].field[zone].includes(id))!)])]; return { choices: [...humans, ...zones.map(zoneChoice)], min: 2, max: 2, prompt: "选择我方战区 1 张人类角色撤退，并选择莫比亚斯的放置战区", choiceKind: "mixed" as const }; },
    validateTargets: (state, actor, _source, selected) => { const human = selected.find((id) => battleRoles(state, actor).includes(id) && hasFeature(state, id, "人类")); const zone = selected.find((id) => id.startsWith("zone:")); const humanZone = human && fieldZones.find((candidate) => state.players[actor].field[candidate].includes(human)); return human && zone && (openFieldZones(state, actor).includes(parseZone(zone)) || parseZone(zone) === humanZone) ? null : "必须选择人类角色及其撤退后可用的战区"; },
    buildOperations: (_state, _actor, source, selected) => [{ kind: "RETREAT", cardIds: [selected.find((id) => !id.startsWith("zone:"))!], sourceCardId: source }, { kind: "PLACE_FIELD", cardId: source, destination: parseZone(selected.find((id) => id.startsWith("zone:"))!), sourceCardId: source, requiresPreviousSuccess: true }],
  },
  {
    cardNo: "SP01-076", effectId: "spider-nemesis-morbius-assault", label: "蜘蛛宿敌·莫比亚斯赋予强袭", trigger: "ATTACK_DECLARED", sourceZones: ["field"], ruleRefs: ["301.32", "304.1", "305.4"],
    onAttackTarget: true,
    contract: {
      cost: "none", target: "enemy-attacker-targeting-self",
      resolution: "grant-attacker-assault", duration: "turn",
    },
    eventFilter: (_state, actor, source, context) => { const event = eventOf(context, "ATTACK_DECLARED"); return Boolean(event && event.actor === opponentOf(actor) && event.target.kind === "character" && event.target.cardId === source); },
    buildOperations: (_state, _actor, source, _selected, context) => { const attacker = eventOf(context, "ATTACK_DECLARED")!.attackerId; return [{ kind: "GRANT_KEYWORD", grant: { id: `promo:${source}:morbius-assault:${attacker}`, sourceCardId: source, targetCardId: attacker, keyword: "assault", duration: "turn" } }]; },
  },
  {
    cardNo: "SP01-077", effectId: "multiverse-reversal-punk", label: "多元逆转·蛛网区域转换", activation: "response", sourceZones: ["hand"], ruleRefs: ["301.13", "301.15", "301.32", "304.2"],
    contract: {
      cost: "discard-self-from-hand", target: "all-own-web-in-retreat-or-all-own-web-in-void",
      resolution: "banish-from-retreat-or-return-from-void-to-retreat", duration: "instant",
    },
    canActivate: (state, actor, source) => state.players[actor].hand.includes(source) && multiverseReversalTargets(state, actor, source).choices.length > 0,
    targeting: (state, actor, source) => ({
      choices: multiverseReversalTargets(state, actor, source).choices, min: 1, max: 1,
      prompt: "选择裁剪撤退区全部蛛网角色，或把虚空区全部蛛网角色放进撤退区", choiceKind: "mixed",
    }),
    buildOperations: (state, actor, source, selected) => {
      const { retreat, fromVoid, choices } = multiverseReversalTargets(state, actor, source);
      if (!state.players[actor].hand.includes(source) || selected.length !== 1 || !choices.includes(selected[0])) return [];
      return [
        { kind: "DISCARD", cardIds: [source] },
        selected[0] === "mode:banish-retreat"
          ? { kind: "BANISH", cardIds: retreat, sourceCardId: source, requiresPreviousSuccess: true }
          : { kind: "RETREAT", fromZone: "void", cardIds: fromVoid, sourceCardId: source, requiresPreviousSuccess: true },
      ];
    },
  },
  {
    cardNo: "SP01-078", effectId: "mind-harbor-may", label: "心灵港湾·蛛网盖放", activation: "action", usage: "turn_once", sourceZones: ["base"], ruleRefs: ["301.12", "301.32", "304.2"],
    contract: {
      cost: "resolution-first:place-web-face-down-in-base", target: "one-own-web-in-retreat-and-self",
      resolution: "cover-self-after-placement", duration: "instant",
    },
    canActivate: (state, actor, source) => state.players[actor].baseCards.includes(source) && !state.usage.effectUseKeysThisTurn.includes(useKey(source, "mind-harbor-may")) && state.players[actor].baseCards.length + state.players[actor].baseCovered.length < 6 && state.players[actor].retreat.some((id) => hasFeature(state, id, "蛛网")),
    targeting: (state, actor) => ({ choices: state.players[actor].retreat.filter((id) => hasFeature(state, id, "蛛网")), min: 1, max: 1, prompt: "选择撤退区 1 张蛛网角色盖放进基地，随后盖伏梅姨" }),
    buildOperations: (_state, _actor, source, selected) => [{ kind: "MOVE_TO_BASE", cardId: selected[0], face: "down", sourceCardId: source }, { kind: "COVER", cardId: source, requiresPreviousSuccess: true }, { kind: "MARK_EFFECT_USED", key: useKey(source, "mind-harbor-may"), requiresPreviousSuccess: true }],
  },
  {
    cardNo: "SP01-079", effectId: "spider-companion-gwen-void", label: "蜘蛛伴侣·虚空压制", trigger: "CARDS_BANISHED", sourceZones: ["void"], ruleRefs: ["301.15", "301.32", "301.41", "304.1"],
    contract: {
      cost: "none", target: "one-enemy-in-battle",
      resolution: "power-minus-1000", duration: "turn",
    },
    eventFilter: (_state, _actor, source, context) => eventOf(context, "CARDS_BANISHED")?.cardIds.includes(source) ?? false,
    condition: (state, actor) => battleRoles(state, opponentOf(actor)).length > 0,
    targeting: (state, actor) => ({ choices: battleRoles(state, opponentOf(actor)), min: 1, max: 1, prompt: "选择敌方战区 1 张角色，本回合战力 -1000" }),
    buildOperations: (_state, _actor, source, selected) => [modifier(source, selected[0], "power", -1000, "gwen-void")],
  },
  {
    cardNo: "SP01-080", effectId: "spider-nemesis-shocker-field", label: "蜘蛛宿敌·惊悚战区入场", trigger: "CHARACTER_SUMMONED", sourceZones: ["field"], optional: true, ruleRefs: ["301.12", "301.32", "304.1"],
    contract: {
      cost: "none", target: "one-enemy-lv3-or-lower-in-battle",
      resolution: "move-to-enemy-base-face-up", duration: "instant",
    },
    eventFilter: (_state, actor, source, context) => { const event = eventOf(context, "CHARACTER_SUMMONED"); return event?.actor === actor && event.cardId === source && event.destination !== "base"; },
    condition: (state, actor) => movableToBase(state, opponentOf(actor)).some((id) => effectiveValueV2(state, id, "level") <= 3),
    targeting: (state, actor) => ({ choices: movableToBase(state, opponentOf(actor)).filter((id) => effectiveValueV2(state, id, "level") <= 3), min: 1, max: 1, prompt: "选择敌方战区 1 张 Lv3 或以下角色移动至敌方基地" }),
    buildOperations: (_state, _actor, source, selected) => [{ kind: "MOVE_BATTLE_BASE", cardId: selected[0], destination: "base" }],
  },
  {
    cardNo: "SP01-080", effectId: "spider-nemesis-shocker-base", label: "蜘蛛宿敌·惊悚基地入场", trigger: "CHARACTER_SUMMONED", sourceZones: ["base"], optional: true, ruleRefs: ["301.12", "301.32", "304.1"],
    contract: {
      cost: "none", target: "one-enemy-lv3-or-lower-in-base-and-enemy-open-battle-zone",
      resolution: "move-to-chosen-enemy-battle-zone", duration: "instant",
    },
    eventFilter: (_state, actor, source, context) => { const event = eventOf(context, "CHARACTER_SUMMONED"); return event?.actor === actor && event.cardId === source && event.destination === "base"; },
    condition: (state, actor) => shockerBaseTargets(state, opponentOf(actor)).length > 0,
    targeting: (state, actor) => ({ choices: [...shockerBaseTargets(state, opponentOf(actor)), ...openFieldZones(state, opponentOf(actor)).map(zoneChoice)], min: 2, max: 2, prompt: "选择敌方基地 1 张 Lv3 或以下角色及其敌方战区放置位置", choiceKind: "mixed" as const }),
    validateTargets: (state, actor, _source, selected) => {
      const enemy = opponentOf(actor);
      const cards = selected.filter((id) => shockerBaseTargets(state, enemy).includes(id));
      const zones = selected.filter((id) => id.startsWith("zone:") && openFieldZones(state, enemy).includes(parseZone(id)));
      return cards.length === 1 && zones.length === 1 ? null : "必须选择敌方基地 1 张 Lv3 或以下角色和 1 个敌方空战区";
    },
    buildOperations: (state, actor, source, selected) => [{ kind: "MOVE_BATTLE_BASE", cardId: selected.find((id) => state.players[opponentOf(actor)].baseCards.includes(id))!, destination: parseZone(selected.find((id) => id.startsWith("zone:"))!), sourceCardId: source }],
  },
];
