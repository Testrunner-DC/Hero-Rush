import { z } from "zod";
import { GmEditSchema, sandboxCaseLimit } from "./sandboxGm";

export const PROTOCOL_VERSION_V2 = 2 as const;
export const STATE_SCHEMA_VERSION_V2 = 1 as const;
export const EVENT_SCHEMA_VERSION_V2 = 1 as const;

const IdSchemaV2 = z.string().min(1).max(160);
export const DeckSelectionSchema = z.object({
  deckId: z.string().uuid().optional(),
  wardrobeKey:z.string().min(1).max(120).optional(),
  deckArt:z.array(IdSchemaV2).max(50).optional(),
  deck: z.array(IdSchemaV2).length(50).optional(),
  rushDeck: z.array(IdSchemaV2).length(9).optional(),
}).refine(
  (value) => Boolean(value.deckId || (value.deck && value.rushDeck)),
  "必须提供 deckId，或提交完整的 50+9 卡组快照",
);
export type DeckSelection = z.infer<typeof DeckSelectionSchema>;
const PlayerIndexSchemaV2 = z.union([z.literal(0), z.literal(1)]);
const FieldZoneSchemaV2 = z.enum(["vanguard", "flankLeft", "flankRight", "rear"]);
const OfficialKeywordSchemaV2 = z.enum(["counter", "intercept", "combo", "assault", "airRaid", "unique", "quickAttack", "onslaught"]);
const AttackTargetSchemaV2 = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("character"), cardId: IdSchemaV2 }),
  z.object({ kind: z.literal("breach"), zone: FieldZoneSchemaV2 }),
]);

export const ProjectedStateV2Schema: z.ZodType<unknown> = z.object({
  matchId: IdSchemaV2,
  rulesetVersion: z.string().min(1).max(40),
  engineVersion: z.string().min(1).max(120),
  revision: z.number().int().nonnegative(),
  stateHash: z.string().length(16),
  status: z.enum(["setup", "playing", "finished"]),
  viewer: PlayerIndexSchemaV2,
  flow: z.object({ kind: z.string().min(1).max(80) }).passthrough(),
  players: z.array(z.unknown()).length(2),
}).passthrough();

export const ObserverProjectedStateV2Schema: z.ZodType<unknown> = z.object({
  matchId: IdSchemaV2,
  rulesetVersion: z.string().min(1).max(40),
  engineVersion: z.string().min(1).max(120),
  revision: z.number().int().nonnegative(),
  stateHash: z.string().length(16),
  status: z.enum(["setup", "playing", "finished"]),
  viewer: z.enum(["public", "referee", "admin"]),
  flow: z.object({ kind: z.string().min(1).max(80) }).passthrough(),
  players: z.array(z.unknown()).length(2),
  availableActions: z.array(z.unknown()).length(0),
  legalActions: z.array(z.unknown()).length(0),
}).passthrough();

export const GameEventEnvelopeV2Schema: z.ZodType<unknown> = z.object({
  type: z.string().min(1).max(120),
}).passthrough();

const ModifierSchemaV2 = z.object({
  id: IdSchemaV2,
  sourceCardId: IdSchemaV2,
  targetCardId: IdSchemaV2,
  type: z.enum(["power", "range", "level"]),
  value: z.number().finite(),
  mode: z.enum(["delta", "replace"]).optional(),
  duration: z.enum(["turn", "permanent", "while_source_present"]),
});

const KeywordGrantSchemaV2 = z.object({
  id: IdSchemaV2,
  sourceCardId: IdSchemaV2,
  targetCardId: IdSchemaV2,
  keyword: OfficialKeywordSchemaV2,
  duration: z.enum(["turn", "permanent", "while_source_present"]),
});

const EffectCopyGrantSchemaV2 = z.object({
  id: IdSchemaV2,
  sourceCardId: IdSchemaV2,
  targetCardId: IdSchemaV2,
  copiedFromCardId: IdSchemaV2,
  copiedCardNo: IdSchemaV2,
  duration: z.enum(["turn", "permanent"]),
});

