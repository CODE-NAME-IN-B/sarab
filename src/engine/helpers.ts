import { getCharacterDef } from './data';
import { shuffle } from './rng';
import type {
  CardInstance,
  GameEvent,
  GamePhase,
  GameState,
  PendingResilience,
  PlayerState,
  SealKind,
  ShadowCard,
} from './types';

export const MAX_STACK_DEPTH = 100;
export const DISCONNECT_TIMEOUT_MS = 120_000;
export const YELLOW_WINDOW_MS = 5_000;
export const NIGHT_VOTE_MS = 15_000;
export const NIGHT_GUIDE_MS = 10_000;
export const NIGHT_RISK_MS = 30_000;

export function getPlayer(state: GameState, playerId: string): PlayerState | undefined {
  return state.players.find((p) => p.id === playerId);
}

export function getPlayerOrThrow(state: GameState, playerId: string): PlayerState {
  const player = getPlayer(state, playerId);
  if (!player) {
    throw new Error(`Player not found: ${playerId}`);
  }
  return player;
}

export function getActivePlayer(state: GameState): PlayerState {
  const p = state.players[state.activePlayerIndex];
  if (!p) {
    throw new Error(`Invalid activePlayerIndex: ${state.activePlayerIndex}`);
  }
  return p;
}

export function getResilience(player: PlayerState): number {
  return getCharacterDef(player.character.defId).resilience;
}

export function getTraceTotal(player: PlayerState): number {
  let sum = 0;
  for (const card of player.traces) {
    sum += card.effectiveTraceValue ?? card.value ?? 0;
  }
  return sum;
}

export function hasBlueCard(player: PlayerState, blueKind: 'rope' | 'tongue' | 'shackle'): boolean {
  return player.blueCards.some((c) => c.defId === blueKind);
}

export function isShackled(player: PlayerState): boolean {
  return hasBlueCard(player, 'shackle');
}

export function isCharacterAbilityActive(state: GameState, player: PlayerState): boolean {
  if (isShackled(player)) return false;
  if (player.character.defId === 'aisha' && state.anyShadowRevealed) return false;
  return true;
}

/** Returns true if the player currently owns any mirage shadow card (revealed or unrevealed). */
export function hasMirageShadow(player: PlayerState): boolean {
  return player.shadows.some((s) => s.kind === 'mirage');
}

/** Returns true if the player currently owns any unrevealed mirage shadow. */
export function hasUnrevealedMirageShadow(player: PlayerState): boolean {
  return player.shadows.some((s) => s.kind === 'mirage' && !s.revealed);
}

/** Returns true if the player is a Guide (owns a guide shadow card). */
export function isGuidePlayer(player: PlayerState): boolean {
  return player.shadows.some((s) => s.kind === 'guide');
}

/** Returns true if the player is a Tracker (owns a tracker shadow card). */
export function isTrackerPlayer(player: PlayerState): boolean {
  return player.shadows.some((s) => s.kind === 'tracker');
}

export function canEraseTracesOf(target: PlayerState): boolean {
  // Ruling row 9: Shackle on Wanis makes his traces erasable.
  if (target.character.defId === 'wanis' && !isShackled(target)) {
    return false;
  }
  return true;
}

export function addDinars(player: PlayerState, amount: number): number {
  if (amount <= 0) return 0;
  if (player.character.defId === 'darwish') {
    player.dinars = 0;
    return 0;
  }
  const before = player.dinars;
  if (player.character.defId === 'zainab') {
    player.dinars = Math.min(3, player.dinars + amount);
  } else {
    player.dinars += amount;
  }
  return player.dinars - before;
}

export function emitEvent(
  state: GameState,
  type: string,
  publicMessage: string,
  opts?: { actorId?: string; targetId?: string; meta?: Record<string, unknown> },
): GameEvent {
  const event: GameEvent = {
    seq: state.nextEventSeq++,
    turn: state.turn,
    type,
    publicMessage,
    ...(opts?.actorId !== undefined ? { actorId: opts.actorId } : {}),
    ...(opts?.targetId !== undefined ? { targetId: opts.targetId } : {}),
    ...(opts?.meta !== undefined ? { meta: opts.meta } : {}),
  };
  state.events.push(event);
  return event;
}

/** Removes a card instance by id from a zone array and returns it. Throws if missing. */
export function removeCardById(zone: CardInstance[], instanceId: string, zoneName: string): CardInstance {
  const idx = zone.findIndex((c) => c.instanceId === instanceId);
  if (idx === -1) {
    throw new Error(`Card ${instanceId} not found in zone ${zoneName}`);
  }
  const [card] = zone.splice(idx, 1);
  return card as CardInstance;
}

