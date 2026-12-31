import type { ContinuousGrant } from "../effects/continuousValues";
import { expansionPowerDelta } from "./expansionContinuous";
import { autoLocationV2, battleFieldZonesV2 as fieldZones, zoneCardsV2 } from "../fieldSelectors";
import type { AttackTargetV2, GameStateV2, ModifierStateV2, OfficialKeywordV2 } from "../model";
import { cardControllerV2 } from "../control";
import { isCardEffectSuppressedV2, isCardProtectedFromCharacterEffectV2 } from "../effects/suppression";
import { cardHasEffectIdentityV2 } from "../effects/copying";

export function promoAttackTargetRestrictionV2(
  state: GameStateV2,
  attackerId: string,
  target: AttackTargetV2,
  effectiveLevel: (cardId: string) => number,
): string | null {
  const restricted = (state.attachments[attackerId] ?? []).some((id) => cardHasEffectIdentityV2(state, id, "BP01-098") && !isCardEffectSuppressedV2(state, id)
    && !isCardProtectedFromCharacterEffectV2(state, attackerId, id, effectiveLevel));
  if (restricted && !(target.kind === "character" && effectiveLevel(target.cardId) === 6)) return "受【混沌灵视】限制，该角色只能攻击敌方 Lv6 角色";
  const vanguardOnly = (state.attachments[attackerId] ?? []).some((id) => cardHasEffectIdentityV2(state, id, "SP01-077") && !isCardEffectSuppressedV2(state, id)
    && !isCardProtectedFromCharacterEffectV2(state, attackerId, id, effectiveLevel));
  if (vanguardOnly) {
    const controller = cardControllerV2(state, attackerId);
    if (controller === null) return "无法确认攻击角色的控制者";
    const defender = controller === 0 ? 1 : 0;
    const legal = target.kind === "breach" ? target.zone === "vanguard" : state.players[defender].field.vanguard.includes(target.cardId);
    if (!legal) return "受【多元逆转】限制，该角色只能攻击敌方先锋区或先锋区角色";
  }
  return null;
}

export function promoSummonPaymentForbiddenV2(state: GameStateV2, cardId: string, effectiveLevel: (cardId: string) => number): boolean {
  return effectiveLevel(cardId) <= 3 && (state.attachments[cardId] ?? []).some((id) => cardHasEffectIdentityV2(state, id, "SP01-079")
    && !isCardEffectSuppressedV2(state, id) && !isCardProtectedFromCharacterEffectV2(state, cardId, id, effectiveLevel));
}

function inBattleZone(state: GameStateV2, cardId: string): boolean {
  const card = state.cards[cardId];
  return Boolean(card && state.players.some(p => fieldZones.some(zone => p.field[zone].includes(cardId))));
}

function inBattleAsCard(state: GameStateV2, id: string): boolean {
  const actor = cardControllerV2(state, id);
  const location = actor === null ? null : autoLocationV2(state, actor, id);
  return location !== null && location !== "base";
}

function presentFaceUpIds(state: GameStateV2): string[] {
  return [...new Set(state.players.flatMap((player) => [...player.baseCards, ...fieldZones.flatMap((zone) => player.field[zone]), ...Object.values(state.attachments).flat()]))];
}

function guardianCountBesides(state: GameStateV2, cardId: string): number {
  const card = state.cards[cardId];
  if (!card) return 0;
  return fieldZones
    .flatMap((zone) => state.players[cardControllerV2(state, cardId) ?? card.owner].field[zone])
    .filter((id) => id !== cardId && state.cards[id]?.features.some((feature) => feature.includes("银河护卫队")))
    .length;
}

/** SP01-013：仅削减已经存在的战力减少量，不能把减益反转成增益。 */
export function promoPowerReductionMitigationV2(state: GameStateV2, targetCardId: string, effectiveLevel = (id: string) => state.cards[id]?.level): number {
  const target = state.cards[targetCardId];
  if (!target || !inBattleZone(state, targetCardId)) return 0;
  const controller = cardControllerV2(state, targetCardId) ?? target.owner;
  const sources = zoneCardsV2(state, state.players[controller].field.rear).filter(id =>
    cardHasEffectIdentityV2(state, id, "SP01-013") && !isCardEffectSuppressedV2(state, id)
    && !isCardProtectedFromCharacterEffectV2(state, targetCardId, id, effectiveLevel));
  if (!sources.length) return 0;
  const lv6Count = [
    ...fieldZones.flatMap((zone) => state.players[controller].field[zone]),
    ...state.players[controller].baseCards,
  ].filter((id) => effectiveLevel(id) === 6).length;
  return sources.length * lv6Count * 500;
}

