// Compact display-only fields shared by live spectators and verified replays.
// Only printed IDs in face-up zones are allowed. Never include instance IDs,
// commands, decisions, hand or covered-card contents.
type Face = { definitionId: string; effectivePower: number };
type Field = "vanguard" | "flankLeft" | "flankRight" | "rear";
interface BoardSource {
  flow?: {kind:string};
  firstPlayer?: 0 | 1;
  turnNumber: number;
  activePlayer: 0 | 1;
  players: readonly {
    appearance?:{avatar?:string;main?:string;rush?:string};
    deckCount: number;
    handCount: number;
    baseCoveredCount: number;
    timeline: readonly unknown[];
    retreat: readonly unknown[];
    baseCards: readonly Face[];
    field: Record<Field, readonly Face[]>;
  }[];
}

export function publicBoardV2(source: BoardSource) {
  const cards = (items: readonly Face[]) => items.map(card => [card.definitionId, card.effectivePower] as const);
  return {
    ...(source.flow?.kind === "SETUP_ORDER" && { chooser: source.activePlayer }),
    ...(source.flow?.kind === "SETUP_MULLIGAN" && { first: source.firstPlayer }),
    turn: source.turnNumber, active: source.activePlayer,
    sides: source.players.map(p => ({
      ...(p.appearance&&{appearance:p.appearance}),
      deck: p.deckCount, hand: p.handCount, covered: p.baseCoveredCount,
      rush: p.timeline.length, retreat: p.retreat.length,
      base: cards(p.baseCards), vanguard: cards(p.field.vanguard), rear: cards(p.field.rear),
      flankLeft: cards(p.field.flankLeft), flankRight: cards(p.field.flankRight),
    })),
  };
}

export type PublicBoardV2 = ReturnType<typeof publicBoardV2>;
export type ReplayBoardFrameV2 = PublicBoardV2 & { step: number };