export const AtomicOperationV2Schema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("DRAW"), actor: PlayerIndexSchemaV2, count: z.number().int().min(1).max(20), sourceCardId: IdSchemaV2.optional(), contextValue: z.number().finite().optional() }),
  z.object({ kind: z.literal("DISCARD"), sourceCardId: IdSchemaV2.optional(), contextValue: z.number().finite().optional(), cardIds: z.array(IdSchemaV2).min(1).max(40) }),
  z.object({ kind: z.literal("DISCARD_DECK_TOP"), sourceCardId: IdSchemaV2.optional(), contextValue: z.number().finite().optional(), actor: PlayerIndexSchemaV2, count: z.number().int().min(1).max(40) }),
  z.object({ kind: z.literal("BANISH_DECK_TOP"), actor: PlayerIndexSchemaV2, count: z.number().int().min(1).max(40), sourceCardId: IdSchemaV2.optional() }),
  z.object({ kind: z.literal("REVEAL_RANDOM_HAND"), actor: PlayerIndexSchemaV2, count: z.number().int().min(1).max(40), sourceCardId: IdSchemaV2.optional() }),
  z.object({ kind: z.literal("RETREAT_RANDOM_BASE_COVERED"), count: z.number().int().min(1).max(6).optional(), actor: PlayerIndexSchemaV2, sourceCardId: IdSchemaV2.optional() }),
  z.object({ kind: z.literal("COVER_RANDOM_HAND"), actor: PlayerIndexSchemaV2, sourceCardId: IdSchemaV2.optional() }),
  z.object({ kind: z.literal("RETREAT"), cardIds: z.array(IdSchemaV2).min(1).max(40), sourceCardId: IdSchemaV2.optional(), fromZone: z.literal("void").optional() }),
  z.object({ kind: z.literal("BANISH"), cardIds: z.array(IdSchemaV2).min(1).max(40), sourceCardId: IdSchemaV2.optional() }),
  z.object({ kind: z.literal("MOVE_TO_BASE"), cardId: IdSchemaV2, face: z.enum(["up", "down"]), controller: PlayerIndexSchemaV2.optional(), sourceCardId: IdSchemaV2.optional() }),
  z.object({ kind: z.literal("PLACE_FIELD"), contextValue: z.number().finite().optional(), cardId: IdSchemaV2, destination: FieldZoneSchemaV2, controller: PlayerIndexSchemaV2.optional(), sourceCardId: IdSchemaV2.optional() }),
  z.object({ kind: z.literal("COVER"), cardId: IdSchemaV2 }),
  z.object({ kind: z.literal("REVEAL"), cardIds: z.array(IdSchemaV2).min(1).max(40), sourceCardId: IdSchemaV2.optional() }),
  z.object({ kind: z.literal("FLIP_BASE_FACE_UP"), cardId: IdSchemaV2 }),
  z.object({ kind: z.literal("MOVE_TO_DECK_BOTTOM"), sourceCardId: IdSchemaV2.optional(), cardId: IdSchemaV2 }),
  z.object({ kind: z.literal("MOVE_TO_DECK_TOP"), cardId: IdSchemaV2, sourceCardId: IdSchemaV2.optional() }),
  z.object({ kind: z.literal("MOVE_FIELD"), cardId: IdSchemaV2, destination: FieldZoneSchemaV2, sourceCardId: IdSchemaV2.optional() }),
  z.object({ kind: z.literal("MOVE_BATTLE_BASE"), sourceCardId: IdSchemaV2.optional(), cardId: IdSchemaV2, destination: z.union([FieldZoneSchemaV2, z.literal("base")]) }),
  z.object({ kind: z.literal("RETURN_TO_HAND"), cardIds: z.array(IdSchemaV2).min(1).max(40) }),
  z.object({ kind: z.literal("MOVE_TO_HAND"), cardIds: z.array(IdSchemaV2).min(1).max(40), sourceCardId: IdSchemaV2.optional() }),
  z.object({ kind: z.literal("SWAP_POSITIONS"), requireAttachment: z.boolean().optional(), cardIds: z.tuple([IdSchemaV2, IdSchemaV2]), sourceCardId: IdSchemaV2.optional() }),
  z.object({ kind: z.literal("ADD_MODIFIER"), modifier: ModifierSchemaV2 }),
  z.object({ kind: z.literal("REMOVE_MODIFIER"), modifierId: IdSchemaV2 }),
  z.object({ kind: z.literal("GRANT_KEYWORD"), grant: KeywordGrantSchemaV2 }),
  z.object({ kind: z.literal("REMOVE_KEYWORD"), grantId: IdSchemaV2 }),
  z.object({ kind: z.literal("ATTACH"), cardId: IdSchemaV2, hostCardId: IdSchemaV2, sourceCardId: IdSchemaV2.optional() }),
  z.object({ kind: z.literal("DETACH"), cardId: IdSchemaV2, destination: z.union([z.enum(["hand", "retreat", "base"]), FieldZoneSchemaV2]) }),
  z.object({ kind: z.literal("MARK_EFFECT_USED"), key: IdSchemaV2 }),
  z.object({ kind: z.literal("FORBID_SUMMON_PAYMENT"), cardId: IdSchemaV2 }),
  z.object({ kind: z.literal("FORBID_HIGH_LEVEL_SUMMON_PAYMENT"), actor: PlayerIndexSchemaV2, minimumLevel: z.number().int().min(1).max(99) }),
  z.object({ kind: z.literal("FORBID_MOVE"), cardId: IdSchemaV2, sourceCardId: IdSchemaV2.optional() }),
  z.object({ kind: z.literal("REORDER_DECK_CARDS"), actor: PlayerIndexSchemaV2, inspectedCardIds: z.array(IdSchemaV2).max(50), topCardIds: z.array(IdSchemaV2).max(50), bottomCardIds: z.array(IdSchemaV2).max(50), sourceCardId: IdSchemaV2.optional() }),
  z.object({ kind: z.literal("GRANT_COPIED_EFFECTS"), grant: EffectCopyGrantSchemaV2 }),
  z.object({ kind: z.literal("GRANT_ADDITIONAL_CHARACTER_ATTACK"), cardId: IdSchemaV2 }),
  z.object({ kind: z.literal("REDIRECT_ATTACK_TARGET"), target: AttackTargetSchemaV2, sourceCardId: IdSchemaV2 }),
  z.object({ kind: z.literal("SKIP_BATTLE_PHASE"), actor: PlayerIndexSchemaV2, sourceCardId: IdSchemaV2 }),
  z.object({ kind: z.literal("BANISH_RANDOM_COVERED"), actor: PlayerIndexSchemaV2, sourceCardId: IdSchemaV2,
    bonusIfLevel: z.object({ level: z.number().int().nonnegative(), effectId: IdSchemaV2 }).optional() }),
  z.object({ kind: z.literal("GRANT_EXTRA_ATTACK"), cardId: IdSchemaV2 }),
  z.object({ kind: z.literal("GRANT_ACTIVATION"), cardId: IdSchemaV2, effectId: IdSchemaV2.optional() }),
  z.object({ kind: z.literal("LOSE_KEYWORD"), cardId: IdSchemaV2, keyword: z.literal("intercept") }),
  z.object({ kind: z.literal("AMPLIFY_POWER_LOSS"), cardId: IdSchemaV2, amount: z.number().int().positive() }),
  z.object({ kind: z.literal("FORBID_ATTACK"), cardId: IdSchemaV2, sourceCardId: IdSchemaV2.optional() }),
]).and(z.object({ requiresPreviousSuccess: z.boolean().optional() }));