export function promoPowerReductionMultiplierV2(state: GameStateV2, targetCardId: string): number {
  return cardHasEffectIdentityV2(state, targetCardId, "SP01-052") && !isCardEffectSuppressedV2(state, targetCardId) && inBattleAsCard(state, targetCardId) ? 2 : 1;
}

export function promoContinuousReplacementV2(
  state: GameStateV2,
  targetCardId: string,
  type: Exclude<ModifierStateV2["type"], "range">,
  effectiveRange: (cardId: string) => number,
  replace: ContinuousGrant,
  effectiveLevel: (cardId: string) => number,
) {
  const targetOwner = cardControllerV2(state, targetCardId);
  if (type === "level" && targetOwner !== null && cardHasEffectIdentityV2(state, targetCardId, "BP01-110") && !isCardEffectSuppressedV2(state, targetCardId) && zoneCardsV2(state, state.players[targetOwner].baseCards).includes(targetCardId) && fieldZones.flatMap((zone) => state.players[targetOwner].field[zone]).length === 0) replace(targetCardId, "BP01-110", 5);
  if (type === "level" && cardHasEffectIdentityV2(state, targetCardId, "SP01-040") && !isCardEffectSuppressedV2(state, targetCardId) && presentFaceUpIds(state).includes(targetCardId)) {
    replace(targetCardId, "SP01-040", effectiveRange(targetCardId));
  }
  if (type === "level") for (const id of state.attachments[targetCardId] ?? []) {
    if (cardHasEffectIdentityV2(state, id, "BP01-030") && !isCardEffectSuppressedV2(state, id)
      && !isCardProtectedFromCharacterEffectV2(state, targetCardId, id, effectiveLevel)) replace(id, "BP01-030", 6);
  }
}

