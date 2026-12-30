import { CHARACTER_DEFS, buildDeckInstances, getCardDef, getCharacterDef } from './data';
import {
  DISCONNECT_TIMEOUT_MS,
  NIGHT_GUIDE_MS,
  NIGHT_RISK_MS,
  YELLOW_WINDOW_MS,
  activateNextResilience,
  advanceTurn,
  burnCard,
  burnTracesOf,
  canEraseTracesOf,
  checkWinConditions,
  drawCards,
  drawSingleCard,
  eliminatePlayersWithRope,
  emitEvent,
  getActivePlayer,
  getPlayer,
  getResilience,
  getTraceTotal,
  hasBlueCard,
  hasMirageShadow,
  isCharacterAbilityActive,
  isGuidePlayer,
  isShackled,
  isTrackerPlayer,
  queueResilienceIfReached,
  removeCardById,
  reshuffleAfterNight,
  revealShadow,
} from './helpers';
import { pushStackEntry, resolveFullStack } from './interpreter';
import { createRng, nextIntInclusive, shuffle } from './rng';
import type {
  ActionResult,
  CharacterId,
  GameAction,
  GameState,
  PlayCardAction,
  PlayerPublicView,
  PlayerShadowView,
  PlayerState,
  PlayerView,
  SealKind,
  ShadowCard,
  ShadowKind,
  StackEntry,
} from './types';

export interface CreateGameOptions {
  players: { id: string; name: string }[];
  seed: number;
  /** Optional deterministic overrides for testing specific setups. */
  characterOverrides?: CharacterId[];
  mirageCountOverride?: number;
}

const SEALS: readonly SealKind[] = ['ash', 'mask', 'eye', 'hand'];

function mirageCountForPlayers(n: number): number {
  if (n === 4) return 1;
  if (n <= 8) return 2;
  return 3;
}

function buildShadowPool(playerCount: number, rng: GameState['rng'], mirageOverride?: number): ShadowCard[] {
  const totalShadows = playerCount * 6;
  const mirageCount = mirageOverride ?? mirageCountForPlayers(playerCount);
  const guideCount = 1;
  const trackerCount = playerCount >= 5 ? 1 : 0;
  const humanCount = totalShadows - mirageCount - guideCount - trackerCount;
  if (humanCount < SEALS.length) {
    throw new Error(`Not enough human shadows (${humanCount}) for ${SEALS.length} seals`);
  }

  const kinds: ShadowKind[] = [
    ...Array<ShadowKind>(mirageCount).fill('mirage'),
    ...Array<ShadowKind>(guideCount).fill('guide'),
    ...Array<ShadowKind>(trackerCount).fill('tracker'),
    ...Array<ShadowKind>(humanCount).fill('human'),
  ];

  // Fixed set of 4 seals randomly assigned across ordinary human shadows (A2).
  const humanIndices: number[] = [];
  for (let i = 0; i < kinds.length; i++) {
    if (kinds[i] === 'human') humanIndices.push(i);
  }
  shuffle(humanIndices, rng);
  const sealByIndex = new Map<number, SealKind>();
  for (let i = 0; i < SEALS.length; i++) {
    sealByIndex.set(humanIndices[i] as number, SEALS[i] as SealKind);
  }

  const cards: ShadowCard[] = kinds.map((kind, i) => {
    const seal = sealByIndex.get(i);
    return {
      id: `shadow#${i + 1}`,
      kind,
      ...(seal ? { seal } : {}),
      revealed: false,
    };
  });

  shuffle(cards, rng);
  return cards;
}

function pickCharacters(playerCount: number, rng: GameState['rng'], overrides?: CharacterId[]): CharacterId[] {
  if (overrides) {
    if (overrides.length !== playerCount) {
      throw new Error(`characterOverrides length (${overrides.length}) must match playerCount (${playerCount})`);
    }
    return [...overrides];
  }

  const tier3 = shuffle(CHARACTER_DEFS.filter((c) => c.tier === 3).map((c) => c.id), rng);
  const others = shuffle(CHARACTER_DEFS.filter((c) => c.tier !== 3).map((c) => c.id), rng);

  // At least 1 strong (tier 3) character and at most 2.
  const strongCount = nextIntInclusive(rng, 1, Math.min(2, tier3.length, playerCount));
  const picked = [...tier3.slice(0, strongCount), ...others.slice(0, playerCount - strongCount)];
  return shuffle(picked, rng);
}

