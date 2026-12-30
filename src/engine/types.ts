export type CardColor = 'red' | 'green' | 'blue' | 'yellow' | 'black';

export type BlueKind = 'rope' | 'tongue' | 'shackle';

export type ShadowKind = 'human' | 'mirage' | 'guide' | 'tracker';

export type SealKind = 'ash' | 'mask' | 'eye' | 'hand';

export type CharacterId =
  | 'mabrouka'
  | 'salem'
  | 'darwish'
  | 'aisha'
  | 'masouda'
  | 'khalifa'
  | 'fatima'
  | 'omran'
  | 'zainab'
  | 'bashir'
  | 'mansour'
  | 'wanis'
  | 'taher'
  | 'nawara'
  | 'saliha';

export type CardDefId =
  | 'trace-1'
  | 'trace-3'
  | 'trace-7'
  | 'salt-load-10'
  | 'salt-pile-15'
  | 'wind'
  | 'nap'
  | 'fire'
  | 'swap'
  | 'saddlebag'
  | 'untie'
  | 'dinar-card'
  | 'oasis-breath'
  | 'rope'
  | 'tongue'
  | 'shackle'
  | 'last-moment'
  | 'guard-hand'
  | 'mirror'
  | 'night'
  | 'qibli';

export type CardTargetRule =
  | 'none'
  | 'self'
  | 'other_alive'
  | 'two_other_alive'
  | 'other_alive_with_blue'
  | 'other_alive_non_darwish'
  | 'eliminated_human'
  | 'stack_top'
  | 'other_alive_8plus';

export type CardDestination = 'burn' | 'removed' | 'target_traces' | 'target_blue';

export type CardOp =
  | { op: 'add_trace'; amount: number }
  | { op: 'erase_traces' }
  | { op: 'skip_turn' }
  | { op: 'burn_hand' }
  | { op: 'transfer_hand' }
  | { op: 'saddlebag_choice' }
  | { op: 'untie_blue' }
  | { op: 'give_dinar'; amount: number }
  | { op: 'revive_human' }
  | { op: 'attach_blue'; blueKind: BlueKind }
  | { op: 'reflect_traces' }
  | { op: 'counter_top' }
  | { op: 'reveal_shadow_of_target' }
  | { op: 'start_night' }
  | { op: 'trigger_qibli' }
  | { op: 'trigger_loop_test'; depth?: number };

export interface CardDef {
  id: CardDefId;
  name: string;
  type: CardColor;
  count: number;
  value?: number;
  image: string;
  target: CardTargetRule;
  destination: CardDestination;
  costDinars?: number;
  fixedBottom?: boolean;
  window?: 'resilience' | 'response' | 'any';
  ops: CardOp[];
}

export interface CharacterDef {
  id: CharacterId;
  name: string;
  tier: 1 | 2 | 3;
  resilience: number;
  image: string;
  pro: string;
  con: string;
  bond: string;
  onceAbility: boolean;
}

export interface CardInstance {
  instanceId: string;
  defId: CardDefId;
  type: CardColor;
  value?: number;
  /** Recorded when placed as a trace so Khalifa/last-moment rules know exact effective value and source. */
  effectiveTraceValue?: number;
  placedBy?: string;
}

export interface CharacterState {
  defId: CharacterId;
  /** Tracks whether a one-time ability attached to this character card has been spent (survives swaps). */
  onceAbilityUsed: boolean;
  /** Optional round-based active flag (e.g. Wanis self-protect used is tracked via onceAbilityUsed). */
}

export interface ShadowCard {
  id: string;
  kind: ShadowKind;
  seal?: SealKind;
  revealed: boolean;
  revealedAtTurn?: number;
}

export interface PlayerState {
  id: string;
  name: string;
  seat: number;
  alive: boolean;
  disconnected: boolean;
  disconnectTimerMs: number;
  character: CharacterState;
  shadows: ShadowCard[];
  hand: CardInstance[];
  traces: CardInstance[];
  blueCards: CardInstance[];
  dinars: number;
  skipNextTurn: boolean;
  tongueTiedRounds: number;
  hasBone: boolean;
  hasShield: boolean;
  /** Private intel revealed only to this player (dinar peeks, Saliha checks, Aisha top-3 peek). */
  knownShadows: Record<string, { kind: ShadowKind; seal?: SealKind }>;
  /** Tracks whether this player had any mirage shadow when eliminated (blocks revival). */
  eliminatedWithMirage: boolean;
  /** Set when eliminated as a human; cleared when revived. */
  eliminatedTurn?: number;
  /** Private last result from Saliha or Aisha ability. */
  lastPrivateInfo?: string;
  /** Tracks per-turn counters reset when turn advances. */
  tracesPlayedThisTurn: number;
  drewThisTurn: boolean;
  playedCardThisTurn: boolean;
  usedDinarPeekThisTurn: boolean;
}