export const GameCommandV2Schema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("CHOOSE_ORDER"), order: z.enum(["first", "second"]) }),
  z.object({
    type: z.literal("SUBMIT_MULLIGAN"),
    cardIds: z.array(IdSchemaV2).max(6),
  }),
  z.object({ type: z.literal("DEPLOY_BASE"), cardId: IdSchemaV2 }),
  z.object({
    type: z.literal("SUMMON_CHARACTER"),
    cardId: IdSchemaV2,
    destination: z.enum(["vanguard", "flankLeft", "flankRight", "rear", "base"]).optional(),
  }),
  z.object({
    type: z.literal("MOVE_BATTLE_BASE"),
    cardId: IdSchemaV2,
    from: z.enum(["vanguard", "flankLeft", "flankRight", "rear", "base"]),
    destination: z.enum(["vanguard", "flankLeft", "flankRight", "rear", "base"]),
  }),
  z.object({
    type: z.literal("ANSWER_DECISION"),
    decisionId: IdSchemaV2,
    cardIds: z.array(IdSchemaV2).max(100),
    skippedTriggerIds: z.array(IdSchemaV2).min(1).max(100).optional(),
  }),
  z.object({ type: z.literal("CANCEL_SUMMON_PAYMENT"), decisionId: IdSchemaV2 }),
  z.object({ type: z.literal("CANCEL_EFFECT_TARGETS"), decisionId: IdSchemaV2 }),
  z.object({ type: z.literal("END_ACTION_PHASE") }),
  z.object({
    type: z.literal("SUBMIT_BATTLE_LAYOUT"),
    layout: z.object({
      vanguard: IdSchemaV2.nullable(),
      flankLeft: IdSchemaV2.nullable(),
      flankRight: IdSchemaV2.nullable(),
      rear: IdSchemaV2.nullable(),
    }),
    flankOrder: z.union([
      z.tuple([z.literal("flankLeft"), z.literal("flankRight")]),
      z.tuple([z.literal("flankRight"), z.literal("flankLeft")]),
    ]).optional(),
  }),
  z.object({ type: z.literal("CHOOSE_FLANK_ATTACKER"), zone: z.enum(["flankLeft", "flankRight"]) }),
  z.object({ type: z.literal("DECLARE_ATTACK"), attackerId: IdSchemaV2, target: AttackTargetSchemaV2 }),
  z.object({ type: z.literal("PASS_ATTACK_OPPORTUNITY"), attackerId: IdSchemaV2 }),
  z.object({ type: z.literal("PASS_PRIORITY") }),
  z.object({ type: z.literal("ACTIVATE_KEYWORD"), sourceCardId: IdSchemaV2, keyword: z.literal("intercept") }),
  z.object({ type: z.literal("ACTIVATE_EFFECT"), sourceCardId: IdSchemaV2, effectId: IdSchemaV2 }),
]);