/** Creates a brand-new Sarab game in the 'dawn' phase. */
export function createGame(opts: CreateGameOptions): GameState {
  const n = opts.players.length;
  if (n < 4 || n > 12) {
    throw new Error(`Sarab supports 4 to 12 players (got ${n})`);
  }

  const rng = createRng(opts.seed);
  const { shuffledPool, nightCard } = buildDeckInstances();
  shuffle(shuffledPool, rng);

  // Night card is fixed at the bottom (index 0, because pop() draws from top).
  const deck = [nightCard, ...shuffledPool];
  const shadowPool = buildShadowPool(n, rng, opts.mirageCountOverride);
  const assignedChars = pickCharacters(n, rng, opts.characterOverrides);

  const players: PlayerState[] = opts.players.map((p, idx) => {
    const charId = assignedChars[idx] as CharacterId;
    const charDef = getCharacterDef(charId);
    const shadows = shadowPool.splice(0, 6);
    const isWeak = charDef.tier === 1;
    const isDarwish = charId === 'darwish';
    const isGuide = shadows.some((s) => s.kind === 'guide');

    // Weak character starts with +1 dinar and +1 extra card (Taher starts at 2 dinars, +1 card).
    const startingDinars = isDarwish ? 0 : isWeak ? 2 : 1;

    return {
      id: p.id,
      name: p.name,
      seat: idx,
      alive: true,
      disconnected: false,
      disconnectTimerMs: DISCONNECT_TIMEOUT_MS,
      character: {
        defId: charId,
        onceAbilityUsed: false,
      },
      shadows,
      hand: [],
      traces: [],
      blueCards: [],
      dinars: startingDinars,
      skipNextTurn: false,
      tongueTiedRounds: 0,
      hasBone: false,
      hasShield: isGuide,
      knownShadows: {},
      eliminatedWithMirage: false,
      tracesPlayedThisTurn: 0,
      drewThisTurn: false,
      playedCardThisTurn: false,
      usedDinarPeekThisTurn: false,
    };
  });

  // Deal starting hands from top of deck (never pulling night card from bottom).
  for (const p of players) {
    const charDef = getCharacterDef(p.character.defId);
    const startCards = charDef.tier === 1 ? 4 : 3;
    for (let i = 0; i < startCards; i++) {
      if (deck.length > 1) {
        const card = deck.pop()!;
        if (card.defId === 'qibli') {
          // Avoid triggering Qibli during opening deal by placing it deeper and redrawing.
          deck.splice(1, 0, card);
          const nextCard = deck.pop()!;
          p.hand.push(nextCard);
        } else {
          p.hand.push(card);
        }
      }
    }
  }

  const shieldHolder = players.find((p) => p.hasShield)?.id ?? null;

  const state: GameState = {
    phase: 'dawn',
    turn: 0,
    activePlayerIndex: 0,
    rng,
    deck,
    burn: [],
    removed: [],
    limbo: [],
    players,
    stack: [],
    stackPushCount: 0,
    responseTimerMs: 0,
    responsePassedPlayerIds: [],
    resilienceQueue: [],
    ropeLink: null,
    anyShadowRevealed: false,
    boneHolderId: null,
    shieldHolderId: shieldHolder,
    events: [],
    nextEventSeq: 1,
    expectedTotalCards: shuffledPool.length + 1,
    dawnCompleted: false,
  };

  emitEvent(state, 'game_created', `بدأت لعبة سراب (${n} لاعبين) — مرحلة الفجر`);
  return state;
}

function fail(error: string): ActionResult {
  return { ok: false, error, events: [] };
}

function ok(state: GameState, prevEventCount: number): ActionResult {
  return { ok: true, events: state.events.slice(prevEventCount) };
}

function isEnded(state: GameState): boolean {
  return state.phase === 'ended';
}

function currentPhase(state: GameState): GameState['phase'] {
  return state.phase;
}

