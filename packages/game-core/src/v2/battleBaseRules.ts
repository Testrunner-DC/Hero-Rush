import { battleFieldZonesV2, locateBattleFieldCardV2 } from "./battleTargetRules";
import type { BattleBaseLocationV2, CommandErrorCodeV2, GameStateV2, PlayerIndex, PlayerStateV2 } from "./model";

type Movement = { cardId: string; from: BattleBaseLocationV2; destination: BattleBaseLocationV2 };
type MoveIssue = { code: CommandErrorCodeV2; message: string };

// 303.2.a.3.1.3 limits the action. An explicit card effect supplies its own
// move (301.1.a), but never overrides an effect forbidding movement.
type MoveOrigin = "action" | "effect";

export function battleBaseMoveIssue(
  state: GameStateV2, actor: PlayerIndex, { cardId, from, destination }: Movement, origin: MoveOrigin,
): MoveIssue | null {
  const player = state.players[actor];
  const fromBase = from === "base";
  if (fromBase === (destination === "base")) return { code: "INVALID_TARGET", message: "战基移动必须发生在战区与基地之间" };
  if (state.usage.movementBlockedCardIds.includes(cardId)) return { code: "CARD_MOVE_FORBIDDEN", message: "该角色本回合不能战基移动" };
  if (origin === "action" && state.usage.movedCardIds.includes(cardId)) return { code: "CARD_ALREADY_MOVED", message: "该角色本回合已经战基移动" };
  const covered = origin === "action" && fromBase && player.baseCovered.includes(cardId);
  const present = from === "base" ? player.baseCards.includes(cardId) || covered : player.field[from].includes(cardId);
  if (!present) return { code: "INVALID_SOURCE", message: "角色不在声明的来源区域" };
  if (origin === "action" && !covered && state.usage.enteredThisTurn.includes(cardId)) return { code: "CARD_ENTERED_THIS_TURN", message: "本回合放置进场的角色不能战基移动" };
  if (destination === "base") {
    if (player.baseCards.length + player.baseCovered.length >= 6) return { code: "INVALID_TARGET", message: "基地区已满" };
  } else if (player.field[destination].length) return { code: "INVALID_TARGET", message: "目标战区已有角色" };
  return null;
}

function moveOptions(state: GameStateV2, actor: PlayerIndex, cardId: string) {
  const from = locateBattleFieldCardV2(state.players[actor], cardId) ?? "base";
  const destinations: readonly BattleBaseLocationV2[] = from === "base" ? battleFieldZonesV2 : ["base"];
  return { from, destinations } as const;
}

export function battleBaseDestinations(
  state: GameStateV2, actor: PlayerIndex, cardId: string, origin: MoveOrigin,
): BattleBaseLocationV2[] {
  const { from, destinations } = moveOptions(state, actor, cardId);
  return destinations.filter(destination => !battleBaseMoveIssue(state, actor, { cardId, from, destination }, origin));
}

export type BattleBaseRestriction = "CARD_MOVE_FORBIDDEN" | "BASE_FULL" | "BATTLE_FULL";

// Only called for a visible, face-up role during a movement decision. A single
// occupied battle zone is not a blocker if another one is open.
export function battleBaseRestriction(state: GameStateV2, actor: PlayerIndex, cardId: string): BattleBaseRestriction | undefined {
  const { from, destinations } = moveOptions(state, actor, cardId);
  for (const destination of destinations) {
    const issue = battleBaseMoveIssue(state, actor, { cardId, from, destination }, "effect");
    if (!issue) return;
    switch (issue.code) {
      case "CARD_MOVE_FORBIDDEN": return issue.code;
      case "INVALID_TARGET": break;
      default: return;
    }
  }
  return from === "base" ? "BATTLE_FULL" : "BASE_FULL";
}

/** Apply a previously validated move without touching ownership or other zones. */
export function movedBattleBasePlayer(player: PlayerStateV2, { from, destination, cardId }: Movement): PlayerStateV2 {
  const except = (id: string) => id !== cardId;
  if (from === "base") {
    return {
      ...player, baseCovered: player.baseCovered.filter(except), baseCards: player.baseCards.filter(except),
      field: { ...player.field, [destination]: [cardId] },
    };
  }
  return {
    ...player, baseCards: [...player.baseCards, cardId],
    field: { ...player.field, [from]: player.field[from].filter(except) },
  };
}