export const GameCommandEnvelopeV2Schema = z.object({
  protocolVersion: z.literal(PROTOCOL_VERSION_V2),
  requestId: IdSchemaV2,
  matchId: IdSchemaV2,
  commandId: IdSchemaV2,
  expectedRevision: z.number().int().nonnegative(),
  command: GameCommandV2Schema,
});

export const PRACTICE_LEVELS_V2 = ["easy", "standard", "advanced"] as const;
export type PracticeLevelV2 = typeof PRACTICE_LEVELS_V2[number];
const PracticeLevelSchema = z.enum(PRACTICE_LEVELS_V2);
const practicePlayer = z.object({ name: z.string().min(1).max(24), deck: z.array(IdSchemaV2).length(50), rushDeck: z.array(IdSchemaV2).length(9) });
const SandboxHistorySchema = z.object({
  opening: z.object({ players: z.tuple([practicePlayer, practicePlayer]), openingOrder: z.enum(["choice","first","second","random"]).optional() }).optional(),
  decks: z.array(z.array(z.object({ instanceId: IdSchemaV2, definitionId: IdSchemaV2 })).max(100)).length(2).optional(),
  caseFile: z.string().max(sandboxCaseLimit).optional(),
  opponent: z.object({ level: PracticeLevelSchema, acting: z.boolean() }).optional(),
  undo: z.number().int().nonnegative(),
  redo: z.number().int().nonnegative(),
  checkpointTurn: z.number().int().nonnegative().optional(),
  checkpointTurns: z.array(z.number().int().nonnegative().nullable()).length(3).optional(),
});

export const ORDER_FLIP_MS = 1800;
export const ORDER_CHOICE_MS = 10000;
const ThinkingClockSchema = z.object({
  elapsedMs: z.tuple([z.number().int().nonnegative(), z.number().int().nonnegative()]),
  running: PlayerIndexSchemaV2.nullable(),
  actionRemainingMs: z.number().int().nonnegative().optional(),
  sinceRecovery: z.boolean().optional(),
});
export type ThinkingClockV2 = z.infer<typeof ThinkingClockSchema>;

export const CommandAcceptedV2Schema = z.object({
  type: z.literal("COMMAND_ACCEPTED_V2"),
  clock: ThinkingClockSchema.optional(),
  protocolVersion: z.literal(PROTOCOL_VERSION_V2),
  requestId: IdSchemaV2,
  matchId: IdSchemaV2,
  commandId: IdSchemaV2,
  revision: z.number().int().nonnegative(),
  stateHash: z.string().length(16),
  stateSchemaVersion: z.literal(STATE_SCHEMA_VERSION_V2),
  eventSchemaVersion: z.literal(EVENT_SCHEMA_VERSION_V2),
  events: z.array(GameEventEnvelopeV2Schema),
  state: ProjectedStateV2Schema,
  trace: z.array(z.unknown()).optional(),
  invariantIssues: z.array(z.string()).optional(),
  sandboxHistory: SandboxHistorySchema.optional(),
});

export const CommandRejectedV2Schema = z.object({
  type: z.literal("COMMAND_REJECTED_V2"),
  clock: ThinkingClockSchema.optional(),
  protocolVersion: z.literal(PROTOCOL_VERSION_V2),
  requestId: IdSchemaV2,
  matchId: IdSchemaV2,
  commandId: IdSchemaV2,
  currentRevision: z.number().int().nonnegative(),
  stateHash: z.string().length(16),
  code: z.string().min(1).max(80),
  message: z.string().max(500),
});