/** Promo and booster power and level deltas. R sources are tracked by continuousRangeV2. */
export function promoContinuousDeltaV2(
  state: GameStateV2,
  targetCardId: string,
  type: Exclude<ModifierStateV2["type"], "range">,
  keywordCount: (cardId: string) => number = () => 0,
  effectiveLevel: (cardId: string) => number = (cardId) => state.cards[cardId]?.level ?? 0,
  effectiveRange: (cardId: string) => number = (cardId) => state.cards[cardId]?.range ?? 0,
  effectivePower: (cardId: string) => number = (cardId) => state.cards[cardId]?.power ?? 0,
  powerLoss: (amount: number) => number,
  add: ContinuousGrant,
) {
  const target = state.cards[targetCardId];
  if (!target) return;
  if (type === "level" && state.players[target.owner].hand.includes(targetCardId) && cardHasEffectIdentityV2(state, targetCardId, "BP01-046") && !isCardEffectSuppressedV2(state, targetCardId)) {
    add(targetCardId, "BP01-046", -[...state.players[target.owner].baseCards, ...fieldZones.flatMap((zone) => state.players[target.owner].field[zone])]
      .filter((id) => state.cards[id]?.features.some((feature) => feature.includes("复仇者联盟"))).length);
  }
  if (type === "level" && state.players[target.owner].hand.includes(targetCardId) && target.features.some((feature) => feature.includes("神奇四侠"))) {
    for (const source of presentFaceUpIds(state)) {
      if (cardHasEffectIdentityV2(state, source, "BP01-075") && cardControllerV2(state, source) === target.owner
        && !isCardEffectSuppressedV2(state, source)) add(source, "BP01-075", -1);
    }
  }
  if (type === "power" && cardHasEffectIdentityV2(state, targetCardId, "BP02-098")
    && !isCardEffectSuppressedV2(state, targetCardId)
    && state.players.some(p => zoneCardsV2(state, p.field.rear).includes(targetCardId))) {
    add(targetCardId, "BP02-098", -powerLoss(1500));
  }
  const controller = cardControllerV2(state, targetCardId) ?? target.owner;
  const location = autoLocationV2(state, controller, targetCardId);
  if (!location) return;
  const battleCharacter = location !== "base" && state.players[controller].field[location].includes(targetCardId);
  const targetEffectsActive = !isCardEffectSuppressedV2(state, targetCardId);
  // Each instance grants separately, even when several sources share a card number.
  const grants = (id: string, no: string) => cardHasEffectIdentityV2(state, id, no)
    && !isCardEffectSuppressedV2(state, id) && !isCardProtectedFromCharacterEffectV2(state, targetCardId, id, effectiveLevel);
  const battle = (seat: 0 | 1) => fieldZones.flatMap(zone => state.players[seat].field[zone]);
  if (type === "power") {
    if (targetEffectsActive && controller === state.activePlayer && (state.attachments[targetCardId]?.length ?? 0) === 1
      && cardHasEffectIdentityV2(state, targetCardId, "SD05-016") && inBattleZone(state, targetCardId)) add(targetCardId, "SD05-016", 2000);
    if (location !== "base") expansionPowerDelta(state, targetCardId, controller, powerLoss, add, effectiveLevel);
    const targetController = cardControllerV2(state, targetCardId);
    const suppressors = presentFaceUpIds(state).filter((id) => cardHasEffectIdentityV2(state, id, "SP01-032") && !isCardEffectSuppressedV2(state, id) && !isCardProtectedFromCharacterEffectV2(state, targetCardId, id, effectiveLevel) && cardControllerV2(state, id) !== targetController);
    if (suppressors.length > 0) {
      const webAttachments = (state.attachments[targetCardId] ?? []).filter((id) => state.cards[id]?.features.some((feature) => feature.includes("蛛网"))).length;
      for (const id of suppressors) add(id, "SP01-032", -powerLoss(webAttachments * 1000));
    }
  }

  const attached = state.attachments[targetCardId] ?? [];
  if (type === "power") {
    for (const id of attached) {
      for (const no of ["SP01-033", "SP01-036", "BP01-023"]) if (grants(id, no)) add(id, no, 1000);
      if (grants(id, "SP01-053") && target.features.some(feature => feature.includes("人类"))) add(id, "SP01-053", -powerLoss(target.range * 1000));
      if (grants(id, "SP01-024") && target.features.some(feature => feature.includes("机械"))) add(id, "SP01-024", -powerLoss(1000));
    }
  }

  if (targetEffectsActive && cardHasEffectIdentityV2(state, targetCardId, "SP01-047")) {
    const count = (state.attachments[targetCardId] ?? []).length;
    if (type === "power") add(targetCardId, "SP01-047", count * 1000);
  }
  if (targetEffectsActive && cardHasEffectIdentityV2(state, targetCardId, "BP01-004")) {
    const actor = cardControllerV2(state, targetCardId);
    if (actor !== null) {
      const ownRoles = [...state.players[actor].baseCards, ...fieldZones.flatMap((zone) => state.players[actor].field[zone])];
      if (ownRoles.length > 0 && ownRoles.every((id) => state.cards[id]?.attribute === 1)) {
        const enemy = actor === 0 ? 1 : 0;
        const x = fieldZones.flatMap((zone) => state.players[enemy].field[zone]).length;
        if (type === "level") add(targetCardId, "BP01-004", x);
        if (type === "power") add(targetCardId, "BP01-004", x * 1000);
      }
    }
  }
  if (targetEffectsActive && cardHasEffectIdentityV2(state, targetCardId, "BP01-006")) {
    const actor = cardControllerV2(state, targetCardId);
    if (actor !== null && state.players[actor].hand.length % 2 === 0 && type === "power") add(targetCardId, "BP01-006", 5500);
  }
  if (targetEffectsActive && cardHasEffectIdentityV2(state, targetCardId, "BP01-058") && type === "power") {
    const actor = cardControllerV2(state, targetCardId);
    const enemy = actor === 0 ? 1 : 0;
    if (actor !== null && fieldZones.flatMap((zone) => state.players[enemy].field[zone]).reduce((sum, id) => sum + effectiveRange(id), 0) >= 3) add(targetCardId, "BP01-058", 3500);
  }
  if (targetEffectsActive && cardHasEffectIdentityV2(state, targetCardId, "BP01-076") && type === "power") {
    add(targetCardId, "BP01-076", state.players[controller].retreat.filter((id) => state.cards[id]?.name.includes("洛基")).length * 1000);
  }
  if (type === "power") {
    if (attached.length === 1 && cardHasEffectIdentityV2(state, attached[0], "SP01-029") && !isCardEffectSuppressedV2(state, attached[0]) && !isCardProtectedFromCharacterEffectV2(state, targetCardId, attached[0], effectiveLevel) && effectiveLevel(targetCardId) === 4) add(attached[0], "SP01-029", 3000);
  }
  if (location === "base") return;

  if (battleCharacter && type === "power" && state.activePlayer === controller && target.features.some(f => f.includes("蛛网"))) {
    const own = battle(controller);
    if (own.length === battle(controller === 0 ? 1 : 0).length) {
      for (const id of zoneCardsV2(state, own)) if (grants(id, "SP01-033")) add(id, "SP01-033/battle", 1000);
    }
  }

  if (targetEffectsActive && cardHasEffectIdentityV2(state, targetCardId, "PB01-004")) {
    const count = guardianCountBesides(state, targetCardId);
    if (type === "power") add(targetCardId, "PB01-004", count * 1000);
  }
  if (targetEffectsActive && cardHasEffectIdentityV2(state, targetCardId, "PB01-006") && type === "power") {
    add(targetCardId, "PB01-006", -powerLoss(state.players[controller].hand.length * 1000));
  }
  if (targetEffectsActive && cardHasEffectIdentityV2(state, targetCardId, "SP01-005") && type === "power") {
    add(targetCardId, "SP01-005", state.players[controller].retreat.filter((id) => state.cards[id]?.deckKind === "main" && state.cards[id]?.name.includes("装甲")).length * 1000);
  }
  {
    const targetController = cardControllerV2(state, targetCardId);
    const inFlank = targetController !== null && (state.players[targetController].field.flankLeft.includes(targetCardId) || state.players[targetController].field.flankRight.includes(targetCardId));
    if (targetController !== null && inFlank && target.features.some((feature) => feature.includes("机械"))) {
      if (type === "power") for (const id of zoneCardsV2(state, battle(targetController))) if (grants(id, "BP01-031")) add(id, "BP01-031", 1000);
    }
  }
  if (targetEffectsActive && cardHasEffectIdentityV2(state, targetCardId, "BP01-036") && type === "power") {
    const actor = cardControllerV2(state, targetCardId);
    if (actor !== null) add(targetCardId, "BP01-036", fieldZones.flatMap((zone) => state.players[actor].field[zone]).filter((id) => id !== targetCardId && state.cards[id]?.attribute === 2).length * 1000);
  }
  if (targetEffectsActive && cardHasEffectIdentityV2(state, targetCardId, "BP01-056") && type === "power") {
    const actor = cardControllerV2(state, targetCardId);
    const enemy = actor === 0 ? 1 : 0;
    const vanguard = actor === null ? null : state.players[enemy].field.vanguard[0];
    if (vanguard && effectiveRange(vanguard) === 1) add(targetCardId, "BP01-056", 1500);
  }
  if (targetEffectsActive && cardHasEffectIdentityV2(state, targetCardId, "BP01-064") && type === "power" && state.flow.kind.startsWith("BATTLE_")) {
    const actor = cardControllerV2(state, targetCardId);
    if (actor !== null && fieldZones.flatMap((zone) => state.players[actor].field[zone]).some((id) => id !== targetCardId && state.cards[id]?.attribute === 3)) add(targetCardId, "BP01-064", 2500);
  }
  if (targetEffectsActive && cardHasEffectIdentityV2(state, targetCardId, "BP01-071")) {
    if (type === "power" && location === "vanguard") add(targetCardId, "BP01-071", 1000);
  }
  if (targetEffectsActive && cardHasEffectIdentityV2(state, targetCardId, "SP01-073") && type === "power") {
    const enemy = controller === 0 ? 1 : 0;
    if (fieldZones.flatMap((zone) => state.players[enemy].field[zone]).some((id) => state.cards[id]?.features.some((feature) => feature.includes("蛛网")))) add(targetCardId, "SP01-073", -powerLoss(3000));
  }
  const enemy = controller === 0 ? 1 : 0;
  const ownField = state.players[controller].field;
  if (type === "level" && ownField.rear.includes(targetCardId)) {
    for (const id of presentFaceUpIds(state)) {
      if (grants(id, "BP01-115") && cardControllerV2(state, id) === enemy) add(id, "BP01-115", -2);
    }
  }
  if (battleCharacter && type === "power") {
    const enemies = battle(enemy);
    const enemySources = zoneCardsV2(state, enemies);
    if (ownField.vanguard.includes(targetCardId)) {
      if (target.features.some(f => f.includes("人类"))) {
        for (const id of enemySources) if (grants(id, "BP01-082")) add(id, "BP01-082", -powerLoss(500));
        for (const id of presentFaceUpIds(state)) {
          if (grants(id, "BP01-086") && cardControllerV2(state, id) === controller) add(id, "BP01-086", 500);
        }
      }
      const { flankLeft: [left], flankRight: [right] } = state.players[enemy].field;
      if (left && right && state.cards[left].level === state.cards[right].level) {
        for (const id of enemySources) if (grants(id, "BP01-027")) add(id, "BP01-027", -powerLoss(1000));
      }
    }
    const freedom = enemySources.filter(id => grants(id, "BP01-107"));
    if (freedom.length && effectiveLevel(targetCardId) <= 4
      && enemies.some(id => state.cards[id].attribute === 4 && effectivePower(id) >= 4000)) {
      for (const id of freedom) add(id, "BP01-107", -powerLoss(500));
    }
  }
  if (targetEffectsActive && cardHasEffectIdentityV2(state, targetCardId, "SP01-018") && type === "power" && state.flow.kind.startsWith("BATTLE_")) {
    const opponent = controller === 0 ? 1 : 0;
    add(targetCardId, "SP01-018", fieldZones.flatMap((zone) => state.players[opponent].field[zone]).reduce((total, id) => total + keywordCount(id), 0) * 1000);
  }
  if (type === "power") {
    if (targetEffectsActive && cardHasEffectIdentityV2(state, targetCardId, "SP01-027")) {
      add(targetCardId, "SP01-027", state.players[controller].void.filter((id) => state.cards[id]?.name !== target.name && state.cards[id]?.features.some((feature) => feature.includes("蛛网"))).length * 500);
    }
  }
}