/** Recomputes the single rope link: active only when two DIFFERENT alive players hold rope cards. */
export function recomputeRopeLink(state: GameState): void {
  const holders = state.players.filter((p) => p.alive && hasBlueCard(p, 'rope'));
  if (holders.length === 2) {
    const first = holders[0] as PlayerState;
    const second = holders[1] as PlayerState;
    state.ropeLink = [first.id, second.id];
  } else {
    state.ropeLink = null;
  }
}

/** Counts every card instance across all zones and asserts uniqueness and conservation. */
export function assertCardInvariants(state: GameState): void {
  const seen = new Set<string>();
  const record = (card: CardInstance, zone: string): void => {
    if (seen.has(card.instanceId)) {
      throw new Error(`Card duplication detected for ${card.instanceId} in ${zone}`);
    }
    seen.add(card.instanceId);
  };

  for (const c of state.deck) record(c, 'deck');
  for (const c of state.burn) record(c, 'burn');
  for (const c of state.removed) record(c, 'removed');
  for (const c of state.limbo) record(c, 'limbo');

  for (const p of state.players) {
    for (const c of p.hand) record(c, `hand:${p.id}`);
    for (const c of p.traces) record(c, `traces:${p.id}`);
    for (const c of p.blueCards) record(c, `blue:${p.id}`);
  }

  if (seen.size !== state.expectedTotalCards) {
    throw new Error(
      `Card conservation violated: found ${seen.size}, expected ${state.expectedTotalCards}`,
    );
  }
}

export function clearTraceMetadata(card: CardInstance): CardInstance {
  delete card.effectiveTraceValue;
  delete card.placedBy;
  return card;
}

export function burnCard(state: GameState, card: CardInstance): void {
  clearTraceMetadata(card);
  state.burn.push(card);
}

export function removeCardFromGame(state: GameState, card: CardInstance): void {
  clearTraceMetadata(card);
  state.removed.push(card);
}

export function burnTracesOf(state: GameState, player: PlayerState): number {
  const count = player.traces.length;
  while (player.traces.length > 0) {
    const c = player.traces.pop() as CardInstance;
    burnCard(state, c);
  }
  return count;
}

/** Returns true if ALL mirage shadows in the entire game are revealed. */
export function allMirageShadowsRevealed(state: GameState): boolean {
  let mirageCount = 0;
  for (const p of state.players) {
    for (const s of p.shadows) {
      if (s.kind === 'mirage') {
        mirageCount++;
        if (!s.revealed) return false;
      }
    }
  }
  return mirageCount > 0;
}

export function checkWinConditions(
  state: GameState,
  recentBatchEliminations?: PlayerState[],
): boolean {
  if (state.phase === 'ended') return true;

  // Ruling row 2: All mirage shadows revealed -> Caravan wins immediately, no revival after.
  if (allMirageShadowsRevealed(state)) {
    state.phase = 'ended';
    state.winner = 'caravan';
    state.winReason = 'all_mirage_revealed';
    emitEvent(state, 'game_ended', 'كُشفت كل ظلال السراب — تفوز القافلة!');
    return true;
  }

  // Ruling row 1: Last human and last mirage linked & eliminated together -> Caravan wins.
  if (recentBatchEliminations && recentBatchEliminations.length >= 2) {
    const aliveHumans = state.players.filter((p) => p.alive && !hasMirageShadow(p));
    const aliveMirages = state.players.filter((p) => p.alive && hasMirageShadow(p));
    const batchHadHuman = recentBatchEliminations.some((p) => !hasMirageShadow(p));
    const batchHadMirage = recentBatchEliminations.some((p) => hasMirageShadow(p));
    if (aliveHumans.length === 0 && aliveMirages.length === 0 && batchHadHuman && batchHadMirage) {
      state.phase = 'ended';
      state.winner = 'caravan';
      state.winReason = 'mutual_rope_elimination';
      emitEvent(state, 'game_ended', 'خرج آخر بشري وآخر سراب مربوطين — تفوز القافلة!');
      return true;
    }
  }

  const aliveHumans = state.players.filter((p) => p.alive && !hasMirageShadow(p));
  if (aliveHumans.length === 0) {
    state.phase = 'ended';
    state.winner = 'mirage';
    state.winReason = 'no_humans_left';
    emitEvent(state, 'game_ended', 'لم يبقَ بشري حي — يفوز السراب!');
    return true;
  }

  return false;
}