export const MatchFoundV2Schema = z.object({
  previousMatchId: IdSchemaV2.optional(),
  type: z.literal("MATCH_FOUND_V2"),
  eventId: z.string().uuid().optional(),
  clock: ThinkingClockSchema.optional(),
  protocolVersion: z.literal(PROTOCOL_VERSION_V2),
  matchId: IdSchemaV2,
  seat: PlayerIndexSchemaV2,
  opponentName: z.string().max(80),
  revision: z.number().int().nonnegative(),
  stateHash: z.string().length(16),
  stateSchemaVersion: z.literal(STATE_SCHEMA_VERSION_V2),
  state: ProjectedStateV2Schema,
});

export const StateUpdatedV2Schema = z.object({
  type: z.literal("STATE_UPDATED_V2"),
  clock: ThinkingClockSchema.optional(),
  protocolVersion: z.literal(PROTOCOL_VERSION_V2),
  matchId: IdSchemaV2,
  revision: z.number().int().nonnegative(),
  stateHash: z.string().length(16),
  stateSchemaVersion: z.literal(STATE_SCHEMA_VERSION_V2),
  eventSchemaVersion: z.literal(EVENT_SCHEMA_VERSION_V2),
  events: z.array(GameEventEnvelopeV2Schema),
  state: ProjectedStateV2Schema,
  acceptedCommandId: IdSchemaV2.optional(),
});

export const ResumeOkV2Schema = z.object({
  type: z.literal("RESUME_OK_V2"),
  eventId: z.string().uuid().optional(),
  clock: ThinkingClockSchema.optional(),
  protocolVersion: z.literal(PROTOCOL_VERSION_V2),
  requestId: IdSchemaV2,
  matchId: IdSchemaV2,
  seat: PlayerIndexSchemaV2,
  opponentName: z.string().max(80),
  revision: z.number().int().nonnegative(),
  stateHash: z.string().length(16),
  stateSchemaVersion: z.literal(STATE_SCHEMA_VERSION_V2),
  state: ProjectedStateV2Schema,
});

export const ReadyV2Schema = z.object({
  type: z.literal("READY_V2"),
  protocolVersion: z.literal(PROTOCOL_VERSION_V2),
  connectionId: IdSchemaV2,
  userId: IdSchemaV2,
  authenticated: z.boolean(),
  resumeToken: z.string().min(16).max(256),
});

export const QueueStatusV2Schema = z.object({
  type: z.literal("QUEUE_STATUS_V2"),
  protocolVersion: z.literal(PROTOCOL_VERSION_V2),
  requestId: IdSchemaV2.optional(),
  position: z.number().int().positive(),
  mode: z.enum(["casual", "ranked"]),
});

const RoomCode = z.string().regex(/^[A-F0-9]{6}$/);
const RoomSettings = z.object({
  opening: z.enum(["choice","random"]),
  spectators: z.boolean(),
}).strict();
const AvatarId=z.string().max(64).regex(/^[a-zA-Z0-9-]+$/);
const Member = z.object({ name:z.string(), avatar:AvatarId.optional(), ready:z.boolean(), connected:z.boolean() }).strict();
const RoomState = z.object({
  roomCode: RoomCode, seat: PlayerIndexSchemaV2, epoch: z.number().int().nonnegative(),
  ownDeck:DeckSelectionSchema,
  members: z.tuple([Member, Member.nullable()]), settings: RoomSettings, watchingEnabled: z.boolean(),
}).strict();
export type RoomStateV2 = z.infer<typeof RoomState>;
export type RoomSettingsV2 = z.infer<typeof RoomSettings>;
const RoomAction = z.discriminatedUnion("kind", [
  z.object({ kind:z.literal("ready"), ready:z.boolean() }).strict(),
  z.object({ kind:z.literal("deck"), deckSelection:DeckSelectionSchema }).strict(),
  z.object({ kind:z.literal("settings"), settings:RoomSettings }).strict(),
  z.object({ kind:z.literal("kick") }).strict(),
  z.object({ kind:z.literal("resume") }).strict(),
]);
export type RoomActionV2 = z.infer<typeof RoomAction>;
const PrivateRoomStateV2Schema = z.object({
  type: z.literal("PRIVATE_ROOM_STATE_V2"), protocolVersion: z.literal(PROTOCOL_VERSION_V2),
  requestId: IdSchemaV2.optional(), room: RoomState.nullable(),
  reason:z.enum(["removed","closed","left"]).optional(),
}).strict();