export function promoContinuousKeywordsV2(state: GameStateV2, cardId: string, effectiveLevel = (id: string) => state.cards[id]?.level): OfficialKeywordV2[] {
  const card = state.cards[cardId];
  if (!card) return [];
  const gained: OfficialKeywordV2[] = [];
  const ownEffectsActive = !isCardEffectSuppressedV2(state, cardId);
  if (ownEffectsActive && cardHasEffectIdentityV2(state, cardId, "BP02-075")) {
    const controller = cardControllerV2(state, cardId);
    if (controller !== null && autoLocationV2(state, controller, cardId) && state.players[controller].void.length >= 7) gained.push("combo");
  }
  if (ownEffectsActive && cardHasEffectIdentityV2(state, cardId, "PB01-008") && state.players[card.owner].hand.includes(cardId)) {
    const roles = fieldZones.flatMap((zone) => state.players[card.owner].field[zone]);
    if (roles.length > 0 && roles.every((id) => state.cards[id]?.attribute === 2)) gained.push("counter");
  }
  if ((state.attachments[cardId] ?? []).some((id) => cardHasEffectIdentityV2(state, id, "SP01-007") && !isCardEffectSuppressedV2(state, id) && !isCardProtectedFromCharacterEffectV2(state, cardId, id, effectiveLevel))) gained.push("assault");
  if (ownEffectsActive && cardHasEffectIdentityV2(state, cardId, "SP01-051") && inBattleAsCard(state, cardId)) {
    const enemy = cardControllerV2(state, cardId) === 0 ? 1 : 0;
    const enemyFaceUp = [...state.players[enemy].baseCards, ...fieldZones.flatMap((zone) => state.players[enemy].field[zone])];
    if (enemyFaceUp.some((id) => effectiveLevel(id) === 1)) gained.push("combo");
    if (fieldZones.flatMap((zone) => state.players[enemy].field[zone]).some((id) => effectiveLevel(id) === 6)) gained.push("assault");
  }
  if (ownEffectsActive && inBattleZone(state, cardId) && cardHasEffectIdentityV2(state, cardId, "BP01-025")) {
    const actor = cardControllerV2(state, cardId);
    if (actor !== null && fieldZones.flatMap((zone) => state.players[actor].field[zone]).length === 1) gained.push("combo");
  }
  return gained;
}
