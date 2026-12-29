import type { Card } from "../types/card";
import { createRandomState, nextRandom, shuffleDeterministic } from "./random";
import { assertStateInvariantsV2, otherPlayerV2 } from "./invariants";
import { extractPrintedKeywordsV2, printedAbilitiesV2 } from "./effects/keywords";
import { CARD_DATA_VERSION_V2, ENGINE_VERSION_V2, RULESET_VERSION_V2 } from "./version";
import type {
  CardInstanceIdV2,
  CardInstanceV2,
  GameStateV2,
  MulliganDecisionV2,
  PlayerIndex,
  PlayerStateV2,
} from "./model";

export interface CreateGamePlayerInputV2 {
  look?:PlayerStateV2["appearance"] & {art?:Record<number,{id:string;numbers:string[]}>};
  name: string;
  mainDeck: string[];
  rushDeck: string[];
}

export type OpeningOrderV2 = "choice" | "first" | "second" | "random";

export interface CreateGameInputV2 {
  openingOrder?: OpeningOrderV2;
  matchId: string;
  seed: string;
  cardDefinitions: readonly Card[];
  players: [CreateGamePlayerInputV2, CreateGamePlayerInputV2];
  cardDataVersion?: string;
  engineVersion?: string;
}

function validateDeckV2(
  seat: PlayerIndex,
  player: CreateGamePlayerInputV2,
  definitions: Map<string, Card>,
): void {
  if (player.mainDeck.length !== 50) {
    throw new Error(`玩家 ${seat} 主卡组必须正好 50 张`);
  }
  if (player.rushDeck.length !== 9) {
    throw new Error(`玩家 ${seat} 冲击卡组必须正好 9 张`);
  }
  for (const definitionId of player.mainDeck) {
    const card = definitions.get(definitionId);
    if (!card) throw new Error(`玩家 ${seat} 使用了未知卡牌定义：${definitionId}`);
    if (card.card_type !== 1) throw new Error(`玩家 ${seat} 主卡组包含非角色卡：${definitionId}`);
  }
  const exactNameCounts = new Map<string, number>();
  const colors = new Set<number>();
  for (const definitionId of player.mainDeck) {
    const { name, attribute } = definitions.get(definitionId)!;
    colors.add(attribute);
    exactNameCounts.set(name, (exactNameCounts.get(name) ?? 0) + 1);
  }
  const overLimitName = [...exactNameCounts.entries()].find(([, count]) => count > 3)?.[0];
  if (overLimitName) throw new Error(`玩家 ${seat} 名称完全相同的角色卡合计最多投入 3 张：${overLimitName}`);
  if (colors.size > 2) throw new Error(`玩家 ${seat} 主卡组最多包含 2 种属性`);
  for (const definitionId of player.rushDeck) {
    const card = definitions.get(definitionId);
    if (!card) throw new Error(`玩家 ${seat} 使用了未知卡牌定义：${definitionId}`);
    if (card.card_type !== 2) throw new Error(`玩家 ${seat} 冲击卡组包含非冲击卡：${definitionId}`);
  }
}

export function instantiateDeckV2(
  definitionIds: readonly string[],
  owner: PlayerIndex,
  deckKind: "main" | "rush",
  cards: Record<CardInstanceIdV2, CardInstanceV2>,
  definitions: Map<string, Card>,
): CardInstanceIdV2[] {
  return definitionIds.map((definitionId, index) => {
    const instanceId = `p${owner}-${deckKind}-${index.toString().padStart(3, "0")}`;
    const definition = definitions.get(definitionId);
    if (!definition) throw new Error(`卡牌定义不存在：${definitionId}`);
    const power = Number.parseInt(definition.power ?? "0", 10);
    const abilityKinds = definition.abilityKinds ?? (definition.card_type === 2 && definition.effect.trim() === "-" ? "" : undefined);
    cards[instanceId] = {
      instanceId,
      definitionId,
      cardNo: definition.card_no,
      name: definition.name,
      owner,
      deckKind,
      level: definition.cost,
      range: definition.r ?? 1,
      power: Number.isFinite(power) ? power : 0,
      attribute: definition.attribute,
      features: (definition.feature_text ?? definition.feature ?? "").split("/").map((value) => value.trim()).filter(Boolean),
      hasEffectText: (abilityKinds ?? definition.effect).trim().length > 0,
      // Store compact, locale-independent heading codes, not the printed paragraphs.
      effectText: abilityKinds ?? definition.effect,
      printedKeywords: abilityKinds === undefined
        ? extractPrintedKeywordsV2(definition.effect)
        : printedAbilitiesV2(abilityKinds),
    };
    return instanceId;
  });
}

function createPlayerStateV2(
  name: string,
  deck: CardInstanceIdV2[],
  rushDeck: CardInstanceIdV2[],
  deal: boolean,
): PlayerStateV2 {
  return {
    name,
    deck: deal ? deck.slice(6) : deck,
    rushDeck,
    hand: deal ? deck.slice(0, 6) : [],
    baseCards: [],
    baseCovered: [],
    field: { vanguard: [], flankLeft: [], flankRight: [], rear: [] },
    timeline: [],
    retreat: [],
    void: [],
  };
}