const LiveTable = z.object({
  matchId: IdSchemaV2, names:z.tuple([z.string(),z.string()]), avatars:z.tuple([AvatarId.nullable(),AvatarId.nullable()]).optional(), mode:z.enum(["casual","ranked"]),
  viewers:z.number().int().nonnegative(),
}).strict();
export type LiveTableV2 = z.infer<typeof LiveTable>;
const TablesV2Schema = z.object({
  type:z.literal("LIVE_TABLES_V2"), protocolVersion:z.literal(PROTOCOL_VERSION_V2), requestId:IdSchemaV2,
  tables:z.array(LiveTable).max(32), more:z.boolean(), enabled:z.boolean(),
}).strict();
const SpectatorsV2Schema = z.object({
  type:z.literal("SPECTATORS_V2"), protocolVersion:z.literal(PROTOCOL_VERSION_V2),
  matchId:IdSchemaV2, names:z.array(z.string()), avatars:z.array(AvatarId.nullable()).optional(),
}).strict();

export const OpponentConnectionV2Schema = z.object({
  type: z.literal("OPPONENT_CONNECTION_V2"),
  clock: ThinkingClockSchema.optional(),
  protocolVersion: z.literal(PROTOCOL_VERSION_V2),
  matchId: IdSchemaV2,
  connected: z.boolean(),
  graceDeadline: z.number().int().positive().optional(),
  graceRemainingMs: z.number().int().nonnegative().optional(),
});

export const MatchEndedV2Schema = z.object({
  type: z.literal("MATCH_ENDED_V2"),
  clock: ThinkingClockSchema.optional(),
  protocolVersion: z.literal(PROTOCOL_VERSION_V2),
  matchId: IdSchemaV2,
  winner: PlayerIndexSchemaV2.nullable(),
  reason: z.enum(["game_rule", "surrender", "disconnect_timeout", "recovery_timeout", "action_timeout"]),
});

export const ObserveOkV2Schema = z.object({
  type: z.literal("OBSERVE_OK_V2"),
  protocolVersion: z.literal(PROTOCOL_VERSION_V2),
  requestId: IdSchemaV2,
  matchId: IdSchemaV2,
  viewpoint: z.enum(["public", "referee"]),
  revision: z.number().int().nonnegative(),
  stateHash: z.string().length(16),
  stateSchemaVersion: z.literal(STATE_SCHEMA_VERSION_V2),
  state: ObserverProjectedStateV2Schema,
});

export const ObservedStateUpdatedV2Schema = z.object({
  type: z.literal("OBSERVED_STATE_UPDATED_V2"),
  protocolVersion: z.literal(PROTOCOL_VERSION_V2),
  matchId: IdSchemaV2,
  viewpoint: z.enum(["public", "referee"]),
  revision: z.number().int().nonnegative(),
  stateHash: z.string().length(16),
  stateSchemaVersion: z.literal(STATE_SCHEMA_VERSION_V2),
  eventSchemaVersion: z.literal(EVENT_SCHEMA_VERSION_V2),
  events: z.array(GameEventEnvelopeV2Schema),
  state: ObserverProjectedStateV2Schema,
});

export const ErrorV2Schema = z.object({
  clock: ThinkingClockSchema.optional(),
  matchId: IdSchemaV2.optional(),
  type: z.literal("ERROR_V2"),
  protocolVersion: z.literal(PROTOCOL_VERSION_V2),
  code: z.string().min(1).max(80),
  message: z.string().max(500),
  requestId: IdSchemaV2.optional(),
});

export const PongV2Schema = z.object({
  type: z.literal("PONG_V2"),
  protocolVersion: z.literal(PROTOCOL_VERSION_V2),
  timestamp: z.number().optional(),
});

const QueuePayloadV2Schema = z.object({
  requestId: IdSchemaV2,
  deckSelection: DeckSelectionSchema,
}).strict();

const SandboxPlayerV2Schema = z.object({
  name: z.string().trim().min(1).max(24),
  deckSelection: DeckSelectionSchema,
});

export const SandboxCommandPayloadV2Schema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("GM"), edit: GmEditSchema }).strict(),
  z.object({ kind: z.literal("EXPORT_CASE") }).strict(),
  z.object({ kind: z.literal("RETRY_REVIEW") }).strict(),
  z.object({ kind: z.literal("IMPORT_CASE"), file: z.string().min(1).max(sandboxCaseLimit) }).strict(),
  z.object({ kind: z.literal("OPPONENT_STEP") }).strict(),
  z.object({ kind: z.literal("TAKE_OVER") }).strict(),
  z.object({ kind: z.literal("GAME"), actor: PlayerIndexSchemaV2, command: GameCommandV2Schema }),
  z.object({ kind: z.literal("ATOMIC"), operations: z.array(AtomicOperationV2Schema).min(1).max(20) }),
  z.object({ kind: z.literal("FINISH_MULLIGAN") }),
  z.object({
    kind: z.literal("HISTORY"), direction: z.enum(["undo", "redo", "save", "restore"]),
    slot: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional(),
  }),
]);