export function queueResilienceIfReached(
  state: GameState,
  target: PlayerState,
  chooserId: string,
  lastTraceActorId?: string,
  opts?: { triggeredBySwap?: boolean; reflected?: boolean; resumePhase?: GamePhase },
): boolean {
  if (!target.alive || state.phase === 'ended') return false;
  const total = getTraceTotal(target);
  const res = getResilience(target);
  if (total < res) return false;

  const hasUnrevealed = target.shadows.some((s) => !s.revealed);
  if (!hasUnrevealed) {
    eliminatePlayersWithRope(state, [target.id], 'all_shadows_revealed');
    return true;
  }

  const alreadyPending =
    state.pendingResilience?.targetId === target.id ||
    state.resilienceQueue.some((r) => r.targetId === target.id);
  if (alreadyPending) return false;

  const entry: PendingResilience = {
    targetId: target.id,
    chooserId,
    ...(lastTraceActorId !== undefined ? { lastTraceActorId } : {}),
    ...(opts?.triggeredBySwap !== undefined ? { triggeredBySwap: opts.triggeredBySwap } : {}),
    ...(opts?.reflected !== undefined ? { reflected: opts.reflected } : {}),
    yellowWindowMs: YELLOW_WINDOW_MS,
    passedPlayerIds: [],
    resumePhase: opts?.resumePhase ?? 'turn',
  };

  if (!state.pendingResilience) {
    state.pendingResilience = entry;
    state.phase = 'resilience_window';
  } else {
    state.resilienceQueue.push(entry);
  }

  emitEvent(state, 'resilience_reached', `اكتمل ثبات ${target.name} (${total}/${res})`, {
    actorId: chooserId,
    targetId: target.id,
  });
  return true;
}

export function activateNextResilience(state: GameState, fallbackPhase: GamePhase = 'turn'): void {
  if (state.phase === 'ended') return;
  if (state.pendingResilience) {
    state.phase = 'resilience_window';
    return;
  }
  const next = state.resilienceQueue.shift();
  if (next) {
    state.pendingResilience = next;
    state.phase = 'resilience_window';
  } else {
    state.phase = fallbackPhase;
  }
}

/** Handles Zainab's passive: when someone exits, Zainab (if alive & unshackled) takes 1 card from their hand. */
function triggerZainabTakeCard(state: GameState, exited: PlayerState): void {
  if (exited.hand.length === 0) return;
  const zainab = state.players.find(
    (p) =>
      p.alive &&
      p.id !== exited.id &&
      p.character.defId === 'zainab' &&
      isCharacterAbilityActive(state, p),
  );
  if (!zainab) return;
  const stolen = exited.hand.shift() as CardInstance;
  zainab.hand.push(stolen);
  emitEvent(state, 'zainab_took_card', `أخذت ${zainab.name} ورقة من يد ${exited.name} عند خروجه`, {
    actorId: zainab.id,
    targetId: exited.id,
  });
}

/**
 * Eliminates the given player IDs AND follows the active rope link unconditionally
 * (even if the rope partner is protected at night — Ruling row 3).
 * Evaluates win conditions AFTER the entire batch exits (Ruling row 1).
 */
export function eliminatePlayersWithRope(
  state: GameState,
  initialIds: string[],
  reason: string,
): PlayerState[] {
  if (state.phase === 'ended') return [];
  const toEliminate = new Set<string>();
  const queue = [...initialIds];

  while (queue.length > 0) {
    const id = queue.shift() as string;
    if (toEliminate.has(id)) continue;
    const p = getPlayer(state, id);
    if (!p || !p.alive) continue;
    toEliminate.add(id);

    if (state.ropeLink) {
      const [a, b] = state.ropeLink;
      if (a === id && !toEliminate.has(b)) queue.push(b);
      if (b === id && !toEliminate.has(a)) queue.push(a);
    }
  }

  const batch: PlayerState[] = [];
  for (const id of toEliminate) {
    const p = getPlayerOrThrow(state, id);
    p.alive = false;
    p.eliminatedWithMirage = hasMirageShadow(p);
    p.eliminatedTurn = state.turn;
    batch.push(p);

    // Zainab takes 1 card before remaining hand is burned.
    triggerZainabTakeCard(state, p);

    // Burn hand, traces, and blue cards of eliminated player.
    while (p.hand.length > 0) burnCard(state, p.hand.pop() as CardInstance);
    burnTracesOf(state, p);
    while (p.blueCards.length > 0) burnCard(state, p.blueCards.pop() as CardInstance);

    // Cancel any pending resilience on this eliminated player.
    if (state.pendingResilience?.targetId === p.id) {
      state.pendingResilience = undefined;
    }
    state.resilienceQueue = state.resilienceQueue.filter((r) => r.targetId !== p.id);

    emitEvent(state, 'player_eliminated', `خرج ${p.name} من القافلة`, {
      targetId: p.id,
      meta: { reason, hadMirage: p.eliminatedWithMirage },
    });
  }

  if (batch.length > 0) {
    recomputeRopeLink(state);
    // If bone holder exited, transfer bone to next alive player.
    if (state.boneHolderId && toEliminate.has(state.boneHolderId)) {
      const oldHolder = getPlayer(state, state.boneHolderId);
      if (oldHolder) oldHolder.hasBone = false;
      const nextAlive = state.players.find((p) => p.alive);
      if (nextAlive) {
        nextAlive.hasBone = true;
        state.boneHolderId = nextAlive.id;
      } else {
        state.boneHolderId = null;
      }
    }
    checkWinConditions(state, batch);
  }

  return batch;
}