export type GamePhase =
  | 'dawn'
  | 'turn'
  | 'response_window'
  | 'resilience_window'
  | 'resilience_choose_shadow'
  | 'night_vote'
  | 'night_guide'
  | 'night_risk'
  | 'ended';

export type WinnerTeam = 'caravan' | 'mirage';

export interface StackEntry {
  id: string;
  actorId: string;
  card: CardInstance;
  targetId?: string;
  secondaryTargetId?: string;
  saddlebagChoice?: 'swap_character' | 'take_hand' | 'take_dinar';
  untieCardInstanceId?: string;
  untieMoveToPlayerId?: string;
  cancelled: boolean;
}

export interface PendingResilience {
  targetId: string;
  chooserId: string;
  lastTraceActorId?: string;
  /** True when triggered by character swap where the swapper chooses the shadow. */
  triggeredBySwap?: boolean;
  /** Set to true if last-moment already resolved in this resilience check. */
  reflected?: boolean;
  /** 5-second shared yellow window timer (shown to all players). */
  yellowWindowMs: number;
  /** Player IDs who passed the yellow window. */
  passedPlayerIds: string[];
  /** Previous phase to return to after resolution (or 'turn'). */
  resumePhase: GamePhase;
}

export interface PendingNight {
  nightNumber: number;
  /** Map of playerId -> chosen targetId (only mirage votes count; all touch a name). */
  votes: Record<string, string>;
  /** Remaining ms for mirage/all vote (15000). */
  voteTimerMs: number;
  /** Victim decided after voting, or undefined if no votes. */
  victimId?: string;
  /** Guide protection choice (10000ms). */
  protectedPlayerId?: string;
  guideTimerMs: number;
  /** True if Wanis used his once-per-character self protection this night. */
  wanisSelfProtectedPlayerId?: string;
  /** Unprotected alive players still deciding to reveal or risk (30000ms). */
  riskTimerMs: number;
  riskDecisions: Record<string, 'reveal' | 'risk'>;
  /** Shadow chosen by players who chose 'reveal'. */
  revealedByPlayerId: Record<string, string>;
  /** Player who triggered night card (if drawn) or 'system'. */
  triggeredBy: string;
  /** Resume turn index after night concludes. */
  resumePlayerIndex: number;
}

export interface RngState {
  seed: number;
  state: number;
}

export interface GameEvent {
  seq: number;
  turn: number;
  type: string;
  publicMessage: string;
  actorId?: string;
  targetId?: string;
  meta?: Record<string, unknown>;
}

export interface GameState {
  phase: GamePhase;
  turn: number;
  activePlayerIndex: number;
  rng: RngState;
  deck: CardInstance[];
  burn: CardInstance[];
  removed: CardInstance[];
  limbo: CardInstance[];
  players: PlayerState[];
  /** LIFO stack of cards awaiting resolution / Guard Hand responses. */
  stack: StackEntry[];
  /** Depth counter protecting against trigger loops. */
  stackPushCount: number;
  /** Current 5s response window timer when a card is on stack. */
  responseTimerMs: number;
  responsePassedPlayerIds: string[];
  /** Pending resilience completion (possibly multiple queued from swap or reflection). */
  pendingResilience?: PendingResilience;
  resilienceQueue: PendingResilience[];
  /** Pending night phase. */
  pendingNight?: PendingNight;
  /** Active rope link if two DIFFERENT players each hold one rope card. */
  ropeLink: [string, string] | null;
  /** True once any shadow anywhere in the game has been revealed (disables Aisha). */
  anyShadowRevealed: boolean;
  /** Players holding bone token (also mirrored on player.hasBone). */
  boneHolderId: string | null;
  /** Shield token is kept with Guide or outside deck; tracked here. */
  shieldHolderId: string | null;
  /** Current winner, if ended. */
  winner?: WinnerTeam;
  winReason?: string;
  /** Event log. */
  events: GameEvent[];
  nextEventSeq: number;
  /** Total expected cards created at setup (61). */
  expectedTotalCards: number;
  /** Optional debug/test log for stack depth cap. */
  lastLoopWarning?: string;
  /** Pending card choice when Omran draws 3 and must return 1 to top. */
  pendingOmranReturn?: { playerId: string; drawnIds: string[] };
  /** Pending private night-or-dawn notice for Mirage players. */
  dawnCompleted: boolean;
}