export const SandboxCreatedV2Schema = z.object({
  type: z.literal("SANDBOX_CREATED_V2"),
  practiceSeed: z.string().min(1).max(160).optional(),
  protocolVersion: z.literal(PROTOCOL_VERSION_V2),
  requestId: IdSchemaV2,
  matchId: IdSchemaV2,
  revision: z.number().int().nonnegative(),
  stateHash: z.string().length(16),
  stateSchemaVersion: z.literal(STATE_SCHEMA_VERSION_V2),
  eventSchemaVersion: z.literal(EVENT_SCHEMA_VERSION_V2),
  state: ProjectedStateV2Schema,
  invariantIssues: z.array(z.string()),
  recovered: z.boolean().optional(),
  sandboxHistory: SandboxHistorySchema.optional(),
  journal: z.array(z.object({
    revision: z.number().int().nonnegative(),
    commandId: IdSchemaV2,
    kind: z.enum(["GAME", "ATOMIC", "FINISH_MULLIGAN", "GM"]),
    label: z.string().max(160),
    accepted: z.boolean(),
    code: z.string().max(80).optional(),
    events: z.array(GameEventEnvelopeV2Schema),
    trace: z.array(z.unknown()).optional(),
    timestamp: z.number().int().nonnegative(),
  })).optional(),
});

export const ClientMessageV2Schema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("HELLO_V2"),
    protocolVersion: z.literal(PROTOCOL_VERSION_V2),
    accessToken: z.string().min(1).max(8192).optional(),
    resumeToken: z.string().min(16).max(256).optional(),
  }),
  z.object({
    type: z.literal("TOURNAMENT_ENTER_V2"),
    protocolVersion: z.literal(PROTOCOL_VERSION_V2),
    requestId: IdSchemaV2,
    eventId: z.string().uuid(),
    tableNo: z.number().int().positive(),
  }).strict(),
  QueuePayloadV2Schema.extend({
    type: z.literal("QUEUE_JOIN_V2"),
    protocolVersion: z.literal(PROTOCOL_VERSION_V2),
    mode: z.enum(["casual", "ranked"]).default("casual"),
  }),
  z.object({
    type: z.literal("QUEUE_LEAVE_V2"),
    protocolVersion: z.literal(PROTOCOL_VERSION_V2),
    requestId: IdSchemaV2,
  }),
  QueuePayloadV2Schema.extend({
    type: z.literal("PRIVATE_ROOM_CREATE_V2"),
    protocolVersion: z.literal(PROTOCOL_VERSION_V2),
  }),
  QueuePayloadV2Schema.extend({
    type: z.literal("PRIVATE_ROOM_JOIN_V2"),
    protocolVersion: z.literal(PROTOCOL_VERSION_V2),
    roomCode: RoomCode,
  }),
  z.object({
    type:z.literal("PRIVATE_ROOM_ACTION_V2"), protocolVersion:z.literal(PROTOCOL_VERSION_V2),
    requestId:IdSchemaV2, roomCode:RoomCode, epoch:z.number().int().nonnegative(), action:RoomAction,
  }).strict(),
  z.object({
    type:z.literal("LIVE_TABLES_REQUEST_V2"), protocolVersion:z.literal(PROTOCOL_VERSION_V2),
    requestId:IdSchemaV2, offset:z.number().int().min(0).max(1000000),
  }).strict(),
  z.object({
    type: z.literal("REMATCH_V2"),
    protocolVersion: z.literal(PROTOCOL_VERSION_V2),
    matchId: IdSchemaV2,
    requestId: IdSchemaV2,
    action: z.enum(["ready", "leave"]),
    deckSelection: DeckSelectionSchema.optional(),
  }),
  GameCommandEnvelopeV2Schema.extend({ type: z.literal("GAME_COMMAND_V2") }),
  z.object({
    type: z.literal("SANDBOX_REVIEW_V2"),
    protocolVersion: z.literal(PROTOCOL_VERSION_V2),
    requestId: IdSchemaV2,
    grant: z.string().uuid(),
  }).strict(),
  z.object({
    type: z.literal("SANDBOX_CREATE_V2"),
    opponent: PracticeLevelSchema.optional(),
    openingOrder: z.enum(["choice","first","second","random"]).optional(),
    protocolVersion: z.literal(PROTOCOL_VERSION_V2),
    requestId: IdSchemaV2,
    seed: z.string().min(1).max(160),
    players: z.tuple([SandboxPlayerV2Schema, SandboxPlayerV2Schema]),
  }),
  z.object({
    type: z.literal("SANDBOX_COMMAND_V2"),
    protocolVersion: z.literal(PROTOCOL_VERSION_V2),
    requestId: IdSchemaV2,
    matchId: IdSchemaV2,
    commandId: IdSchemaV2,
    expectedRevision: z.number().int().nonnegative(),
    payload: SandboxCommandPayloadV2Schema,
  }),
  z.object({
    type: z.literal("SANDBOX_RESUME_V2"),
    protocolVersion: z.literal(PROTOCOL_VERSION_V2),
    requestId: IdSchemaV2,
    matchId: IdSchemaV2,
    lastRevision: z.number().int().nonnegative(),
  }),
  z.object({
    type: z.literal("SANDBOX_CLOSE_V2"),
    protocolVersion: z.literal(PROTOCOL_VERSION_V2),
    requestId: IdSchemaV2,
    matchId: IdSchemaV2,
  }),
  z.object({
    type: z.literal("RESUME_MATCH_V2"),
    protocolVersion: z.literal(PROTOCOL_VERSION_V2),
    requestId: IdSchemaV2,
    matchId: IdSchemaV2,
    lastRevision: z.number().int().nonnegative(),
  }),
  z.object({
    type: z.literal("SURRENDER_V2"),
    protocolVersion: z.literal(PROTOCOL_VERSION_V2),
    requestId: IdSchemaV2,
    matchId: IdSchemaV2,
  }),
  z.object({
    type: z.literal("OBSERVE_MATCH_V2"),
    protocolVersion: z.literal(PROTOCOL_VERSION_V2),
    requestId: IdSchemaV2,
    matchId: IdSchemaV2,
  }).strict(),
  z.object({
    type: z.literal("OBSERVE_LEAVE_V2"),
    protocolVersion: z.literal(PROTOCOL_VERSION_V2),
    requestId: IdSchemaV2,
    matchId: IdSchemaV2,
  }),
  z.object({
    type: z.literal("PING_V2"),
    protocolVersion: z.literal(PROTOCOL_VERSION_V2),
    timestamp: z.number().optional(),
  }),
]);