/** Validates whether a play_card action is legal in the current state. */
export function validatePlayCard(state: GameState, action: PlayCardAction): string | null {
  if (state.phase === 'ended') return 'اللعبة انتهت';
  const actor = getPlayer(state, action.playerId);
  if (!actor || !actor.alive) return 'اللاعب غير موجود أو خارج اللعبة';

  const card = actor.hand.find((c) => c.instanceId === action.cardInstanceId);
  if (!card) return 'الورقة غير موجودة في يد اللاعب';
  const def = getCardDef(card.defId);

  // Mabrouka con: cannot play yellow cards.
  if (def.type === 'yellow' && actor.character.defId === 'mabrouka' && !isShackled(actor)) {
    return 'مبروكة لا تستعمل أوراق اللحظة';
  }

  // Response / window checks for yellow cards.
  if (def.id === 'guard-hand') {
    if (state.phase !== 'response_window' || state.stack.length === 0) {
      return 'يد الحارس تُلعب فقط أثناء مهلة الرد';
    }
    const top = state.stack[state.stack.length - 1]!;
    if (getCardDef(top.card.defId).type === 'black') {
      return 'لا يمكن إلغاء الورقة السوداء بيد الحارس';
    }
    return null;
  }

  if (def.id === 'last-moment') {
    if (state.phase !== 'resilience_window' || !state.pendingResilience) {
      return 'آخر لحظة تُلعب فقط عند اكتمال الثبات';
    }
    if (state.pendingResilience.targetId !== actor.id) {
      return 'آخر لحظة تُلعب على نفسك فقط';
    }
    return null;
  }

  if (def.id === 'mirror') {
    if (!action.targetId || action.targetId === actor.id) return 'اختر لاعباً آخر لورقة مرآة';
    const target = getPlayer(state, action.targetId);
    if (!target || !target.alive) return 'الهدف غير صالح';
    if (target.hand.length < 8) return 'الهدف يحمل أقل من 8 أوراق';
    return null;
  }

  // Non-yellow cards require normal turn phase and active player.
  if (state.phase !== 'turn') return 'ليس وقت لعب الأوراق العادية';
  if (getActivePlayer(state).id !== actor.id) return 'ليس دورك';
  if (actor.drewThisTurn) return 'لا يمكنك اللعب بعد السحب في نفس الدور';

  // Character cons on playing cards.
  if (def.type === 'red' && actor.character.defId === 'salem' && !isShackled(actor) && actor.tracesPlayedThisTurn >= 1) {
    return 'سالم يضع أثراً واحداً فقط في دوره';
  }
  if (def.id === 'trace-3' && actor.character.defId === 'mansour' && !isShackled(actor)) {
    return 'منصور لا يلعب الأثر الثقيل';
  }
  if (def.id === 'fire' && actor.character.defId === 'masouda' && !isShackled(actor)) {
    return 'مسعودة لا تلعب ورقة حرق على أحد';
  }
  if (def.id === 'wind' && actor.character.defId === 'fatima' && !isShackled(actor)) {
    return 'فطيمة لا تمحو آثار غيرها';
  }

  // General rule: cannot play non-yellow cards on self.
  if (action.targetId && action.targetId === actor.id && def.target !== 'self' && def.target !== 'eliminated_human') {
    return 'لا تلعب على نفسك إلا الصفراء';
  }

  switch (def.target) {
    case 'other_alive': {
      if (!action.targetId || action.targetId === actor.id) return 'اختر لاعباً آخر';
      const target = getPlayer(state, action.targetId);
      if (!target || !target.alive) return 'الهدف غير حي';
      if (def.id === 'rope' && target.character.defId === 'fatima' && !isShackled(target)) {
        return 'فطيمة لا تُربط بالحبل';
      }
      if (def.id === 'wind' && !canEraseTracesOf(target)) {
        return 'آثار ونيس لا تُمحى إلا بالقيد';
      }
      if (def.id === 'saddlebag') {
        if (!action.saddlebagChoice) return 'اختر خيار الخُرج';
        if (action.saddlebagChoice === 'take_hand' && target.character.defId === 'bashir' && !isShackled(target)) {
          return 'بشير لا تُسرق يده ولا تُنقل';
        }
        if (action.saddlebagChoice === 'take_dinar' && target.dinars <= 0) {
          return 'الهدف لا يملك دنانير';
        }
      }
      return null;
    }
    case 'other_alive_non_darwish': {
      // Ruling row 10: Darwish cannot be targeted by dinar-card.
      if (!action.targetId || action.targetId === actor.id) return 'اختر لاعباً آخر';
      const target = getPlayer(state, action.targetId);
      if (!target || !target.alive) return 'الهدف غير حي';
      if (target.character.defId === 'darwish') {
        return 'لا يمكن اختيار الدرويش هدفاً لدينار الملح';
      }
      return null;
    }
    case 'two_other_alive': {
      if (!action.targetId || !action.secondaryTargetId) return 'اختر لاعبين';
      if (action.targetId === actor.id || action.secondaryTargetId === actor.id) return 'لا تلعب على نفسك';
      if (action.targetId === action.secondaryTargetId) return 'اختر لاعبين مختلفين';
      const from = getPlayer(state, action.targetId);
      const to = getPlayer(state, action.secondaryTargetId);
      if (!from || !from.alive || !to || !to.alive) return 'الهدفان غير حيّين';
      if (from.character.defId === 'bashir' && !isShackled(from)) {
        return 'بشير لا تُسرق يده ولا تُنقل';
      }
      return null;
    }
    case 'other_alive_with_blue': {
      if (!action.targetId || action.targetId === actor.id) return 'اختر لاعباً آخر';
      const target = getPlayer(state, action.targetId);
      if (!target || !target.alive) return 'الهدف غير حي';
      const blueCard = target.blueCards.find((c) => c.instanceId === action.untieCardInstanceId);
      if (!blueCard) return 'اختر ورقة زرقاء صالحة';
      if (action.untieMoveToPlayerId) {
        const dest = getPlayer(state, action.untieMoveToPlayerId);
        if (!dest || !dest.alive) return 'الوجهة غير صالحة';
        if (blueCard.defId === 'rope' && dest.character.defId === 'fatima' && !isShackled(dest)) {
          return 'فطيمة لا تُربط بالحبل';
        }
      }
      return null;
    }
    case 'eliminated_human': {
      if (actor.dinars < (def.costDinars ?? 7)) {
        return 'تحتاج نفَس الواحة إلى 7 دنانير ملح';
      }
      if (!action.targetId) return 'اختر لاعباً بشرياً خارجاً';
      const target = getPlayer(state, action.targetId);
      if (!target || target.alive) return 'اللاعب ليس خارج اللعبة';
      if (target.eliminatedWithMirage) return 'لا يعود من خرج بظل سراب';
      const revealedHumans = target.shadows.filter((s) => s.revealed && s.kind !== 'mirage');
      if (revealedHumans.length < 2) return 'لا يوجد ظلان بشريان مكشوفان للاستعادة';
      return null;
    }
    default:
      return null;
  }
}