export function createMulliganDecisionV2(
  actor: PlayerIndex,
  revision: number,
  choices: readonly CardInstanceIdV2[],
  nextActor: PlayerIndex | null = otherPlayerV2(actor),
): MulliganDecisionV2 {
  return {
    id: `mulligan:${actor}:${revision}`,
    kind: "MULLIGAN",
    actor,
    choices: [...choices],
    min: 0,
    max: 6,
    continuation: {
      kind: "AFTER_MULLIGAN",
      nextActor,
    },
  };
}

export function createGameV2(input: CreateGameInputV2): GameStateV2 {
  return createGameWithRandomSeedV2(input, `${input.matchId}:${input.seed}`);
}

// Practice restarts get a fresh room ID for command isolation, but replay the same shuffle.
export function createSandboxGameV2(input: CreateGameInputV2): GameStateV2 {
  return createGameWithRandomSeedV2(input, `practice-v1:${input.seed}`);
}

function createGameWithRandomSeedV2(input: CreateGameInputV2, randomSeed: string): GameStateV2 {
  const definitions = new Map(input.cardDefinitions.map((card) => [card.id, card]));
  validateDeckV2(0, input.players[0], definitions);
  validateDeckV2(1, input.players[1], definitions);

  const cards: Record<CardInstanceIdV2, CardInstanceV2> = {};
  const main0 = instantiateDeckV2(input.players[0].mainDeck, 0, "main", cards, definitions);
  const rush0 = instantiateDeckV2(input.players[0].rushDeck, 0, "rush", cards, definitions);
  const main1 = instantiateDeckV2(input.players[1].mainDeck, 1, "main", cards, definitions);
  const rush1 = instantiateDeckV2(input.players[1].rushDeck, 1, "rush", cards, definitions);

  let randomState = createRandomState(randomSeed);
  const shuffledMain0 = shuffleDeterministic(main0, randomState);
  randomState = shuffledMain0.state;
  const shuffledRush0 = shuffleDeterministic(rush0, randomState);
  randomState = shuffledRush0.state;
  const shuffledMain1 = shuffleDeterministic(main1, randomState);
  randomState = shuffledMain1.state;
  const shuffledRush1 = shuffleDeterministic(rush1, randomState);
  randomState = shuffledRush1.state;
  const firstRoll = nextRandom(randomState);
  randomState = firstRoll.state;
  const choose = input.openingOrder === "choice";
  const firstPlayer: PlayerIndex = input.openingOrder === "first" ? 0 : input.openingOrder === "second" ? 1
    : firstRoll.value < 0.5 ? 0 : 1;

  const players: [PlayerStateV2, PlayerStateV2] = [
    createPlayerStateV2(input.players[0].name, shuffledMain0.items, shuffledRush0.items, !choose),
    createPlayerStateV2(input.players[1].name, shuffledMain1.items, shuffledRush1.items, !choose),
  ];

  for(const seat of [0,1] as const){
    const look=input.players[seat].look;
    if(!look)continue;
    const {art,...appearance}=look;
    if(Object.keys(appearance).length)players[seat].appearance=appearance;
    if(art)for(const [index,instance] of (seat===0?main0:main1).entries()){
      const card=cards[instance],choice=art[index];
      if(choice?.numbers.includes(card.cardNo))card.artworkId=choice.id;
    }
  }
  const state: GameStateV2 = {
    match: {
      matchId: input.matchId,
      rulesetVersion: RULESET_VERSION_V2,
      cardDataVersion: input.cardDataVersion ?? CARD_DATA_VERSION_V2,
      engineVersion: input.engineVersion ?? ENGINE_VERSION_V2,
    },
    revision: 0,
    status: "setup",
    firstPlayer,
    activePlayer: firstPlayer,
    turnNumber: 1,
    flow: choose ? { kind: "SETUP_ORDER", actor: firstPlayer } : { kind: "SETUP_MULLIGAN", actor: firstPlayer, completed: [false, false] },
    decision: choose ? null : createMulliganDecisionV2(firstPlayer, 0, players[firstPlayer].hand),
    battle: null,
    turnResponse: null,
    effects: { queue: [], resolving: false, resolvedEffectIds: [] },
    modifiers: [],
    keywordGrants: [],
    effectCopies: [],
    attachments: {},
    players,
    cards,
    randomState,
    usage: {
      summonsThisTurn: [0, 0],
      baseDeployedThisTurn: false,
      movedCardIds: [],
      movementBlockedCardIds: [],
      enteredThisTurn: [],
      interceptUsedCardIds: [],
      attackedCardIdsByPlayer: [[], []],
      attackedTargetCardIdsThisTurn: [],
      characterOnlyAdditionalAttackCardIds: [],
      summonPaymentBlockedCardIds: [],
      minimumSummonPaymentLevelBlockedThisTurn: [null, null],
      effectUseKeysThisTurn: [],
      battlePhaseSkippedThisTurn: false,
      attackBlockedCardIds: [],
    },
    winner: null,
  };
  assertStateInvariantsV2(state);
  return state;
}