export interface PlayCardAction {
  type: 'play_card';
  playerId: string;
  cardInstanceId: string;
  targetId?: string;
  secondaryTargetId?: string;
  saddlebagChoice?: 'swap_character' | 'take_hand' | 'take_dinar';
  untieCardInstanceId?: string;
  untieMoveToPlayerId?: string;
}

export type GameAction =
  | { type: 'dawn_place_bone'; actorId: string; targetId: string }
  | { type: 'draw_two'; playerId: string }
  | { type: 'omran_return_card'; playerId: string; cardInstanceId: string }
  | PlayCardAction
  | { type: 'use_dinar_peek'; playerId: string; targetId: string; shadowId: string }
  | { type: 'transfer_bone'; playerId: string; targetId: string }
  | { type: 'end_turn'; playerId: string }
  | { type: 'use_character_ability'; playerId: string; targetId?: string; secondaryTargetId?: string }
  | { type: 'pass_response'; playerId: string }
  | { type: 'resolve_response_window' }
  | { type: 'pass_resilience_yellow'; playerId: string }
  | { type: 'resolve_resilience_yellow' }
  | { type: 'choose_resilience_shadow'; playerId: string; shadowId: string }
  | { type: 'night_vote'; playerId: string; targetId: string }
  | { type: 'night_finalize_votes' }
  | { type: 'night_guide_protect'; playerId: string; targetId: string }
  | { type: 'night_wanis_protect'; playerId: string }
  | { type: 'night_finalize_protection' }
  | { type: 'night_risk_decision'; playerId: string; decision: 'reveal' | 'risk'; shadowId?: string }
  | { type: 'night_finalize_risk' }
  | { type: 'reorder_shadows'; playerId: string; shadowIds: string[] }
  | { type: 'set_disconnected'; playerId: string; disconnected: boolean }
  | { type: 'tick_timers'; deltaMs: number };

export interface ActionResult {
  ok: boolean;
  error?: string;
  events: GameEvent[];
}

export interface PlayerShadowView {
  id: string;
  revealed: boolean;
  /** Present only if revealed OR known privately by viewer. */
  kind?: ShadowKind;
  seal?: SealKind;
}

export interface PlayerPublicView {
  id: string;
  name: string;
  seat: number;
  alive: boolean;
  disconnected: boolean;
  characterId: CharacterId;
  characterName: string;
  resilience: number;
  onceAbilityUsed: boolean;
  shadows: PlayerShadowView[];
  handCount: number;
  /** Present only for self. */
  hand?: CardInstance[];
  traces: CardInstance[];
  traceTotal: number;
  blueCards: CardInstance[];
  dinars: number;
  skipNextTurn: boolean;
  tongueTiedRounds: number;
  hasBone: boolean;
  hasShield: boolean;
  /** Present only if viewer is mirage and this player holds a mirage shadow (dawn/night rule). */
  isMirageAlly?: boolean;
}

export interface PlayerView {
  viewerId: string;
  phase: GamePhase;
  turn: number;
  activePlayerId: string;
  deckCount: number;
  burnCount: number;
  removedCount: number;
  players: PlayerPublicView[];
  ropeLink: [string, string] | null;
  stackDepth: number;
  hasPendingResponse: boolean;
  hasPendingResilience: boolean;
  resilienceYellowWindowMs?: number;
  resilienceChooserId?: string;
  resilienceTargetId?: string;
  /** Night view uses the exact same layout for all players so screens never leak roles. */
  night?: {
    nightNumber: number;
    voteTimerMs: number;
    guideTimerMs: number;
    riskTimerMs: number;
    /** Only visible to Tracker ('tracker') during night voting. */
    mirageVotes?: Record<string, string>;
    victimId?: string;
  };
  winner?: WinnerTeam;
  winReason?: string;
  lastPrivateInfo?: string;
  selfTurn?: {
    drewThisTurn: boolean;
    playedCardThisTurn: boolean;
    tracesPlayedThisTurn: number;
    usedDinarPeekThisTurn: boolean;
  };
  events: GameEvent[];
}
