import {
  battleRoles,
  canMoveByEffect,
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
import { ifSuccessful, pairedTargets, placeOnField } from "../../effects/combinations";
import type { GameStateV2, PlayerIndex } from "../../model";
import { effectiveValueV2 } from "../../effects/effectiveValues";
import { effectTargetFilter } from "../../effects/targeting";
import { battleControllerV2 } from "../../control";
import { type EffectDefinitionV2 } from "../../effects/registry";

import { modifier, sourceAttached, followedHostToRetreat, hostAttacked, sourceSummoned, ownWebPlaced, stateRetreatBySource } from "./mechanisms";

function hulkOptions(state: GameStateV2, actor: PlayerIndex, source: string) {
  const allowed = effectTargetFilter(state, source);
  const costs = battleRoles(state, actor).filter(id => state.cards[id]?.name.includes("浩克") && allowed(id));
  const enemies = battleRoles(state, opponentOf(actor)).filter(allowed);
  return costs.map(cost => {
    const level = effectiveValueV2(state, cost, "level");
    const targets = enemies.filter(enemy => effectiveValueV2(state, enemy, "level") === level);
    const zones = [...openFieldZones(state, actor), fieldZoneOf(state, actor, cost)!].map(zoneChoice);
    return { cost, targets, zones };
  });
}

function placeSelfInBattle(prompt: string): Required<Pick<EffectDefinitionV2, "condition" | "targeting" | "buildOperations">> {
  return {
    condition: (state, actor) => openFieldZones(state, actor).length > 0,
    targeting: (state, actor) => ({
      choices: openFieldZones(state, actor).map(zoneChoice), min: 1, max: 1, prompt, choiceKind: "field_location",
    }),
    buildOperations: (_state, _actor, source, selected) => [
      { kind: "PLACE_FIELD", cardId: source, destination: parseZone(selected[0]), sourceCardId: source },
    ],
  };
}

export const yellowEffects: EffectDefinitionV2[] = [
  {
    cardNo: "SP01-021",
    effectId: "web-of-destiny-attach",
    contract: {
      cost: "none", target: "one-own-web-in-hand-and-own-field-host",
      resolution: "attach-hand-card-to-host", duration: "instant",
    },
    label: "命运之网·结附",
    trigger: "CHARACTER_PLACED",
    sourceZones: ["base"],
    optional: true,
    usage: "turn_once",
    ruleRefs: ["301.12", "301.25", "301.32", "304.1", "305.6"],
    eventFilter: ownWebPlaced,
    condition: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "web-of-destiny-attach"))
      && state.players[actor].hand.some((id) => hasFeature(state, id, "蛛网")) && faceUpRoles(state, actor).length > 0,
    targeting: (state, actor) => ({ choices: [...state.players[actor].hand.filter((id) => hasFeature(state, id, "蛛网")), ...faceUpRoles(state, actor)], min: 2, max: 2, prompt: "选择 1 张【蛛网】手牌及场上 1 张角色作为结附宿主", choiceKind: "mixed" as const }),
    validateTargets: (state, actor, _source, selected) => selected.filter((id) => state.players[actor].hand.includes(id) && hasFeature(state, id, "蛛网")).length === 1 && selected.filter((id) => faceUpRoles(state, actor).includes(id)).length === 1 ? null : "必须分别选择【蛛网】手牌和场上宿主各 1 张",
    buildOperations: (state, actor, source, selected) => {
      const card = selected.find((id) => state.players[actor].hand.includes(id))!;
      const host = selected.find((id) => faceUpRoles(state, actor).includes(id))!;
      return [{ kind: "ATTACH", cardId: card, hostCardId: host, sourceCardId: source }, { kind: "MARK_EFFECT_USED", key: useKey(source, "web-of-destiny-attach"), requiresPreviousSuccess: true }];
    },
  },
  {
    cardNo: "SP01-021",
    effectId: "web-of-destiny-return",
    contract: {
      cost: "none", target: "self-in-void",
      resolution: "place-face-up-in-own-base", duration: "instant",
    },
    label: "命运之网·虚空归来",
    trigger: "CARDS_BANISHED",
    sourceZones: ["void"],
    optional: true,
    ruleRefs: ["301.15", "301.32", "304.1", "305.6"],
    eventFilter: (state, actor, source, context) => {
      const event = eventOf(context, "CARDS_BANISHED");
      return Boolean(event?.cardIds.includes(source) && event.sourceCardId && state.cards[event.sourceCardId]?.owner === actor);
    },
    condition: (state, actor) => state.players[actor].baseCards.length + state.players[actor].baseCovered.length < 6,
    buildOperations: (_state, _actor, source) => [{ kind: "MOVE_TO_BASE", cardId: source, face: "up" }],
  },
  {
    cardNo: "SP01-022",
    effectId: "phantom-strike-attach-combo",
    contract: {
      cost: "none", target: "host-of-this-attachment",
      resolution: "grant-host-combo", duration: "turn",
    },
    label: "瞬击魅影·结附连击",
    trigger: "CARD_ATTACHED",
    sourceZones: ["attachment"],
    ruleRefs: ["301.25", "301.32", "304.1", "305.3"],
    eventFilter: sourceAttached,
    buildOperations: (_state, _actor, source, _selected, context) => {
      const host = eventOf(context, "CARD_ATTACHED")!.hostCardId;
      return [{ kind: "GRANT_KEYWORD", grant: { id: `promo:${source}:phantom-combo:${host}`, sourceCardId: source, targetCardId: host, keyword: "combo", duration: "turn" } }];
    },
  },
  {
    cardNo: "SP01-022",
    effectId: "phantom-strike-victory-swap",
    contract: {
      cost: "resolution-first:swap-hand-self-with-winning-web", target: "own-winning-web-attacker-and-self",
      resolution: "grant-self-combo-after-swap", duration: "turn",
    },
    label: "瞬击魅影·胜利替换",
    trigger: "CHARACTER_BATTLE_RESOLVED",
    sourceZones: ["hand"],
    optional: true,
    ruleRefs: ["301.20", "301.23", "301.32", "304.1", "305.3", "305.6"],
    eventFilter: (state, actor, _source, context) => {
      const event = eventOf(context, "CHARACTER_BATTLE_RESOLVED");
      return Boolean(event && event.winnerCardId === event.attackerId && battleRoles(state, actor).includes(event.attackerId) && canMoveByEffect(state, event.attackerId) && hasFeature(state, event.attackerId, "蛛网"));
    },
    buildOperations: (_state, _actor, source, _selected, context) => {
      const attacker = eventOf(context, "CHARACTER_BATTLE_RESOLVED")!.attackerId;
      return [
        { kind: "SWAP_POSITIONS", cardIds: [source, attacker], sourceCardId: source },
        { kind: "GRANT_KEYWORD", grant: { id: `promo:${source}:phantom-victory-combo`, sourceCardId: source, targetCardId: source, keyword: "combo", duration: "turn" }, requiresPreviousSuccess: true },
      ];
    },
  },
  {
    cardNo: "SP01-023",
    effectId: "spider-nemesis-venom-knull",
    contract: {
      cost: "none", target: "knull-host-of-this-attachment",
      resolution: "retreat-host", duration: "instant",
    },
    label: "蜘蛛宿敌·毒液吞噬纳尔",
    trigger: "CARD_ATTACHED",
    sourceZones: ["attachment"],
    ruleRefs: ["301.14", "301.25", "301.32", "304.1"],
    eventFilter: (state, _actor, source, context) => {
      const event = eventOf(context, "CARD_ATTACHED");
      return Boolean(event?.cardId === source && state.cards[event.hostCardId]?.name.includes("纳尔"));
    },
    buildOperations: (_state, _actor, _source, _selected, context) => [{ kind: "RETREAT", cardIds: [eventOf(context, "CARD_ATTACHED")!.hostCardId] }],
  },
  {
    cardNo: "SP01-023",
    effectId: "spider-nemesis-venom-boost",
    contract: {
      cost: "banish-own-lv3-or-lower-human-in-battle", target: "self",
      resolution: "gain-banished-human-power", duration: "turn",
    },
    label: "蜘蛛宿敌·毒液吞噬增幅",
    activation: "response",
    usage: "turn_once",
    sourceZones: ["field"],
    ruleRefs: ["301.15", "301.32", "301.41", "304.2"],
    canActivate: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "spider-nemesis-venom-boost")) && battleRoles(state, actor).some((id) => effectiveValueV2(state, id, "level") <= 3 && hasFeature(state, id, "人类")),
    targeting: (state, actor) => ({ choices: battleRoles(state, actor).filter((id) => effectiveValueV2(state, id, "level") <= 3 && hasFeature(state, id, "人类")), min: 1, max: 1, prompt: "选择我方战区 1 张 Lv3 或以下【人类】角色裁剪" }),
    buildOperations: (state, _actor, source, selected) => {
      const power = effectiveValueV2(state, selected[0], "power");
      return [{ kind: "BANISH", cardIds: [selected[0]], sourceCardId: source }, { ...modifier(source, source, "power", power, "venom-boost"), requiresPreviousSuccess: true }, { kind: "MARK_EFFECT_USED", key: useKey(source, "spider-nemesis-venom-boost"), requiresPreviousSuccess: true }];
    },
  },
  {
    cardNo: "SP01-024",
    effectId: "mecha-pilot-penny-return",
    contract: {
      cost: "resolution-first:place-self-from-retreat", target: "open-battle-zone-and-another-own-machine-in-retreat",
      resolution: "attach-machine-to-self-after-placement", duration: "instant",
    },
    label: "驾驶机甲·潘妮回归",
    trigger: "CARDS_RETREATED",
    sourceZones: ["retreat"],
    optional: true,
    ruleRefs: ["301.12", "301.25", "301.32", "304.1", "305.6"],
    eventFilter: followedHostToRetreat,
    condition: (state, actor, source) => openFieldZones(state, actor).length > 0 && state.players[actor].retreat.some((id) => id !== source && hasFeature(state, id, "机械")),
    targeting: (state, actor, source) => ({ choices: [...openFieldZones(state, actor).map(zoneChoice), ...state.players[actor].retreat.filter((id) => id !== source && hasFeature(state, id, "机械"))], min: 2, max: 2, prompt: "选择此卡的放置战区，并选择我方撤退区 1 张【机械】角色结附于此卡", choiceKind: "mixed" as const }),
    validateTargets: (state, actor, source, selected) => selected.filter((id) => id.startsWith("zone:") && openFieldZones(state, actor).includes(parseZone(id))).length === 1 && selected.filter((id) => id !== source && state.players[actor].retreat.includes(id) && hasFeature(state, id, "机械")).length === 1 ? null : "必须选择 1 个空战区和 1 张撤退区【机械】角色",
    buildOperations: (state, actor, source, selected) => {
      const zone = parseZone(selected.find((id) => id.startsWith("zone:"))!);
      const machine = selected.find((id) => state.players[actor].retreat.includes(id) && id !== source)!;
      return [{ kind: "PLACE_FIELD", cardId: source, destination: zone, sourceCardId: source }, { kind: "ATTACH", cardId: machine, hostCardId: source, sourceCardId: source, requiresPreviousSuccess: true }];
    },
  },
  {
    cardNo: "SP01-025",
    effectId: "gunfire-negotiation-attack-banish",
    contract: {
      cost: "none", target: "own-deck-top-one",
      resolution: "banish-top-one", duration: "instant",
    },
    label: "枪火谈判·攻击裁剪",
    trigger: "ATTACK_DECLARED",
    sourceZones: ["attachment"],
    ruleRefs: ["301.15", "301.25", "301.32", "304.1"],
    eventFilter: hostAttacked,
    condition: (state, actor) => state.players[actor].deck.length > 0,
    buildOperations: (_state, actor, source) => [{ kind: "BANISH_DECK_TOP", actor, count: 1, sourceCardId: source }],
  },
  {
    cardNo: "SP01-025",
    effectId: "gunfire-negotiation-summon-search",
    contract: {
      cost: "resolution-first:reveal-up-to-three-from-deck", target: "one-web-among-revealed-if-present-and-remaining-cards",
      resolution: "add-web-to-hand-then-banish-rest", duration: "instant",
    },
    label: "枪火谈判·号召检索",
    trigger: "CHARACTER_SUMMONED",
    sourceZones: ["field", "base"],
    ruleRefs: ["301.12", "301.15", "301.28", "301.32", "304.1"],
    eventFilter: sourceSummoned,
    condition: (state, actor) => state.players[actor].deck.length > 0,
    targeting: (state, actor) => {
      const top = state.players[actor].deck.slice(0, 3);
      const web = top.filter((id) => hasFeature(state, id, "蛛网"));
      return { choices: web, min: web.length > 0 ? 1 : 0, max: web.length > 0 ? 1 : 0, prompt: web.length > 0 ? "从展示的卡组顶 3 张中选择 1 张【蛛网】角色加入手牌" : "卡组顶 3 张没有【蛛网】角色，全部裁剪" };
    },
    buildOperations: (state, actor, source, selected) => {
      const top = state.players[actor].deck.slice(0, 3);
      const chosen = selected[0];
      const rest = top.filter((id) => id !== chosen);
      return [
        { kind: "REVEAL", cardIds: top, sourceCardId: source },
        ...(chosen ? [{ kind: "MOVE_TO_HAND" as const, cardIds: [chosen], sourceCardId: source, requiresPreviousSuccess: true }] : []),
        ...(rest.length ? [{ kind: "BANISH" as const, cardIds: rest, sourceCardId: source, requiresPreviousSuccess: true }] : []),
      ];
    },
  },
  {
    cardNo: "SP01-026",
    effectId: "watch-beloved-attachment-swap",
    contract: {
      cost: "none", target: "self-and-human-host",
      resolution: "swap-attachment-and-host", duration: "instant",
    },
    label: "守望挚爱·结附替换",
    activation: "action",
    usage: "turn_once",
    sourceZones: ["attachment"],
    ruleRefs: ["301.23", "301.25", "301.32", "304.2"],
    canActivate: (state, _actor, source) => {
      const host = Object.entries(state.attachments).find(([, cards]) => cards.includes(source))?.[0];
      return Boolean(host && canMoveByEffect(state, source, host) && hasFeature(state, host, "人类") && !state.usage.effectUseKeysThisTurn.includes(useKey(source, "watch-beloved-attachment-swap")));
    },
    buildOperations: (state, _actor, source) => {
      const host = Object.entries(state.attachments).find(([, cards]) => cards.includes(source))![0];
      return [{ kind: "SWAP_POSITIONS", cardIds: [source, host], sourceCardId: source, requireAttachment: true }, { kind: "MARK_EFFECT_USED", key: useKey(source, "watch-beloved-attachment-swap"), requiresPreviousSuccess: true }];
    },
  },
  {
    cardNo: "SP01-026",
    effectId: "watch-beloved-hand-swap",
    contract: {
      cost: "resolution-first:swap-self-from-hand", target: "own-ghost-spider-or-gwen-and-one-enemy-in-battle",
      resolution: "swap-then-enemy-power-minus-1000", duration: "turn",
    },
    label: "守望挚爱·手牌应对替换",
    activation: "response",
    sourceZones: ["hand"],
    ruleRefs: ["301.20", "301.23", "301.32", "301.41", "304.2"],
    canActivate: (state, actor) => faceUpRoles(state, actor).filter(id => canMoveByEffect(state, id)).some((id) => state.cards[id]?.name.includes("幽灵蜘蛛") || state.cards[id]?.name.includes("格温")) && battleRoles(state, opponentOf(actor)).length > 0,
    targeting: (state, actor) => ({ choices: [...faceUpRoles(state, actor).filter(id => canMoveByEffect(state, id)).filter((id) => state.cards[id]?.name.includes("幽灵蜘蛛") || state.cards[id]?.name.includes("格温")), ...battleRoles(state, opponentOf(actor))], min: 2, max: 2, prompt: "选择我方场上【幽灵蜘蛛】或【格温】互相替换，并选择敌方战区 1 张角色战力 -1000", choiceKind: "mixed" as const }),
    validateTargets: (state, actor, _source, selected) => selected.filter((id) => faceUpRoles(state, actor).filter(id => canMoveByEffect(state, id)).includes(id) && (state.cards[id]?.name.includes("幽灵蜘蛛") || state.cards[id]?.name.includes("格温"))).length === 1 && selected.filter((id) => battleRoles(state, opponentOf(actor)).includes(id)).length === 1 ? null : "必须分别选择合法的我方替换角色和敌方战区角色",
    buildOperations: (state, actor, source, selected) => {
      const ally = selected.find((id) => faceUpRoles(state, actor).filter(id => canMoveByEffect(state, id)).includes(id))!;
      const enemy = selected.find((id) => battleRoles(state, opponentOf(actor)).includes(id))!;
      return [{ kind: "SWAP_POSITIONS", cardIds: [source, ally], sourceCardId: source }, { ...modifier(source, enemy, "power", -1000, "watch-beloved"), requiresPreviousSuccess: true }];
    },
  },
  {
    cardNo: "SP01-027",
    effectId: "symbiote-suit-detach",
    contract: {
      cost: "none", target: "self-as-attachment-and-open-battle-zone",
      resolution: "detach-self-into-battle", duration: "instant",
    },
    label: "共生战衣·解除至战区",
    trigger: "CARD_ATTACHED",
    sourceZones: ["attachment"],
    optional: true,
    ruleRefs: ["301.23", "301.25", "301.32", "304.1", "305.6"],
    eventFilter: (state, _actor, source, context) => {
      const event = eventOf(context, "CARD_ATTACHED");
      return Boolean(event?.cardId === source && hasFeature(state, event.hostCardId, "蛛网"));
    },
    ...placeSelfInBattle("选择此卡解除后的空战区"),
    condition: (state, actor, source) => canMoveByEffect(state, source) && openFieldZones(state, actor).length > 0,
    buildOperations: (_state, _actor, source, [zone]) => [{ kind: "DETACH", cardId: source, destination: parseZone(zone) }],
  },
  {
    cardNo: "SP01-028",
    effectId: "web-warrior-ultimate-return",
    contract: {
      cost: "none", target: "self-in-retreat-and-open-battle-zone",
      resolution: "return-self-to-battle", duration: "instant",
    },
    label: "纵横二代·跟随回场",
    trigger: "CARDS_RETREATED",
    sourceZones: ["retreat"],
    optional: true,
    ruleRefs: ["301.12", "301.25", "301.32", "304.1", "305.6"],
    eventFilter: followedHostToRetreat,
    ...placeSelfInBattle("选择此卡返回的空战区"),
  },
  {
    cardNo: "SP01-029",
    effectId: "spider-mecha-attach",
    contract: {
      cost: "resolution-first:attach-self-from-base", target: "one-other-own-field-character",
      resolution: "host-range-plus-one", duration: "turn",
    },
    label: "蜘蛛机甲·基地结附",
    activation: "action",
    usage: "turn_once",
    sourceZones: ["base"],
    ruleRefs: ["301.25", "301.32", "301.41", "304.2"],
    canActivate: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "spider-mecha-attach")) && faceUpRoles(state, actor).some((id) => id !== source),
    targeting: (state, actor, source) => ({ choices: faceUpRoles(state, actor).filter((id) => id !== source), min: 1, max: 1, prompt: "选择我方场上 1 张角色作为结附宿主，本回合该角色 R+1" }),
    buildOperations: (_state, _actor, source, selected) => [{ kind: "ATTACH", cardId: source, hostCardId: selected[0], sourceCardId: source }, { ...modifier(source, selected[0], "range", 1, "spider-mecha-range"), requiresPreviousSuccess: true }, { kind: "MARK_EFFECT_USED", key: useKey(source, "spider-mecha-attach"), requiresPreviousSuccess: true }],
  },
  {
    cardNo: "SP01-030",
    effectId: "multiverse-invitation-attach-draw",
    contract: {
      cost: "banish-self-and-one-web-from-own-retreat", target: "controller",
      resolution: "draw-two-after-banishment", duration: "instant",
    },
    label: "多元邀请·结附裁剪抽牌",
    trigger: "CARD_ATTACHED",
    sourceZones: ["attachment"],
    optional: true,
    ruleRefs: ["301.12", "301.15", "301.25", "301.32", "304.1", "305.6"],
    eventFilter: sourceAttached,
    condition: (state, actor, source) => state.players[actor].retreat.some((id) => id !== source && hasFeature(state, id, "蛛网")) && state.players[actor].deck.length >= 2,
    targeting: (state, actor, source) => ({ choices: state.players[actor].retreat.filter((id) => id !== source && hasFeature(state, id, "蛛网")), min: 1, max: 1, prompt: "选择我方撤退区 1 张【蛛网】角色，与此卡一同裁剪；如此做后抽 2 张" }),
    buildOperations: (_state, actor, source, selected) => [{ kind: "BANISH", cardIds: [source, selected[0]], sourceCardId: source }, { kind: "DRAW", actor, count: 2, sourceCardId: source, requiresPreviousSuccess: true }],
  },
  {
    cardNo: "SP01-030",
    effectId: "multiverse-invitation-action-draw",
    contract: {
      cost: "banish-one-web-from-hand", target: "controller",
      resolution: "draw-one-after-banishment", duration: "instant",
    },
    label: "多元邀请·手牌裁剪抽牌",
    activation: "action",
    usage: "turn_once",
    sourceZones: ["field"],
    ruleRefs: ["301.12", "301.15", "301.32", "304.2"],
    canActivate: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "multiverse-invitation-action-draw")) && state.players[actor].hand.some((id) => hasFeature(state, id, "蛛网")) && state.players[actor].deck.length > 0,
    targeting: (state, actor) => ({ choices: state.players[actor].hand.filter((id) => hasFeature(state, id, "蛛网")), min: 1, max: 1, prompt: "选择 1 张【蛛网】手牌裁剪；如此做后抽 1 张" }),
    buildOperations: (_state, actor, source, selected) => [{ kind: "BANISH", cardIds: [selected[0]], sourceCardId: source }, { kind: "DRAW", actor, count: 1, sourceCardId: source, requiresPreviousSuccess: true }, { kind: "MARK_EFFECT_USED", key: useKey(source, "multiverse-invitation-action-draw"), requiresPreviousSuccess: true }],
  },
  {
    cardNo: "SP01-031",
    effectId: "stand-righteous-defeat-banish",
    contract: {
      cost: "resolution-first:banish-top-three", target: "own-deck-top-three",
      resolution: "banish-with-source-for-void-return", duration: "instant",
    },
    label: "坚守正道·战败裁剪",
    trigger: "CHARACTER_BATTLE_RESOLVED",
    sourceZones: ["retreat"],
    ruleRefs: ["301.15", "301.20", "301.32", "304.1"],
    eventFilter: (_state, _actor, source, context) => eventOf(context, "CHARACTER_BATTLE_RESOLVED")?.defeatedCardIds.includes(source) ?? false,
    condition: (state, actor) => state.players[actor].deck.length >= 3,
    buildOperations: (_state, actor, source) => [{ kind: "BANISH_DECK_TOP", actor, count: 3, sourceCardId: source }],
  },
  {
    cardNo: "SP01-031",
    effectId: "stand-righteous-void-return",
    contract: {
      cost: "none", target: "lowest-level-own-web-in-void-and-open-battle-zone",
      resolution: "place-web-in-battle", duration: "instant",
    },
    label: "坚守正道·虚空援军",
    trigger: "CARDS_BANISHED",
    sourceZones: ["retreat"],
    ruleRefs: ["301.12", "301.15", "301.32", "304.1"],
    eventFilter: (_state, _actor, source, context) => {
      const event = eventOf(context, "CARDS_BANISHED");
      return event?.sourceCardId === source && event.cardIds.length === 3;
    },
    condition: (state, actor) => openFieldZones(state, actor).length > 0 && state.players[actor].void.some((id) => hasFeature(state, id, "蛛网")),
    targeting: (state, actor) => {
      const web = state.players[actor].void.filter((id) => hasFeature(state, id, "蛛网"));
      const minimum = Math.min(...web.map((id) => effectiveValueV2(state, id, "level")));
      return { choices: [...web.filter((id) => effectiveValueV2(state, id, "level") === minimum), ...openFieldZones(state, actor).map(zoneChoice)], min: 2, max: 2, prompt: "选择虚空区 Lv 最低的 1 张【蛛网】角色及其放置战区", choiceKind: "mixed" as const };
    },
    validateTargets: (state, actor, _source, selected) => {
      const web = state.players[actor].void.filter((id) => hasFeature(state, id, "蛛网"));
      const minimum = Math.min(...web.map((id) => effectiveValueV2(state, id, "level")));
      return selected.filter((id) => web.includes(id) && effectiveValueV2(state, id, "level") === minimum).length === 1 && selected.filter((id) => id.startsWith("zone:") && openFieldZones(state, actor).includes(parseZone(id))).length === 1 ? null : "必须选择虚空区 Lv 最低的【蛛网】角色和 1 个空战区";
    },
    buildOperations: (_state, _actor, source, selected) => [{ kind: "PLACE_FIELD", cardId: selected.find((id) => !id.startsWith("zone:"))!, destination: parseZone(selected.find((id) => id.startsWith("zone:"))!), sourceCardId: source }],
  },
  {
    cardNo: "SP01-032",
    effectId: "alliance-leader-void-draw",
    contract: {
      cost: "banish-own-deck-top-three", target: "controller",
      resolution: "draw-one-after-banishment", duration: "instant",
    },
    label: "联盟领袖·蛛网虚空抽牌",
    trigger: "CARDS_BANISHED",
    sourceZones: ["void"],
    optional: true,
    ruleRefs: ["301.12", "301.15", "301.32", "304.1", "305.6"],
    eventFilter: (state, actor, source, context) => {
      const event = eventOf(context, "CARDS_BANISHED");
      return Boolean(event?.cardIds.includes(source) && event.sourceCardId && hasFeature(state, event.sourceCardId, "蛛网") && state.cards[event.sourceCardId]?.owner === actor);
    },
    condition: (state, actor) => state.players[actor].deck.length >= 3,
    buildOperations: (_state, actor, source) => [{ kind: "BANISH_DECK_TOP", actor, count: 3, sourceCardId: source }, { kind: "DRAW", actor, count: 1, sourceCardId: source, requiresPreviousSuccess: true }],
  },
  {
    cardNo: "SP01-034",
    effectId: "ultimate-mode-clear-attachments",
    contract: {
      cost: "none", target: "all-other-attachments-on-same-host",
      resolution: "retreat-other-attachments", duration: "instant",
    },
    label: "终极模式·清除结附",
    trigger: "CARD_ATTACHED",
    sourceZones: ["attachment"],
    ruleRefs: ["301.14", "301.25", "301.32", "304.1"],
    eventFilter: sourceAttached,
    condition: (state, _actor, source, context) => (state.attachments[eventOf(context, "CARD_ATTACHED")!.hostCardId] ?? []).some((id) => id !== source),
    buildOperations: (state, _actor, source, _selected, context) => [{ kind: "RETREAT", cardIds: (state.attachments[eventOf(context, "CARD_ATTACHED")!.hostCardId] ?? []).filter((id) => id !== source) }],
  },
  {
    cardNo: "SP01-034",
    effectId: "ultimate-mode-response-boost",
    contract: {
      cost: "banish-one-web-from-own-retreat", target: "host-of-this-attachment",
      resolution: "host-power-plus-1000", duration: "turn",
    },
    label: "终极模式·应对增幅",
    activation: "response",
    usage: "turn_once",
    sourceZones: ["attachment"],
    ruleRefs: ["301.15", "301.25", "301.32", "301.41", "304.2"],
    canActivate: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "ultimate-mode-response-boost")) && state.players[actor].retreat.some((id) => hasFeature(state, id, "蛛网")) && Boolean(Object.entries(state.attachments).find(([, cards]) => cards.includes(source))),
    targeting: (state, actor) => ({ choices: state.players[actor].retreat.filter((id) => hasFeature(state, id, "蛛网")), min: 1, max: 1, prompt: "选择我方撤退区 1 张【蛛网】角色裁剪；如此做后宿主本回合战力 +1000" }),
    buildOperations: (state, _actor, source, selected) => {
      const host = Object.entries(state.attachments).find(([, cards]) => cards.includes(source))![0];
      return [{ kind: "BANISH", cardIds: [selected[0]], sourceCardId: source }, { ...modifier(source, host, "power", 1000, "ultimate-mode"), requiresPreviousSuccess: true }, { kind: "MARK_EFFECT_USED", key: useKey(source, "ultimate-mode-response-boost"), requiresPreviousSuccess: true }];
    },
  },
  {
    cardNo: "SP01-035",
    effectId: "destiny-mirror-prowler",
    contract: {
      cost: "banish-self", target: "own-lv3-spider-man-in-void-and-field-position-after-banish",
      resolution: "place-spider-man-on-field-after-banish", duration: "instant",
    },
    label: "命运镜像·蜘蛛侠替身",
    trigger: "CHARACTER_BATTLE_RESOLVED",
    sourceZones: ["field"],
    optional: true,
    ruleRefs: ["301.15", "301.20", "301.32", "304.1", "305.6"],
    eventFilter: (state, actor, _source, context) => {
      const event = eventOf(context, "CHARACTER_BATTLE_RESOLVED");
      return Boolean(event?.defeatedCardIds.some((id) => battleControllerV2(state, event, id) === actor && hasFeature(state, id, "人类")));
    },
    ...pairedTargets(
      (state, actor, source) => {
        const freed = fieldZoneOf(state, actor, source);
        const candidates = state.players[actor].void.filter(id => effectiveValueV2(state, id, "level") === 3 && state.cards[id]?.name.includes("蜘蛛侠"));
        return [candidates, freed ? [...fieldChoices(state, actor), zoneChoice(freed)] : []];
      },
      "裁剪此卡，选择虚空区 1 张 Lv3【蜘蛛侠】及放置位置（战区或基地）",
      (_state, _actor, source, card, zone) => ifSuccessful(
        { kind: "BANISH", cardIds: [source], sourceCardId: source },
        placeOnField(card, parseLocation(zone), source),
      ),
    ),
  },
  {
    cardNo: "SP01-036",
    effectId: "spider-sense-return-yellow",
    contract: {
      cost: "banish-self", target: "one-own-yellow-human-in-field",
      resolution: "return-human-to-hand", duration: "instant",
    },
    label: "蜘蛛感应·黄色人类回手",
    activation: "response",
    usage: "turn_once",
    sourceZones: ["field", "base", "attachment"],
    ruleRefs: ["301.15", "301.25", "301.32", "304.2"],
    canActivate: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "spider-sense-return-yellow")) && faceUpRoles(state, actor).some((id) => id !== source && state.cards[id]?.attribute === 2 && hasFeature(state, id, "人类")),
    targeting: (state, actor, source) => ({ choices: faceUpRoles(state, actor).filter((id) => id !== source && state.cards[id]?.attribute === 2 && hasFeature(state, id, "人类")), min: 1, max: 1, prompt: "裁剪此卡，并选择我方场上 1 张黄色【人类】角色移回手牌" }),
    buildOperations: (_state, _actor, source, selected) => [{ kind: "BANISH", cardIds: [source], sourceCardId: source }, { kind: "RETURN_TO_HAND", cardIds: [selected[0]], requiresPreviousSuccess: true }, { kind: "MARK_EFFECT_USED", key: useKey(source, "spider-sense-return-yellow"), requiresPreviousSuccess: true }],
  },
  {
    cardNo: "SP01-037",
    effectId: "spider-mentor-woman-return",
    contract: {
      cost: "none", target: "self-in-retreat",
      resolution: "place-face-up-in-own-base", duration: "instant",
    },
    label: "蜘蛛导师·蜘蛛女侠回基地",
    trigger: "CARDS_RETREATED",
    sourceZones: ["retreat"],
    optional: true,
    ruleRefs: ["301.12", "301.25", "301.32", "304.1", "305.6"],
    eventFilter: followedHostToRetreat,
    condition: (state, actor) => state.players[actor].baseCards.length + state.players[actor].baseCovered.length < 6,
    buildOperations: (_state, _actor, source) => [{ kind: "MOVE_TO_BASE", cardId: source, face: "up", sourceCardId: source }],
  },
  {
    cardNo: "SP01-038",
    effectId: "spider-nemesis-boomerang",
    contract: {
      cost: "retreat-self", target: "one-enemy-face-up-field-character",
      resolution: "enemy-power-minus-1000", duration: "turn",
    },
    label: "蜘蛛宿敌·回旋镖",
    activation: "action",
    usage: "turn_once",
    sourceZones: ["field"],
    ruleRefs: ["301.12", "301.14", "301.32", "301.41", "304.2"],
    canActivate: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "spider-nemesis-boomerang")) && faceUpRoles(state, opponentOf(actor)).length > 0,
    targeting: (state, actor) => ({ choices: faceUpRoles(state, opponentOf(actor)), min: 1, max: 1, prompt: "撤退此卡，并选择敌方场上 1 张角色本回合战力 -1000" }),
    buildOperations: (_state, _actor, source, selected) => [{ kind: "RETREAT", cardIds: [source] }, { ...modifier(source, selected[0], "power", -1000, "boomerang"), requiresPreviousSuccess: true }, { kind: "MARK_EFFECT_USED", key: useKey(source, "spider-nemesis-boomerang"), requiresPreviousSuccess: true }],
  },
  {
    cardNo: "SP01-038",
    effectId: "spider-nemesis-boomerang-draw",
    contract: {
      cost: "none", target: "controller",
      resolution: "draw-one-on-retreat-caused-by-source", duration: "instant",
    },
    label: "蜘蛛宿敌·回旋镖额外抽牌",
    trigger: "CARDS_RETREATED",
    sourceZones: ["retreat"],
    ruleRefs: ["301.12", "301.32", "304.1"],
    eventFilter: stateRetreatBySource,
    condition: (state, actor) => state.players[actor].deck.length > 0,
    buildOperations: (_state, actor, source) => [{ kind: "DRAW", actor, count: 1, sourceCardId: source }],
  },
  {
    cardNo: "SP01-039",
    effectId: "consciousness-spore-ultron",
    contract: {
      cost: "resolution-first:place-ultron-from-retreat", target: "another-own-ultron-in-retreat-and-open-battle-zone-and-own-hand",
      resolution: "place-ultron-then-move-entire-hand-face-down-to-base", duration: "instant",
    },
    label: "意识孢子·奥创扩散",
    trigger: "CARD_PLACED_FIELD_BY_EFFECT",
    sourceZones: ["field"],
    ruleRefs: ["301.12", "301.23", "301.32", "304.1"],
    eventFilter: (_state, _actor, source, context) => {
      const event = eventOf(context, "CARD_PLACED_FIELD_BY_EFFECT");
      return event?.cardId === source && event.fromZone === "retreat";
    },
    ...pairedTargets(
      (state, actor, source) => {
        const player = state.players[actor];
        const candidates = player.baseCards.length + player.baseCovered.length > 3
          ? [] : player.retreat.filter(id => id !== source && state.cards[id]?.name.includes("奥创"));
        return [candidates, openFieldZones(state, actor).map(zoneChoice)];
      },
      "选择撤退区另一张【奥创】及其放置战区，如此做后盖放全部手牌",
      (state, actor, source, card, zone) => ifSuccessful(
        placeOnField(card, parseLocation(zone), source),
        ...state.players[actor].hand.map((cardId) => ({ kind: "MOVE_TO_BASE" as const, cardId, face: "down" as const, sourceCardId: source })),
      ),
    ),
  },
  {
    cardNo: "SP01-040",
    effectId: "suppression-device-hulk",
    contract: {
      cost: "banish-one-own-hulk-in-battle", target: "open-battle-zone-and-enemy-at-banished-hulk-level",
      resolution: "place-self-and-reduce-enemy-power-by-1000-per-level", duration: "turn",
    },
    label: "抑制装置·班纳",
    activation: "action",
    sourceZones: ["hand"],
    ruleRefs: ["301.12", "301.15", "301.32", "301.41", "304.2"],
    destinationHint: "cost-target-zone",
    canActivate: (state, actor, source) => hulkOptions(state, actor, source).length > 0,
    targeting: (state, actor, source) => {
      const options = hulkOptions(state, actor, source);
      const choices = [...new Set(options.flatMap(({ cost, zones, targets }) => [cost, ...zones, ...targets]))];
      return { choices, min: options.some(o => !o.targets.length) ? 2 : 3, max: options.some(o => o.targets.length) ? 3 : 2,
        prompt: "裁剪战区浩克，选择落点及可用的同等级敌方角色", choiceKind: "mixed" };
    },
    validateTargets: (state, actor, source, selected) => {
      const valid = hulkOptions(state, actor, source).some(({ cost, zones, targets }) => selected.includes(cost)
        && zones.some(z => selected.includes(z))
        && (targets.length ? selected.length === 3 && targets.some(id => selected.includes(id)) : selected.length === 2));
      return valid ? null : "必须选择【浩克】、裁剪后的空战区及可用的同等级敌方角色";
    },
    buildOperations: (state, actor, source, selected) => {
      const hulk = selected.find(id => battleRoles(state, actor).includes(id))!;
      const enemy = selected.find(id => battleRoles(state, opponentOf(actor)).includes(id));
      const zone = parseZone(selected.find(id => id.startsWith("zone:"))!);
      const level = effectiveValueV2(state, hulk, "level");
      return ifSuccessful({ kind: "BANISH", cardIds: [hulk], sourceCardId: source },
        { kind: "PLACE_FIELD", cardId: source, destination: zone, sourceCardId: source },
        ...(enemy ? [modifier(source, enemy, "power", -level * 1000, "suppression-device")] : []));
    },
  },
];