/** Main pure state transition function. Applies an action deterministically and returns emitted events. */
export function applyAction(state: GameState, action: GameAction): ActionResult {
  const prevEvents = state.events.length;

  switch (action.type) {
    case 'dawn_place_bone': {
      if (state.phase !== 'dawn') return fail('ليس وقت الفجر');
      const actor = getPlayer(state, action.actorId);
      const target = getPlayer(state, action.targetId);
      if (!actor || !hasMirageShadow(actor)) return fail('فقط السراب يضعون العظمة عند الفجر');
      if (!target || !target.alive) return fail('الهدف غير صالح');

      for (const p of state.players) p.hasBone = false;
      target.hasBone = true;
      state.boneHolderId = target.id;
      state.activePlayerIndex = target.seat;
      state.dawnCompleted = true;
      state.turn = 1;
      state.phase = 'turn';
      emitEvent(state, 'bone_placed_dawn', `انتهى الفجر — بدأت اللعبة عند ${target.name}`, {
        targetId: target.id,
      });
      return ok(state, prevEvents);
    }

    case 'draw_two': {
      if (state.phase !== 'turn') return fail('لا يمكن السحب الآن');
      const player = getActivePlayer(state);
      if (player.id !== action.playerId) return fail('ليس دورك');
      if (player.playedCardThisTurn) return fail('لا يمكنك السحب بعد لعب أوراق في نفس الدور');
      if (player.drewThisTurn) return fail('سحبت بالفعل في هذا الدور');

      player.drewThisTurn = true;
      // Omran pro: draws 3 cards and returns 1 to top of deck.
      const drawCount = player.character.defId === 'omran' && isCharacterAbilityActive(state, player) ? 3 : 2;
      const drawn = drawCards(state, player, drawCount);
      emitEvent(state, 'cards_drawn', `سحب ${player.name} ${drawn.length} أوراق`, {
        actorId: player.id,
        meta: { count: drawn.length },
      });

      if (drawCount === 3 && drawn.length === 3 && state.phase === 'turn') {
        // Put drawn cards pending Omran return choice (or auto-return last if disconnected).
        state.pendingOmranReturn = {
          playerId: player.id,
          drawnIds: drawn.map((c) => c.instanceId),
        };
        if (player.disconnected) {
          const retId = drawn[drawn.length - 1]!.instanceId;
          const card = removeCardById(player.hand, retId, `hand:${player.id}`);
          state.deck.push(card);
          state.pendingOmranReturn = undefined;
          advanceTurn(state);
        }
        return ok(state, prevEvents);
      }

      if (state.phase === 'turn') {
        advanceTurn(state);
      }
      return ok(state, prevEvents);
    }

    case 'omran_return_card': {
      const pending = state.pendingOmranReturn;
      if (!pending || pending.playerId !== action.playerId) return fail('لا يوجد اختيار رد لعمران');
      const player = getPlayer(state, action.playerId);
      if (!player) return fail('اللاعب غير موجود');
      if (!player.hand.some((c) => c.instanceId === action.cardInstanceId)) {
        return fail('الورقة ليست في يدك');
      }
      const returned = removeCardById(player.hand, action.cardInstanceId, `hand:${player.id}`);
      state.deck.push(returned);
      state.pendingOmranReturn = undefined;
      emitEvent(state, 'omran_returned', `أعاد ${player.name} ورقة لأعلى كومة السحب`, {
        actorId: player.id,
      });
      if (state.phase === 'turn') advanceTurn(state);
      return ok(state, prevEvents);
    }

    case 'play_card': {
      const err = validatePlayCard(state, action);
      if (err) return fail(err);
      const actor = getPlayer(state, action.playerId)!;
      const card = removeCardById(actor.hand, action.cardInstanceId, `hand:${actor.id}`);
      state.limbo.push(card);

      const entry: StackEntry = {
        id: `stack#${state.stackPushCount + 1}-${card.instanceId}`,
        actorId: actor.id,
        card,
        ...(action.targetId !== undefined ? { targetId: action.targetId } : {}),
        ...(action.secondaryTargetId !== undefined ? { secondaryTargetId: action.secondaryTargetId } : {}),
        ...(action.saddlebagChoice !== undefined ? { saddlebagChoice: action.saddlebagChoice } : {}),
        ...(action.untieCardInstanceId !== undefined ? { untieCardInstanceId: action.untieCardInstanceId } : {}),
        ...(action.untieMoveToPlayerId !== undefined ? { untieMoveToPlayerId: action.untieMoveToPlayerId } : {}),
        cancelled: false,
      };

      pushStackEntry(state, entry);

      const def = getCardDef(card.defId);
      if (def.type !== 'yellow') {
        actor.playedCardThisTurn = true;
      }

      // Open response window (5s) so Guard Hand can respond LIFO (even Guard Hand on Guard Hand).
      state.phase = 'response_window';
      state.responseTimerMs = YELLOW_WINDOW_MS;
      state.responsePassedPlayerIds = [];
      emitEvent(state, 'card_played', `لعب ${actor.name} ورقة ${def.name}`, {
        actorId: actor.id,
        ...(action.targetId !== undefined ? { targetId: action.targetId } : {}),
        meta: { cardId: def.id },
      });
      return ok(state, prevEvents);
    }

    case 'pass_response': {
      if (state.phase !== 'response_window') return fail('لا توجد مهلة رد نشطة');
      if (!state.responsePassedPlayerIds.includes(action.playerId)) {
        state.responsePassedPlayerIds.push(action.playerId);
      }
      const aliveIds = state.players.filter((p) => p.alive).map((p) => p.id);
      if (aliveIds.every((id) => state.responsePassedPlayerIds.includes(id))) {
        resolveFullStack(state);
        if (!isEnded(state) && currentPhase(state) !== 'night_vote') {
          activateNextResilience(state, 'turn');
        }
      }
      return ok(state, prevEvents);
    }

    case 'resolve_response_window': {
      if (state.phase !== 'response_window') return fail('لا توجد مهلة رد نشطة');
      resolveFullStack(state);
      if (!isEnded(state) && currentPhase(state) !== 'night_vote') {
        activateNextResilience(state, 'turn');
      }
      return ok(state, prevEvents);
    }

    case 'pass_resilience_yellow': {
      if (state.phase !== 'resilience_window' || !state.pendingResilience) {
        return fail('لا توجد مهلة صفراء للثبات');
      }
      const pending = state.pendingResilience;
      if (!pending.passedPlayerIds.includes(action.playerId)) {
        pending.passedPlayerIds.push(action.playerId);
      }
      const aliveIds = state.players.filter((p) => p.alive).map((p) => p.id);
      if (aliveIds.every((id) => pending.passedPlayerIds.includes(id))) {
        state.phase = 'resilience_choose_shadow';
      }
      return ok(state, prevEvents);
    }

    case 'resolve_resilience_yellow': {
      if (state.phase !== 'resilience_window' || !state.pendingResilience) {
        return fail('لا توجد مهلة صفراء للثبات');
      }
      state.phase = 'resilience_choose_shadow';
      return ok(state, prevEvents);
    }

    case 'choose_resilience_shadow': {
      if (state.phase !== 'resilience_choose_shadow' || !state.pendingResilience) {
        return fail('ليس وقت اختيار ظل');
      }
      const pending = state.pendingResilience;
      if (pending.chooserId !== action.playerId) return fail('ليس من حقك اختيار الظل');
      const target = getPlayer(state, pending.targetId);
      if (!target || !target.alive) return fail('الهدف غير حي');
      const shadow = target.shadows.find((s) => s.id === action.shadowId && !s.revealed);
      if (!shadow) return fail('الظل غير صالح أو مكشوف بالفعل');

      state.pendingResilience = undefined;
      revealShadow(state, target, shadow.id, { lastTraceActorId: pending.lastTraceActorId });
      // Burn all traces after shadow reveal and seal (excess never carries over).
      if (target.alive) {
        burnTracesOf(state, target);
      }
      activateNextResilience(state, pending.resumePhase);
      return ok(state, prevEvents);
    }

    case 'use_dinar_peek': {
      if (state.phase !== 'turn') return fail('ليس وقت استخدام الدينار');
      const player = getActivePlayer(state);
      if (player.id !== action.playerId) return fail('ليس دورك');
      if (player.usedDinarPeekThisTurn) return fail('استخدمت الدينار في هذا الدور بالفعل');
      if (player.character.defId === 'bashir' && !isShackled(player)) {
        return fail('بشير لا ينظر في ظل بالدينار');
      }
      if (player.dinars < 1) return fail('لا تملك ديناراً');
      const target = getPlayer(state, action.targetId);
      if (!target || !target.alive) return fail('الهدف غير صالح');
      const shadow = target.shadows.find((s) => s.id === action.shadowId && !s.revealed);
      if (!shadow) return fail('الظل غير صالح أو مكشوف');

      player.dinars -= 1;
      player.usedDinarPeekThisTurn = true;
      player.knownShadows[shadow.id] = {
        kind: shadow.kind,
        ...(shadow.seal ? { seal: shadow.seal } : {}),
      };
      emitEvent(state, 'dinar_peek', `أنفق ${player.name} ديناراً للنظر في ظل لـ ${target.name}`, {
        actorId: player.id,
        targetId: target.id,
      });
      return ok(state, prevEvents);
    }

    case 'transfer_bone': {
      if (state.phase !== 'turn') return fail('ليس وقت نقل العظمة');
      const player = getActivePlayer(state);
      if (player.id !== action.playerId || !player.hasBone) return fail('لا تحمل العظمة');
      const target = getPlayer(state, action.targetId);
      if (!target || !target.alive || target.id === player.id) return fail('الهدف غير صالح');
      player.hasBone = false;
      target.hasBone = true;
      state.boneHolderId = target.id;
      emitEvent(state, 'bone_transferred', `نقل ${player.name} العظمة إلى ${target.name}`, {
        actorId: player.id,
        targetId: target.id,
      });
      // Mansour pro: transferring a blue/green card draws 2 cards.
      if (player.character.defId === 'mansour' && isCharacterAbilityActive(state, player)) {
        drawCards(state, player, 2);
      }
      return ok(state, prevEvents);
    }

    case 'use_character_ability': {
      if (state.phase !== 'turn') return fail('ليس وقت استخدام قدرة الشخصية');
      const player = getActivePlayer(state);
      if (player.id !== action.playerId) return fail('ليس دورك');
      if (!isCharacterAbilityActive(state, player)) {
        return fail('قدرة شخصيتك معطلة حالياً');
      }

      switch (player.character.defId) {
        case 'mabrouka': {
          if (player.character.onceAbilityUsed) return fail('استُعملت قدرة مبروكة بالفعل');
          if (!action.targetId || action.targetId === player.id) return fail('اختر لاعباً آخر');
          const target = getPlayer(state, action.targetId);
          if (!target || !target.alive) return fail('الهدف غير صالح');
          if (!canEraseTracesOf(target)) return fail('آثار ونيس لا تُمحى إلا بالقيد');
          player.character.onceAbilityUsed = true;
          burnTracesOf(state, target);
          emitEvent(state, 'mabrouka_erase', `محت مبروكة كل آثار ${target.name}`, {
            actorId: player.id,
            targetId: target.id,
          });
          return ok(state, prevEvents);
        }
        case 'aisha': {
          const top3 = state.deck.slice(-3).reverse().map((c) => getCardDef(c.defId).name);
          player.lastPrivateInfo = `أعلى 3 أوراق: ${top3.join('، ')}`;
          emitEvent(state, 'aisha_peek', `نظرت ${player.name} في أعلى 3 أوراق في الكومة`, {
            actorId: player.id,
          });
          return ok(state, prevEvents);
        }
        case 'masouda': {
          if (player.character.onceAbilityUsed) return fail('استُعملت قدرة مسعودة بالفعل');
          if (!action.targetId || action.targetId === player.id) return fail('اختر لاعباً آخر');
          const target = getPlayer(state, action.targetId);
          if (!target || !target.alive) return fail('الهدف غير صالح');
          player.character.onceAbilityUsed = true;
          target.tongueTiedRounds = Math.max(target.tongueTiedRounds, 1);
          emitEvent(state, 'masouda_tongue', `عقدت مسعودة لسان ${target.name} لدورة`, {
            actorId: player.id,
            targetId: target.id,
          });
          return ok(state, prevEvents);
        }
        case 'nawara': {
          if (player.character.onceAbilityUsed) return fail('استُعملت قدرة نوّارة بالفعل');
          if (!action.targetId || action.targetId === player.id) return fail('اختر لاعباً آخر');
          const target = getPlayer(state, action.targetId);
          if (!target || !target.alive) return fail('الهدف غير صالح');
          player.character.onceAbilityUsed = true;
          while (player.traces.length > 0) {
            const c = player.traces.shift()!;
            c.placedBy = player.id;
            target.traces.push(c);
          }
          emitEvent(state, 'nawara_transfer', `نقلت نوّارة آثارها إلى ${target.name}`, {
            actorId: player.id,
            targetId: target.id,
          });
          queueResilienceIfReached(state, target, player.id, player.id);
          return ok(state, prevEvents);
        }
        case 'saliha': {
          if (player.character.onceAbilityUsed) return fail('استُعملت قدرة صالحة بالفعل');
          if (!action.targetId || !action.secondaryTargetId) return fail('اختر لاعبين');
          const a = getPlayer(state, action.targetId);
          const b = getPlayer(state, action.secondaryTargetId);
          if (!a || !b || a.id === b.id) return fail('اللاعبان غير صالحين');
          player.character.onceAbilityUsed = true;
          const found = hasMirageShadow(a) || hasMirageShadow(b);
          player.lastPrivateInfo = found
            ? `يوجد سراب بين ${a.name} و${b.name}`
            : `لا يوجد سراب بين ${a.name} و${b.name}`;
          emitEvent(state, 'saliha_check', `فحصت صالحة وجود سراب بين لاعبين`, {
            actorId: player.id,
          });
          return ok(state, prevEvents);
        }
        default:
          return fail('هذه الشخصية لا تملك قدرة فعلية في الدور');
      }
    }

    case 'end_turn': {
      if (state.phase !== 'turn') return fail('لا يمكن إنهاء الدور الآن');
      const player = getActivePlayer(state);
      if (player.id !== action.playerId) return fail('ليس دورك');
      if (state.pendingOmranReturn) return fail('يجب إعادة ورقة أولاً');
      advanceTurn(state);
      return ok(state, prevEvents);
    }

    case 'night_vote': {
      if (state.phase !== 'night_vote' || !state.pendingNight) return fail('ليس وقت التصويت الليلي');
      const player = getPlayer(state, action.playerId);
      const target = getPlayer(state, action.targetId);
      if (!player || !player.alive || !target || !target.alive) return fail('تصويت غير صالح');
      state.pendingNight.votes[player.id] = target.id;
      return ok(state, prevEvents);
    }

    case 'night_finalize_votes': {
      if (state.phase !== 'night_vote' || !state.pendingNight) return fail('ليس وقت إنهاء التصويت الليلي');
      const night = state.pendingNight;
      const tally = new Map<string, number>();

      // ONLY mirage players' votes count!
      for (const [voterId, targetId] of Object.entries(night.votes)) {
        const voter = getPlayer(state, voterId);
        if (!voter || !voter.alive || !hasMirageShadow(voter)) continue;
        tally.set(targetId, (tally.get(targetId) ?? 0) + 1);
      }

      let maxVotes = 0;
      const leaders: string[] = [];
      for (const [targetId, count] of tally.entries()) {
        if (count > maxVotes) {
          maxVotes = count;
          leaders.length = 0;
          leaders.push(targetId);
        } else if (count === maxVotes) {
          leaders.push(targetId);
        }
      }

      if (leaders.length === 1) {
        night.victimId = leaders[0];
      } else if (leaders.length > 1) {
        const idx = nextIntInclusive(state.rng, 0, leaders.length - 1);
        night.victimId = leaders[idx];
      } else {
        night.victimId = undefined;
      }

      night.guideTimerMs = NIGHT_GUIDE_MS;
      state.phase = 'night_guide';
      emitEvent(state, 'night_votes_finalized', 'انتهى تصويت السراب — دور الدليل');
      return ok(state, prevEvents);
    }

    case 'night_guide_protect': {
      if (state.phase !== 'night_guide' || !state.pendingNight) return fail('ليس وقت الدليل');
      const guide = getPlayer(state, action.playerId);
      const target = getPlayer(state, action.targetId);
      if (!guide || !guide.alive || !isGuidePlayer(guide)) return fail('أنت لست الدليل');
      if (!target || !target.alive || target.id === guide.id) return fail('الدليل يحمي غيره فقط');
      state.pendingNight.protectedPlayerId = target.id;
      return ok(state, prevEvents);
    }

    case 'night_wanis_protect': {
      if (state.phase !== 'night_guide' || !state.pendingNight) return fail('ليس وقت الحماية الليلية');
      const wanis = getPlayer(state, action.playerId);
      if (!wanis || !wanis.alive || wanis.character.defId !== 'wanis') return fail('أنت لست ونيس');
      if (isShackled(wanis)) return fail('قدرة ونيس معطلة بالقيد');
      if (wanis.character.onceAbilityUsed) return fail('استعمل ونيس حمايته بالفعل');
      wanis.character.onceAbilityUsed = true;
      state.pendingNight.wanisSelfProtectedPlayerId = wanis.id;
      return ok(state, prevEvents);
    }

    case 'night_finalize_protection': {
      if (state.phase !== 'night_guide' || !state.pendingNight) return fail('ليس وقت إنهاء الحماية');
      state.pendingNight.riskTimerMs = NIGHT_RISK_MS;
      state.phase = 'night_risk';
      emitEvent(state, 'night_protection_finalized', 'انتهت مهلة الحماية — قرار الكشف أو المخاطرة');
      return ok(state, prevEvents);
    }

    case 'night_risk_decision': {
      if (state.phase !== 'night_risk' || !state.pendingNight) return fail('ليس وقت قرار المخاطرة');
      const night = state.pendingNight;
      const player = getPlayer(state, action.playerId);
      if (!player || !player.alive) return fail('اللاعب غير حي');
      if (player.id === night.protectedPlayerId || player.id === night.wanisSelfProtectedPlayerId) {
        return fail('اللاعب محمي بالفعل');
      }

      if (action.decision === 'reveal') {
        // Saliha con: cannot protect herself by revealing a shadow on the first night.
        if (player.character.defId === 'saliha' && !isShackled(player) && night.nightNumber === 1) {
          return fail('صالحة لا تتحصّن بكشف ظل بأول ليلة');
        }
        const shadow = player.shadows.find((s) => s.id === action.shadowId && !s.revealed);
        if (!shadow) return fail('اختر ظلاً مخفياً صالحاً');
        night.riskDecisions[player.id] = 'reveal';
        night.revealedByPlayerId[player.id] = shadow.id;
      } else {
        night.riskDecisions[player.id] = 'risk';
      }
      return ok(state, prevEvents);
    }

    case 'night_finalize_risk': {
      if (state.phase !== 'night_risk' || !state.pendingNight) return fail('ليس وقت إنهاء الليل');
      const night = state.pendingNight;

      // First process shadow reveals made for night immunity.
      for (const [playerId, shadowId] of Object.entries(night.revealedByPlayerId)) {
        const p = getPlayer(state, playerId);
        if (p && p.alive) {
          revealShadow(state, p, shadowId, { applySealEffect: false });
        }
        if (isEnded(state)) break;
      }

      // Resolve victim survival: survives if protected OR revealed a shadow.
      if (!isEnded(state) && night.victimId) {
        const victim = getPlayer(state, night.victimId);
        const isProtected =
          night.victimId === night.protectedPlayerId ||
          night.victimId === night.wanisSelfProtectedPlayerId;
        const revealedForSafety = night.riskDecisions[night.victimId] === 'reveal';

        if (victim && victim.alive) {
          if (isProtected || revealedForSafety) {
            emitEvent(state, 'night_victim_saved', `نجا ${victim.name} من ليلة السراب`, {
              targetId: victim.id,
            });
          } else {
            // Unprotected & risked -> eliminated (drags rope partner EVEN if rope partner was protected! Row 3).
            eliminatePlayersWithRope(state, [victim.id], 'night_mirage_attack');
          }
        }
      }

      if (!isEnded(state)) {
        reshuffleAfterNight(state);
        state.activePlayerIndex = night.resumePlayerIndex;
        advanceTurn(state);
      }
      return ok(state, prevEvents);
    }

    case 'reorder_shadows': {
      if (state.phase === 'ended') return fail('اللعبة انتهت');
      const p = getPlayer(state, action.playerId);
      if (!p) return fail('اللاعب غير موجود');
      if (action.shadowIds.length !== p.shadows.length) {
        return fail('عدد الظلال غير مطابق');
      }
      const byId = new Map(p.shadows.map((s) => [s.id, s]));
      const next: ShadowCard[] = [];
      const seen = new Set<string>();
      for (const sid of action.shadowIds) {
        if (seen.has(sid)) return fail('تكرار في معرّف الظل');
        const found = byId.get(sid);
        if (!found) return fail('ظل غير صالح');
        seen.add(sid);
        next.push(found);
      }
      p.shadows = next;
      return ok(state, prevEvents);
    }

    case 'set_disconnected': {
      const p = getPlayer(state, action.playerId);
      if (!p) return fail('اللاعب غير موجود');
      p.disconnected = action.disconnected;
      if (action.disconnected) {
        p.disconnectTimerMs = DISCONNECT_TIMEOUT_MS;
      }
      return ok(state, prevEvents);
    }

    case 'tick_timers': {
      if (action.deltaMs <= 0 || state.phase === 'ended') return ok(state, prevEvents);

      // Ruling row 13: Disconnected player auto-draws after 2 minutes timeout.
      if (state.phase === 'turn') {
        const active = getActivePlayer(state);
        if (active.disconnected) {
          active.disconnectTimerMs = Math.max(0, active.disconnectTimerMs - action.deltaMs);
          if (active.disconnectTimerMs === 0) {
            emitEvent(state, 'disconnect_auto_draw', `انقطع ${active.name} دقيقتين — سحب النظام عنه`, {
              actorId: active.id,
            });
            active.disconnectTimerMs = DISCONNECT_TIMEOUT_MS;
            return applyAction(state, { type: 'draw_two', playerId: active.id });
          }
        }
      } else if (state.phase === 'response_window') {
        state.responseTimerMs = Math.max(0, state.responseTimerMs - action.deltaMs);
        if (state.responseTimerMs === 0) {
          return applyAction(state, { type: 'resolve_response_window' });
        }
      } else if (state.phase === 'resilience_window' && state.pendingResilience) {
        state.pendingResilience.yellowWindowMs = Math.max(
          0,
          state.pendingResilience.yellowWindowMs - action.deltaMs,
        );
        if (state.pendingResilience.yellowWindowMs === 0) {
          return applyAction(state, { type: 'resolve_resilience_yellow' });
        }
      } else if (state.phase === 'night_vote' && state.pendingNight) {
        state.pendingNight.voteTimerMs = Math.max(0, state.pendingNight.voteTimerMs - action.deltaMs);
        if (state.pendingNight.voteTimerMs === 0) {
          return applyAction(state, { type: 'night_finalize_votes' });
        }
      } else if (state.phase === 'night_guide' && state.pendingNight) {
        state.pendingNight.guideTimerMs = Math.max(0, state.pendingNight.guideTimerMs - action.deltaMs);
        if (state.pendingNight.guideTimerMs === 0) {
          return applyAction(state, { type: 'night_finalize_protection' });
        }
      } else if (state.phase === 'night_risk' && state.pendingNight) {
        state.pendingNight.riskTimerMs = Math.max(0, state.pendingNight.riskTimerMs - action.deltaMs);
        if (state.pendingNight.riskTimerMs === 0) {
          return applyAction(state, { type: 'night_finalize_risk' });
        }
      }
      return ok(state, prevEvents);
    }
  }
}