export function drawSingleCard(state: GameState, player: PlayerState): CardInstance | null {
  if (state.deck.length === 0) return null;
  const card = state.deck.pop() as CardInstance;
  if (card.type === 'black') {
    state.limbo.push(card);
    if (card.defId === 'night') {
      emitEvent(state, 'night_card_drawn', `سحب ${player.name} ورقة ليلة السراب!`, {
        actorId: player.id,
      });
      removeCardById(state.limbo, card.instanceId, 'limbo');
      burnCard(state, card);
      triggerNightPhase(state, player.id);
      return card;
    }
    if (card.defId === 'qibli') {
      emitEvent(state, 'qibli_card_drawn', `سحب ${player.name} هبّة القبلي!`, {
        actorId: player.id,
      });
      removeCardById(state.limbo, card.instanceId, 'limbo');
      burnCard(state, card);
      executeQibli(state, player.id);
      return card;
    }
  }
  player.hand.push(card);
  return card;
}

export function drawCards(state: GameState, player: PlayerState, count: number): CardInstance[] {
  const drawn: CardInstance[] = [];
  for (let i = 0; i < count; i++) {
    if (state.phase === 'ended' || state.phase === 'night_vote') break;
    const card = drawSingleCard(state, player);
    if (!card) break;
    drawn.push(card);
  }
  return drawn;
}

function applySeal(
  state: GameState,
  seal: SealKind,
  victim: PlayerState,
  lastTraceActorId?: string,
): void {
  // Darwish pro: immune to seals.
  if (victim.character.defId === 'darwish' && !isShackled(victim)) {
    emitEvent(state, 'seal_ignored', `الدرويش لا تنطبق عليه أحكام القصاص`, {
      targetId: victim.id,
      meta: { seal },
    });
    return;
  }

  switch (seal) {
    case 'ash': {
      // Ruling row 12: Ash seal with empty burn pile -> nothing.
      if (state.burn.length === 0) {
        emitEvent(state, 'seal_ash_empty', `ختم الرماد على ${victim.name} والمحروقات فارغة — لا شيء`, {
          targetId: victim.id,
        });
        return;
      }
      const taken = state.burn.pop() as CardInstance;
      victim.hand.push(taken);
      emitEvent(state, 'seal_ash', `ختم الرماد: أخذ ${victim.name} ورقة من المحروقات`, {
        targetId: victim.id,
      });
      return;
    }
    case 'mask': {
      if (!lastTraceActorId || lastTraceActorId === victim.id) return;
      const other = getPlayer(state, lastTraceActorId);
      if (!other || !other.alive) return;
      swapCharacters(state, victim, other, victim.id);
      emitEvent(state, 'seal_mask', `ختم القناع: تبادل ${victim.name} و${other.name} الشخصيتين`, {
        actorId: victim.id,
        targetId: other.id,
      });
      return;
    }
    case 'eye': {
      if (!lastTraceActorId) return;
      const other = getPlayer(state, lastTraceActorId);
      if (!other || !other.alive) return;
      const unrevealed = other.shadows.find((s) => !s.revealed);
      if (unrevealed) {
        emitEvent(state, 'seal_eye', `ختم العين: ينكشف ظل لـ ${other.name}`, {
          actorId: victim.id,
          targetId: other.id,
        });
        revealShadow(state, other, unrevealed.id, { applySealEffect: false });
      }
      return;
    }
    case 'hand': {
      if (!lastTraceActorId) return;
      const other = getPlayer(state, lastTraceActorId);
      if (!other || !other.alive || other.hand.length === 0) return;
      // Bashir pro: hand cannot be stolen or moved.
      if (other.character.defId === 'bashir' && !isShackled(other)) {
        emitEvent(state, 'seal_hand_blocked', `بشير لا تُسرق يده`, {
          actorId: victim.id,
          targetId: other.id,
        });
        return;
      }
      const stolen = other.hand.pop() as CardInstance;
      victim.hand.push(stolen);
      emitEvent(state, 'seal_hand', `ختم اليد: أخذ ${victim.name} ورقة من يد ${other.name}`, {
        actorId: victim.id,
        targetId: other.id,
      });
      // Taher con: anyone who steals from Taher draws 1 extra card.
      if (other.character.defId === 'taher' && !isShackled(other)) {
        drawSingleCard(state, victim);
      }
      return;
    }
  }
}