export const ServerMessageV2Schema = z.discriminatedUnion("type", [
  MatchFoundV2Schema,
  StateUpdatedV2Schema,
  CommandAcceptedV2Schema,
  CommandRejectedV2Schema,
  ResumeOkV2Schema,
  ReadyV2Schema,
  QueueStatusV2Schema,
  z.object({
    type: z.literal("TOURNAMENT_WAITING_V2"),
    protocolVersion: z.literal(PROTOCOL_VERSION_V2),
    requestId: IdSchemaV2,
  }),
  PrivateRoomStateV2Schema, TablesV2Schema, SpectatorsV2Schema,
  SandboxCreatedV2Schema,
  OpponentConnectionV2Schema,
  MatchEndedV2Schema,
  z.object({
    type: z.literal("REMATCH_STATUS_V2"),
    protocolVersion: z.literal(PROTOCOL_VERSION_V2),
    matchId: IdSchemaV2,
    status: z.enum(["available", "invited", "waiting", "closed"]),
  }),
  ObserveOkV2Schema,
  ObservedStateUpdatedV2Schema,
  ErrorV2Schema,
  PongV2Schema,
]);

export const PlayerScopedCommandV2Schema = GameCommandEnvelopeV2Schema.extend({
  actor: PlayerIndexSchemaV2.optional(),
});

export type GameCommandV2Message = z.infer<typeof GameCommandV2Schema>;
export type AtomicOperationV2Message = z.infer<typeof AtomicOperationV2Schema>;
export type SandboxCommandPayloadV2Message = z.infer<typeof SandboxCommandPayloadV2Schema>;
export type SandboxCreatedV2Message = z.infer<typeof SandboxCreatedV2Schema>;
export type GameCommandEnvelopeV2Message = z.infer<typeof GameCommandEnvelopeV2Schema>;
export type CommandAcceptedV2Message = z.infer<typeof CommandAcceptedV2Schema>;
export type CommandRejectedV2Message = z.infer<typeof CommandRejectedV2Schema>;
export type MatchFoundV2Message = z.infer<typeof MatchFoundV2Schema>;
export type StateUpdatedV2Message = z.infer<typeof StateUpdatedV2Schema>;
export type ResumeOkV2Message = z.infer<typeof ResumeOkV2Schema>;
export type ServerMessageV2 = z.infer<typeof ServerMessageV2Schema>;
export type ClientMessageV2 = z.infer<typeof ClientMessageV2Schema>;