/**
 * Returns the strict fog-of-war view for a single player.
 * Never leaks other players' hands, unrevealed shadows, deck order, or secret votes.
 */
export function getPlayerView(state: GameState, viewerId: string): PlayerView {
  const viewer = getPlayer(state, viewerId);
  if (!viewer) {
    throw new Error(`Viewer not found: ${viewerId}`);
  }
  const viewerIsMirage = hasMirageShadow(viewer);
  const viewerIsTracker = isTrackerPlayer(viewer);

  const players: PlayerPublicView[] = state.players.map((p) => {
    const isSelf = p.id === viewerId;
    const charDef = getCharacterDef(p.character.defId);
    const shadows: PlayerShadowView[] = p.shadows.map((s) => {
      if (s.revealed || isSelf) {
        return {
          id: s.id,
          revealed: s.revealed,
          kind: s.kind,
          ...(s.seal ? { seal: s.seal } : {}),
        };
      }
      const known = viewer.knownShadows[s.id];
      if (known) {
        return {
          id: s.id,
          revealed: false,
          kind: known.kind,
          ...(known.seal ? { seal: known.seal } : {}),
        };
      }
      return { id: s.id, revealed: false };
    });
    return {
      id: p.id,
      name: p.name,
      seat: p.seat,
      alive: p.alive,
      disconnected: p.disconnected,
      characterId: p.character.defId,
      characterName: charDef.name,
      resilience: getResilience(p),
      onceAbilityUsed: p.character.onceAbilityUsed,
      shadows,
      handCount: p.hand.length,
      ...(isSelf ? { hand: p.hand.map((c) => ({ ...c })) } : {}),
      traces: p.traces.map((c) => ({ ...c })),
      traceTotal: getTraceTotal(p),
      blueCards: p.blueCards.map((c) => ({ ...c })),
      dinars: p.dinars,
      skipNextTurn: p.skipNextTurn,
      tongueTiedRounds: p.tongueTiedRounds,
      hasBone: p.hasBone,
      hasShield: p.hasShield,
      ...(viewerIsMirage && hasMirageShadow(p) ? { isMirageAlly: true } : {}),
    };
  });

  // Shared yellow window info is visible to ALL players so no one leaks yellow cards.
  const night = state.pendingNight
    ? {
        nightNumber: state.pendingNight.nightNumber,
        voteTimerMs: state.pendingNight.voteTimerMs,
        guideTimerMs: state.pendingNight.guideTimerMs,
        riskTimerMs: state.pendingNight.riskTimerMs,
        // Only Tracker and Mirage allies can see Mirage votes during night_vote.
        ...(state.phase === 'night_vote' && (viewerIsTracker || viewerIsMirage)
          ? {
              mirageVotes: Object.fromEntries(
                Object.entries(state.pendingNight.votes).filter(([vid]) => {
                  const vp = getPlayer(state, vid);
                  return Boolean(vp && hasMirageShadow(vp));
                }),
              ),
            }
          : {}),
        ...(state.phase !== 'night_vote' && state.pendingNight.victimId
          ? { victimId: state.pendingNight.victimId }
          : {}),
      }
    : undefined;

  return {
    viewerId,
    phase: state.phase,
    turn: state.turn,
    activePlayerId: getActivePlayer(state).id,
    deckCount: state.deck.length,
    burnCount: state.burn.length,
    removedCount: state.removed.length,
    players,
    ropeLink: state.ropeLink ? [state.ropeLink[0], state.ropeLink[1]] : null,
    stackDepth: state.stack.length,
    hasPendingResponse: state.phase === 'response_window',
    hasPendingResilience: state.phase === 'resilience_window' || state.phase === 'resilience_choose_shadow',
    ...(state.pendingResilience
      ? {
          resilienceYellowWindowMs: state.pendingResilience.yellowWindowMs,
          resilienceChooserId: state.pendingResilience.chooserId,
          resilienceTargetId: state.pendingResilience.targetId,
        }
      : {}),
    ...(night ? { night } : {}),
    ...(state.winner ? { winner: state.winner } : {}),
    ...(state.winReason ? { winReason: state.winReason } : {}),
    ...(viewer.lastPrivateInfo ? { lastPrivateInfo: viewer.lastPrivateInfo } : {}),
    selfTurn: {
      drewThisTurn: viewer.drewThisTurn,
      playedCardThisTurn: viewer.playedCardThisTurn,
      tracesPlayedThisTurn: viewer.tracesPlayedThisTurn,
      usedDinarPeekThisTurn: viewer.usedDinarPeekThisTurn,
    },
    events: state.events.slice(-20),
  };
}

export { getCharacterDef, hasBlueCard };