/**
 * Reveals a specific shadow card on a player.
 * Triggers immediate Caravan victory if all mirage shadows are revealed (Ruling row 2),
 * disables Aisha's ability, applies seal (unless disabled), and eliminates if all 6 revealed.
 */
export function revealShadow(
  state: GameState,
  target: PlayerState,
  shadowId: string,
  opts?: { applySealEffect?: boolean; lastTraceActorId?: string; checkElimination?: boolean },
): ShadowCard | null {
  if (state.phase === 'ended') return null;
  const shadow = target.shadows.find((s) => s.id === shadowId);
  if (!shadow || shadow.revealed) return null;

  shadow.revealed = true;
  shadow.revealedAtTurn = state.turn;
  state.anyShadowRevealed = true;

  emitEvent(state, 'shadow_revealed', `كُشف ظل لـ ${target.name} (${shadow.kind})`, {
    targetId: target.id,
    meta: { shadowId: shadow.id, kind: shadow.kind, ...(shadow.seal ? { seal: shadow.seal } : {}) },
  });

  // Check immediate win (Row 2: all mirage shadows revealed -> Caravan wins, no revival).
  if (checkWinConditions(state)) {
    return shadow;
  }

  // Apply seal if this is a human shadow with a seal and requested.
  if ((opts?.applySealEffect ?? true) && shadow.seal) {
    applySeal(state, shadow.seal, target, opts?.lastTraceActorId);
  }

  // Eliminate if all 6 shadows are now revealed.
  if ((opts?.checkElimination ?? true) && target.alive && target.shadows.every((s) => s.revealed)) {
    eliminatePlayersWithRope(state, [target.id], 'all_shadows_revealed');
  }

  return shadow;
}

/**
 * Swaps characters between two players, preserving `onceAbilityUsed` on each character (Row 8).
 * Immediately checks if either player now has traces >= resilience; swapper chooses shadow (Row 7).
 */
export function swapCharacters(
  state: GameState,
  a: PlayerState,
  b: PlayerState,
  swapActorId: string,
): void {
  const temp = a.character;
  a.character = b.character;
  b.character = temp;

  // Enforce Darwish dinar rule immediately after swap.
  if (a.character.defId === 'darwish') a.dinars = 0;
  if (b.character.defId === 'darwish') b.dinars = 0;
  // Enforce Zainab cap immediately after swap.
  if (a.character.defId === 'zainab') a.dinars = Math.min(3, a.dinars);
  if (b.character.defId === 'zainab') b.dinars = Math.min(3, b.dinars);

  emitEvent(state, 'characters_swapped', `تبادل ${a.name} و${b.name} الشخصيات`, {
    actorId: swapActorId,
    targetId: b.id,
  });

  // Row 7: Immediately trigger resilience if traces >= new resilience; swapper chooses shadow.
  queueResilienceIfReached(state, a, swapActorId, swapActorId, { triggeredBySwap: true });
  queueResilienceIfReached(state, b, swapActorId, swapActorId, { triggeredBySwap: true });
}

/** Executes Qibli simultaneously: reveals one shadow of bone holder, then shifts one shadow left atomically (Row 11). */
export function executeQibli(state: GameState, drawerId: string): void {
  if (state.boneHolderId) {
    const boneHolder = getPlayer(state, state.boneHolderId);
    if (boneHolder && boneHolder.alive) {
      const targetShadow = boneHolder.shadows.find((s) => !s.revealed);
      if (targetShadow) {
        revealShadow(state, boneHolder, targetShadow.id, { lastTraceActorId: drawerId });
      }
    }
  }
  if (state.phase === 'ended') return;

  const alivePlayers = state.players.filter((p) => p.alive).sort((a, b) => a.seat - b.seat);
  if (alivePlayers.length < 2) return;

  // Snapshot all outgoing shadows in one instant BEFORE any insertion.
  const outgoing: ShadowCard[] = alivePlayers.map((p) => {
    const unrevIdx = p.shadows.findIndex((s) => !s.revealed);
    const idx = unrevIdx !== -1 ? unrevIdx : 0;
    const [removed] = p.shadows.splice(idx, 1);
    return removed as ShadowCard;
  });

  // Insert each outgoing shadow into the player to the left (next seat clockwise).
  for (let i = 0; i < alivePlayers.length; i++) {
    const receiver = alivePlayers[(i + 1) % alivePlayers.length] as PlayerState;
    const received = outgoing[i] as ShadowCard;
    receiver.shadows.push(received);
  }

  // Clear stale private shadow knowledge for shifted shadow IDs (now owned by someone else).
  const shiftedIds = new Set(outgoing.map((s) => s.id));
  for (const p of state.players) {
    for (const sid of shiftedIds) {
      delete p.knownShadows[sid];
    }
  }

  emitEvent(state, 'qibli_resolved', 'هبّة القبلي: انتقل ظل واحد من كل لاعب لمن على يساره في لحظة واحدة', {
    actorId: drawerId,
  });

  checkWinConditions(state);
}

export function triggerNightPhase(state: GameState, triggeredBy: string): void {
  if (state.phase === 'ended') return;
  const nightNumber = (state.pendingNight?.nightNumber ?? 0) + 1;
  state.pendingNight = {
    nightNumber,
    votes: {},
    voteTimerMs: NIGHT_VOTE_MS,
    guideTimerMs: NIGHT_GUIDE_MS,
    riskTimerMs: NIGHT_RISK_MS,
    riskDecisions: {},
    revealedByPlayerId: {},
    triggeredBy,
    resumePlayerIndex: state.activePlayerIndex,
  };
  state.phase = 'night_vote';
  emitEvent(state, 'night_started', 'بدأت ليلة السراب — الأصوات مكتومة');
}

/** Collects burn pile + remaining deck, shuffles with seeded Fisher-Yates, puts night card at bottom. */
export function reshuffleAfterNight(state: GameState): void {
  const combined: CardInstance[] = [...state.deck, ...state.burn];
  state.deck = [];
  state.burn = [];

  const nightIdx = combined.findIndex((c) => c.defId === 'night');
  let nightCard: CardInstance | undefined;
  if (nightIdx !== -1) {
    const [removed] = combined.splice(nightIdx, 1);
    nightCard = removed;
  }

  shuffle(combined, state.rng);
  // Night card goes at the bottom of the deck (index 0 because pop() draws from end).
  if (nightCard) {
    state.deck = [nightCard, ...combined];
  } else {
    state.deck = combined;
  }

  emitEvent(state, 'deck_reshuffled', 'أُعيد خلط المحروقات مع كومة السحب ووُضعت ليلة السراب أسفلها');
}

export function advanceTurn(state: GameState): void {
  if (state.phase === 'ended') return;
  const n = state.players.length;
  let nextIdx = (state.activePlayerIndex + 1) % n;

  for (let steps = 0; steps < n; steps++) {
    const candidate = state.players[nextIdx] as PlayerState;
    if (!candidate.alive) {
      nextIdx = (nextIdx + 1) % n;
      continue;
    }
    if (candidate.skipNextTurn) {
      candidate.skipNextTurn = false;
      emitEvent(state, 'turn_skipped', `تخطّى ${candidate.name} دوره بسبب قيلولة`, {
        targetId: candidate.id,
      });
      nextIdx = (nextIdx + 1) % n;
      continue;
    }
    break;
  }

  state.activePlayerIndex = nextIdx;
  state.turn++;
  const active = getActivePlayer(state);
  active.tracesPlayedThisTurn = 0;
  active.drewThisTurn = false;
  active.playedCardThisTurn = false;
  active.usedDinarPeekThisTurn = false;
  if (active.tongueTiedRounds > 0) {
    active.tongueTiedRounds--;
  }
  state.phase = 'turn';
  emitEvent(state, 'turn_started', `بدأ دور ${active.name}`, { actorId: active.id });
}
