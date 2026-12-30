import { describe, expect, it } from 'vitest';
import {
  DISCONNECT_TIMEOUT_MS,
  MAX_STACK_DEPTH,
  NIGHT_GUIDE_MS,
  NIGHT_RISK_MS,
  NIGHT_VOTE_MS,
  YELLOW_WINDOW_MS,
  applyAction,
  assertCardInvariants,
  buildDeckInstances,
  createGame,
  createRng,
  eliminatePlayersWithRope,
  executeOps,
  getCharacterDef,
  getPlayerView,
  getResilience,
  getTraceTotal,
  hasMirageShadow,
  hashState,
  nextIntInclusive,
  pushStackEntry,
  resolveFullStack,
  shuffle,
} from '../src/engine/index';
import type { CardDefId, CardInstance, GameState, PlayerState, ShadowKind } from '../src/engine/index';

function makePlayers(count: number): { id: string; name: string }[] {
  return Array.from({ length: count }, (_, i) => ({ id: `p${i + 1}`, name: `لاعب ${i + 1}` }));
}

function makeCard(defId: CardDefId, idSuffix: string): CardInstance {
  const { shuffledPool, nightCard } = buildDeckInstances();
  const sample = defId === 'night' ? nightCard : shuffledPool.find((c) => c.defId === defId)!;
  return { ...sample, instanceId: `test-${defId}-${idSuffix}` };
}

/** Moves an existing card instance by defId from anywhere in state into targetPlayer.hand, keeping conservation = 61. */
function pullCardToHand(state: GameState, target: PlayerState, defId: CardDefId): CardInstance {
  const zones: CardInstance[][] = [
    state.deck,
    state.burn,
    state.removed,
    state.limbo,
    ...state.players.flatMap((p) => [p.hand, p.traces, p.blueCards]),
  ];
  for (const z of zones) {
    const idx = z.findIndex((c) => c.defId === defId);
    if (idx !== -1) {
      const [card] = z.splice(idx, 1);
      target.hand.push(card!);
      return card!;
    }
  }
  throw new Error(`Card defId ${defId} not found in state`);
}

function setShadowKinds(player: PlayerState, kinds: ShadowKind[]): void {
  player.shadows = kinds.map((kind, i) => ({
    id: `${player.id}-s${i + 1}`,
    kind,
    revealed: false,
  }));
}

function startTurn(state: GameState): void {
  const mirage = state.players.find((p) => hasMirageShadow(p))!;
  const res = applyAction(state, { type: 'dawn_place_bone', actorId: mirage.id, targetId: state.players[0]!.id });
  expect(res.ok).toBe(true);
}

describe('Sarab Phase 1 — Setup invariants', () => {
  it.each([
    [4, 1, 0],
    [5, 2, 1],
    [8, 2, 1],
    [9, 3, 1],
    [12, 3, 1],
  ])('sets up %i players with %i mirages, 1 guide, %i tracker, 4 seals, and 61 cards', (n, mirages, trackers) => {
    const state = createGame({ players: makePlayers(n), seed: 100 + n });
    assertCardInvariants(state);
    expect(state.expectedTotalCards).toBe(61);
    expect(state.deck[0]?.defId).toBe('night');

    const allShadows = state.players.flatMap((p) => p.shadows);
    expect(allShadows.length).toBe(n * 6);
    expect(allShadows.filter((s) => s.kind === 'mirage').length).toBe(mirages);
    expect(allShadows.filter((s) => s.kind === 'guide').length).toBe(1);
    expect(allShadows.filter((s) => s.kind === 'tracker').length).toBe(trackers);
    expect(allShadows.filter((s) => s.seal !== undefined).length).toBe(4);
    expect(new Set(allShadows.map((s) => s.seal).filter(Boolean))).toEqual(
      new Set(['ash', 'mask', 'eye', 'hand']),
    );

    const strongCount = state.players.filter((p) => getCharacterDef(p.character.defId).tier === 3).length;
    expect(strongCount).toBeGreaterThanOrEqual(1);
    expect(strongCount).toBeLessThanOrEqual(2);

    for (const p of state.players) {
      const def = getCharacterDef(p.character.defId);
      if (def.id === 'darwish') {
        expect(p.dinars).toBe(0);
      } else if (def.tier === 1) {
        expect(p.dinars).toBe(2);
        expect(p.hand.length).toBe(4);
      } else {
        expect(p.dinars).toBe(1);
        expect(p.hand.length).toBe(3);
      }
    }
  });
});

describe('Sarab Phase 1 — الفصل في الحالات (All 13 Ruling Rows)', () => {
  it('Row 1: last human and last mirage linked by rope exit together and Caravan wins', () => {
    const state = createGame({
      players: makePlayers(4),
      seed: 1,
      characterOverrides: ['salem', 'omran', 'bashir', 'aisha'],
    });
    const [p1, p2, p3, p4] = state.players as [PlayerState, PlayerState, PlayerState, PlayerState];
    setShadowKinds(p1, ['human', 'human', 'human', 'human', 'human', 'human']);
    setShadowKinds(p2, ['mirage', 'human', 'human', 'human', 'human', 'human']);
    setShadowKinds(p3, ['guide', 'human', 'human', 'human', 'human', 'human']);
    setShadowKinds(p4, ['human', 'human', 'human', 'human', 'human', 'human']);
    startTurn(state);

    // Eliminate p3 and p4 first so only p1 (human) and p2 (mirage) remain.
    eliminatePlayersWithRope(state, [p3.id, p4.id], 'test');
    expect(state.phase).toBe('turn');

    // Attach both rope cards to p1 and p2.
    const r1 = pullCardToHand(state, p1, 'rope');
    const r2 = pullCardToHand(state, p2, 'rope');
    p1.hand.splice(p1.hand.indexOf(r1), 1);
    p2.hand.splice(p2.hand.indexOf(r2), 1);
    p1.blueCards.push(r1);
    p2.blueCards.push(r2);
    state.ropeLink = [p1.id, p2.id];

    eliminatePlayersWithRope(state, [p1.id], 'night_mirage_attack');
    expect(p1.alive).toBe(false);
    expect(p2.alive).toBe(false);
    expect(state.phase).toBe('ended');
    expect(state.winner).toBe('caravan');
    expect(state.winReason).toBe('mutual_rope_elimination');
    assertCardInvariants(state);
  });

  it('Row 2: revealing all mirage shadows wins immediately for Caravan and blocks revival', () => {
    const state = createGame({
      players: makePlayers(4),
      seed: 2,
      characterOverrides: ['salem', 'omran', 'bashir', 'aisha'],
    });
    const [p1, p2, p3, p4] = state.players as [PlayerState, PlayerState, PlayerState, PlayerState];
    setShadowKinds(p1, ['human', 'human', 'human', 'human', 'human', 'human']);
    setShadowKinds(p2, ['mirage', 'human', 'human', 'human', 'human', 'human']);
    setShadowKinds(p3, ['guide', 'human', 'human', 'human', 'human', 'human']);
    setShadowKinds(p4, ['human', 'human', 'human', 'human', 'human', 'human']);
    startTurn(state);

    // Eliminate p3 as human so revival would otherwise be possible.
    p3.shadows.forEach((s) => (s.revealed = true));
    eliminatePlayersWithRope(state, [p3.id], 'test');
    p1.dinars = 10;
    const breath = pullCardToHand(state, p1, 'oasis-breath');

    // Place salt-pile-15 on p2 and reveal the single mirage shadow.
    const pile = pullCardToHand(state, p1, 'salt-pile-15');
    expect(applyAction(state, { type: 'play_card', playerId: p1.id, cardInstanceId: pile.instanceId, targetId: p2.id }).ok).toBe(true);
    applyAction(state, { type: 'resolve_response_window' });
    applyAction(state, { type: 'resolve_resilience_yellow' });
    applyAction(state, { type: 'choose_resilience_shadow', playerId: p1.id, shadowId: p2.shadows[0]!.id });

    expect(state.phase).toBe('ended');
    expect(state.winner).toBe('caravan');
    expect(state.winReason).toBe('all_mirage_revealed');

    // Revival is rejected after win.
    const reviveAttempt = applyAction(state, {
      type: 'play_card',
      playerId: p1.id,
      cardInstanceId: breath.instanceId,
      targetId: p3.id,
    });
    expect(reviveAttempt.ok).toBe(false);
    assertCardInvariants(state);
  });

  it('Row 3: rope partner protected by Guide at night still exits when owner exits', () => {
    const state = createGame({
      players: makePlayers(4),
      seed: 3,
      characterOverrides: ['salem', 'omran', 'bashir', 'aisha'],
    });
    const [p1, p2, p3, p4] = state.players as [PlayerState, PlayerState, PlayerState, PlayerState];
    setShadowKinds(p1, ['human', 'human', 'human', 'human', 'human', 'human']);
    setShadowKinds(p2, ['mirage', 'human', 'human', 'human', 'human', 'human']);
    setShadowKinds(p3, ['guide', 'human', 'human', 'human', 'human', 'human']);
    setShadowKinds(p4, ['human', 'human', 'human', 'human', 'human', 'human']);
    startTurn(state);

    // Link p1 and p4 by rope.
    const r1 = pullCardToHand(state, p1, 'rope');
    const r2 = pullCardToHand(state, p4, 'rope');
    p1.hand.splice(p1.hand.indexOf(r1), 1);
    p4.hand.splice(p4.hand.indexOf(r2), 1);
    p1.blueCards.push(r1);
    p4.blueCards.push(r2);
    state.ropeLink = [p1.id, p4.id];

    // Trigger night: mirage p2 votes p1; guide p3 protects p4 (NOT p1); p1 risks.
    state.phase = 'night_vote';
    state.pendingNight = {
      nightNumber: 1,
      votes: {},
      voteTimerMs: NIGHT_VOTE_MS,
      guideTimerMs: NIGHT_GUIDE_MS,
      riskTimerMs: NIGHT_RISK_MS,
      riskDecisions: {},
      revealedByPlayerId: {},
      triggeredBy: 'test',
      resumePlayerIndex: 0,
    };
    applyAction(state, { type: 'night_vote', playerId: p2.id, targetId: p1.id });
    applyAction(state, { type: 'night_finalize_votes' });
    expect(applyAction(state, { type: 'night_guide_protect', playerId: p3.id, targetId: p4.id }).ok).toBe(true);
    applyAction(state, { type: 'night_finalize_protection' });
    applyAction(state, { type: 'night_risk_decision', playerId: p1.id, decision: 'risk' });
    applyAction(state, { type: 'night_finalize_risk' });

    expect(p1.alive).toBe(false);
    expect(p4.alive).toBe(false);
    expect(p2.alive).toBe(true);
    assertCardInvariants(state);
  });

  it('Row 4: burning or moving one rope card breaks the link until two different players hold them', () => {
    const state = createGame({
      players: makePlayers(4),
      seed: 4,
      characterOverrides: ['salem', 'omran', 'bashir', 'aisha'],
    });
    const [p1, p2, p3, p4] = state.players as [PlayerState, PlayerState, PlayerState, PlayerState];
    startTurn(state);

    const r1 = pullCardToHand(state, p1, 'rope');
    const r2 = pullCardToHand(state, p2, 'rope');
    expect(applyAction(state, { type: 'play_card', playerId: p1.id, cardInstanceId: r1.instanceId, targetId: p2.id }).ok).toBe(true);
    applyAction(state, { type: 'resolve_response_window' });
    expect(state.ropeLink).toBeNull();

    // Give second rope directly to p3 -> link activates between p2 and p3.
    p2.hand.splice(p2.hand.indexOf(r2), 1);
    p3.blueCards.push(r2);
    state.ropeLink = [p2.id, p3.id];

    // p1 plays untie to move p3's rope onto p2 (same player now holds both) -> link breaks!
    const untie = pullCardToHand(state, p1, 'untie');
    expect(
      applyAction(state, {
        type: 'play_card',
        playerId: p1.id,
        cardInstanceId: untie.instanceId,
        targetId: p3.id,
        untieCardInstanceId: r2.instanceId,
        untieMoveToPlayerId: p2.id,
      }).ok,
    ).toBe(true);
    applyAction(state, { type: 'resolve_response_window' });
    expect(state.ropeLink).toBeNull();

    // Burn one rope via untie from p2 -> still null.
    const untie2 = pullCardToHand(state, p1, 'untie');
    expect(
      applyAction(state, {
        type: 'play_card',
        playerId: p1.id,
        cardInstanceId: untie2.instanceId,
        targetId: p2.id,
        untieCardInstanceId: r2.instanceId,
      }).ok,
    ).toBe(true);
    applyAction(state, { type: 'resolve_response_window' });
    expect(state.ropeLink).toBeNull();

    // Re-attach burned rope onto p4 -> link restored between p2 and p4.
    const restored = pullCardToHand(state, p1, 'rope');
    p1.hand.splice(p1.hand.indexOf(restored), 1);
    p4.blueCards.push(restored);
    // Simulate recompute by playing any rope or checking directly via eliminate/untying:
    const u3 = pullCardToHand(state, p1, 'untie');
    expect(
      applyAction(state, {
        type: 'play_card',
        playerId: p1.id,
        cardInstanceId: u3.instanceId,
        targetId: p4.id,
        untieCardInstanceId: restored.instanceId,
        untieMoveToPlayerId: p3.id,
      }).ok,
    ).toBe(true);
    applyAction(state, { type: 'resolve_response_window' });
    expect(state.ropeLink).toEqual([p2.id, p3.id]);
    assertCardInvariants(state);
  });

  it('Row 5: Last Moment when last trace actor already exited burns traces only', () => {
    const state = createGame({
      players: makePlayers(4),
      seed: 5,
      characterOverrides: ['salem', 'omran', 'bashir', 'aisha'],
    });
    const [p1, p2, p3] = state.players as [PlayerState, PlayerState, PlayerState];
    setShadowKinds(p1, ['human', 'human', 'human', 'human', 'human', 'human']);
    setShadowKinds(p2, ['mirage', 'human', 'human', 'human', 'human', 'human']);
    setShadowKinds(p3, ['guide', 'human', 'human', 'human', 'human', 'human']);
    startTurn(state);

    const lastMoment = pullCardToHand(state, p2, 'last-moment');
    const pile = pullCardToHand(state, p1, 'salt-pile-15');
    expect(applyAction(state, { type: 'play_card', playerId: p1.id, cardInstanceId: pile.instanceId, targetId: p2.id }).ok).toBe(true);
    applyAction(state, { type: 'resolve_response_window' });
    expect(state.phase).toBe('resilience_window');

    // Now simulate p1 (last trace actor) having exited before Last Moment resolves.
    p1.alive = false;
    expect(applyAction(state, { type: 'play_card', playerId: p2.id, cardInstanceId: lastMoment.instanceId }).ok).toBe(true);
    applyAction(state, { type: 'resolve_response_window' });

    expect(p2.traces.length).toBe(0);
    expect(p1.traces.length).toBe(0);
    expect(state.burn.some((c) => c.instanceId === pile.instanceId)).toBe(true);
    expect(state.removed.some((c) => c.instanceId === lastMoment.instanceId)).toBe(true);
    assertCardInvariants(state);
  });

  it('Row 6: Guard Hand on Guard Hand resolves LIFO (last-in first-out)', () => {
    const state = createGame({
      players: makePlayers(4),
      seed: 6,
      characterOverrides: ['salem', 'omran', 'bashir', 'aisha'],
    });
    const [p1, p2, p3] = state.players as [PlayerState, PlayerState, PlayerState];
    startTurn(state);

    const trace = pullCardToHand(state, p1, 'trace-3');
    const gh1 = pullCardToHand(state, p2, 'guard-hand');
    const gh2 = pullCardToHand(state, p3, 'guard-hand');

    // p1 plays trace-3 on p2 -> p2 plays guard-hand -> p3 plays guard-hand on p2's guard-hand.
    expect(applyAction(state, { type: 'play_card', playerId: p1.id, cardInstanceId: trace.instanceId, targetId: p2.id }).ok).toBe(true);
    expect(applyAction(state, { type: 'play_card', playerId: p2.id, cardInstanceId: gh1.instanceId }).ok).toBe(true);
    expect(applyAction(state, { type: 'play_card', playerId: p3.id, cardInstanceId: gh2.instanceId }).ok).toBe(true);
    expect(state.stack.length).toBe(3);

    applyAction(state, { type: 'resolve_response_window' });

    // gh2 cancels gh1, so trace-3 RESOLVES and lands on p2!
    expect(getTraceTotal(p2)).toBe(3);
    expect(state.removed.some((c) => c.instanceId === gh1.instanceId)).toBe(true);
    expect(state.removed.some((c) => c.instanceId === gh2.instanceId)).toBe(true);
    assertCardInvariants(state);
  });

  it('Row 7: swapping characters when traces >= new resilience completes immediately and swapper chooses shadow', () => {
    const state = createGame({
      players: makePlayers(4),
      seed: 7,
      characterOverrides: ['salem', 'nawara', 'bashir', 'aisha'],
    });
    const [p1, p2, p3] = state.players as [PlayerState, PlayerState, PlayerState];
    // p1 = salem (res 10), p2 = nawara (res 6), p3 = bashir (res 9)
    startTurn(state);

    // Put 7 traces on p1 (salem res=10 -> safe).
    const fp = pullCardToHand(state, p2, 'trace-7');
    p2.hand.splice(p2.hand.indexOf(fp), 1);
    fp.effectiveTraceValue = 7;
    fp.placedBy = p2.id;
    p1.traces.push(fp);
    expect(getTraceTotal(p1)).toBe(7);
    expect(getResilience(p1)).toBe(10);

    // p1 plays saddlebag swap_character with p2 (nawara res=6 -> p1 becomes nawara with 7 >= 6!).
    const bag = pullCardToHand(state, p1, 'saddlebag');
    expect(
      applyAction(state, {
        type: 'play_card',
        playerId: p1.id,
        cardInstanceId: bag.instanceId,
        targetId: p2.id,
        saddlebagChoice: 'swap_character',
      }).ok,
    ).toBe(true);
    applyAction(state, { type: 'resolve_response_window' });

    expect(p1.character.defId).toBe('nawara');
    expect(p2.character.defId).toBe('salem');
    expect(state.phase).toBe('resilience_window');
    expect(state.pendingResilience?.targetId).toBe(p1.id);
    expect(state.pendingResilience?.chooserId).toBe(p1.id);
    expect(state.pendingResilience?.triggeredBySwap).toBe(true);
    expect(p3.alive).toBe(true);
    assertCardInvariants(state);
  });

  it('Row 8: once-per-game ability stays spent with the character after swapping', () => {
    const state = createGame({
      players: makePlayers(4),
      seed: 8,
      characterOverrides: ['mabrouka', 'omran', 'bashir', 'aisha'],
    });
    const [p1, p2] = state.players as [PlayerState, PlayerState];
    startTurn(state);

    // Mabrouka (p1) uses her once-ability.
    expect(applyAction(state, { type: 'use_character_ability', playerId: p1.id, targetId: p2.id }).ok).toBe(true);
    expect(p1.character.onceAbilityUsed).toBe(true);

    // p1 swaps character with p2 via saddlebag.
    const bag = pullCardToHand(state, p1, 'saddlebag');
    expect(
      applyAction(state, {
        type: 'play_card',
        playerId: p1.id,
        cardInstanceId: bag.instanceId,
        targetId: p2.id,
        saddlebagChoice: 'swap_character',
      }).ok,
    ).toBe(true);
    applyAction(state, { type: 'resolve_response_window' });

    expect(p2.character.defId).toBe('mabrouka');
    expect(p2.character.onceAbilityUsed).toBe(true);

    // On p2's turn, p2 cannot reuse mabrouka's spent ability.
    applyAction(state, { type: 'end_turn', playerId: p1.id });
    const retry = applyAction(state, { type: 'use_character_ability', playerId: p2.id, targetId: p1.id });
    expect(retry.ok).toBe(false);
    assertCardInvariants(state);
  });

  it('Row 9: shackle on Wanis makes his traces erasable', () => {
    const state = createGame({
      players: makePlayers(4),
      seed: 9,
      characterOverrides: ['salem', 'wanis', 'bashir', 'aisha'],
    });
    const [p1, p2] = state.players as [PlayerState, PlayerState];
    startTurn(state);

    // Put trace-3 on Wanis (p2).
    const t3 = pullCardToHand(state, p1, 'trace-3');
    expect(applyAction(state, { type: 'play_card', playerId: p1.id, cardInstanceId: t3.instanceId, targetId: p2.id }).ok).toBe(true);
    applyAction(state, { type: 'resolve_response_window' });
    expect(getTraceTotal(p2)).toBe(3);

    // Without shackle, wind is blocked.
    const wind1 = pullCardToHand(state, p1, 'wind');
    const blocked = applyAction(state, { type: 'play_card', playerId: p1.id, cardInstanceId: wind1.instanceId, targetId: p2.id });
    expect(blocked.ok).toBe(false);

    // Attach shackle to Wanis -> now wind erases his traces!
    const shackle = pullCardToHand(state, p1, 'shackle');
    expect(applyAction(state, { type: 'play_card', playerId: p1.id, cardInstanceId: shackle.instanceId, targetId: p2.id }).ok).toBe(true);
    applyAction(state, { type: 'resolve_response_window' });

    expect(applyAction(state, { type: 'play_card', playerId: p1.id, cardInstanceId: wind1.instanceId, targetId: p2.id }).ok).toBe(true);
    applyAction(state, { type: 'resolve_response_window' });
    expect(getTraceTotal(p2)).toBe(0);
    assertCardInvariants(state);
  });

  it('Row 10: Darwish cannot be targeted by dinar-card and never holds dinars', () => {
    const state = createGame({
      players: makePlayers(4),
      seed: 10,
      characterOverrides: ['salem', 'darwish', 'bashir', 'aisha'],
    });
    const [p1, p2, p3] = state.players as [PlayerState, PlayerState, PlayerState];
    startTurn(state);
    expect(p2.dinars).toBe(0);

    const dinarCard = pullCardToHand(state, p1, 'dinar-card');
    const invalid = applyAction(state, { type: 'play_card', playerId: p1.id, cardInstanceId: dinarCard.instanceId, targetId: p2.id });
    expect(invalid.ok).toBe(false);

    const valid = applyAction(state, { type: 'play_card', playerId: p1.id, cardInstanceId: dinarCard.instanceId, targetId: p3.id });
    expect(valid.ok).toBe(true);
    applyAction(state, { type: 'resolve_response_window' });
    expect(p3.dinars).toBe(2);
    expect(p2.dinars).toBe(0);
    assertCardInvariants(state);
  });

  it('Row 11: Qibli shifts shadows simultaneously in one instant and mirage receiver becomes mirage', () => {
    const state = createGame({
      players: makePlayers(4),
      seed: 11,
      characterOverrides: ['salem', 'omran', 'bashir', 'aisha'],
    });
    const [p1, p2, p3, p4] = state.players as [PlayerState, PlayerState, PlayerState, PlayerState];
    setShadowKinds(p1, ['mirage', 'human', 'human', 'human', 'human', 'human']);
    setShadowKinds(p2, ['human', 'human', 'human', 'human', 'human', 'human']);
    setShadowKinds(p3, ['guide', 'human', 'human', 'human', 'human', 'human']);
    setShadowKinds(p4, ['human', 'human', 'human', 'human', 'human', 'human']);
    startTurn(state);
    // Move bone to p4 so revealing bone-holder shadow doesn't reveal p1's mirage before shift.
    p1.hasBone = false;
    p4.hasBone = true;
    state.boneHolderId = p4.id;

    // Place Qibli on top of deck and draw.
    const qibli = pullCardToHand(state, p2, 'qibli');
    p2.hand.splice(p2.hand.indexOf(qibli), 1);
    state.deck.push(qibli);

    applyAction(state, { type: 'draw_two', playerId: p1.id });

    // p1's mirage shadow moved to p2 in the same instant; p1 is no longer mirage, p2 now IS mirage!
    expect(hasMirageShadow(p1)).toBe(false);
    expect(hasMirageShadow(p2)).toBe(true);
    // Total shadow count stays 6 per player.
    expect(state.players.every((p) => p.shadows.length === 6)).toBe(true);
    assertCardInvariants(state);
  });

  it('Row 12: Ash seal with empty burn pile does nothing', () => {
    const state = createGame({
      players: makePlayers(4),
      seed: 12,
      characterOverrides: ['salem', 'omran', 'bashir', 'aisha'],
    });
    const [p1, p2] = state.players as [PlayerState, PlayerState];
    startTurn(state);
    expect(state.burn.length).toBe(0);

    // Put ash seal on p2's first shadow.
    p2.shadows[0] = { id: 'ash-test', kind: 'human', seal: 'ash', revealed: false };
    const handBefore = p2.hand.length;

    const pile = pullCardToHand(state, p1, 'salt-pile-15');
    applyAction(state, { type: 'play_card', playerId: p1.id, cardInstanceId: pile.instanceId, targetId: p2.id });
    applyAction(state, { type: 'resolve_response_window' });
    applyAction(state, { type: 'resolve_resilience_yellow' });
    applyAction(state, { type: 'choose_resilience_shadow', playerId: p1.id, shadowId: 'ash-test' });

    expect(p2.hand.length).toBe(handBefore);
    expect(state.events.some((e) => e.type === 'seal_ash_empty')).toBe(true);
    assertCardInvariants(state);
  });

  it('Row 13: disconnected player auto-draws after 2 minutes timeout', () => {
    const state = createGame({
      players: makePlayers(4),
      seed: 13,
      characterOverrides: ['salem', 'omran', 'bashir', 'aisha'],
    });
    const [p1] = state.players as [PlayerState];
    startTurn(state);

    const beforeHand = p1.hand.length;
    applyAction(state, { type: 'set_disconnected', playerId: p1.id, disconnected: true });

    // 119s -> still waiting.
    applyAction(state, { type: 'tick_timers', deltaMs: DISCONNECT_TIMEOUT_MS - 1000 });
    expect(state.activePlayerIndex).toBe(0);
    expect(p1.hand.length).toBe(beforeHand);

    // Final 1s -> auto-draws 2 and advances turn!
    applyAction(state, { type: 'tick_timers', deltaMs: 1000 });
    expect(p1.hand.length).toBe(beforeHand + 2);
    expect(state.activePlayerIndex).toBe(1);
    assertCardInvariants(state);
  });
});

describe('Sarab Phase 1 — Core mechanics, characters & privacy', () => {
  it('enforces oasis-breath requires card + 7 dinars and revives only eliminated human', () => {
    const state = createGame({
      players: makePlayers(4),
      seed: 20,
      characterOverrides: ['salem', 'omran', 'bashir', 'aisha'],
    });
    const [p1, p2, p3] = state.players as [PlayerState, PlayerState, PlayerState];
    setShadowKinds(p1, ['human', 'human', 'human', 'human', 'human', 'human']);
    setShadowKinds(p2, ['mirage', 'human', 'human', 'human', 'human', 'human']);
    setShadowKinds(p3, ['guide', 'human', 'human', 'human', 'human', 'human']);
    startTurn(state);

    p3.shadows.forEach((s) => (s.revealed = true));
    eliminatePlayersWithRope(state, [p3.id], 'test');
    const breath = pullCardToHand(state, p1, 'oasis-breath');

    // Only 1 dinar -> fails.
    expect(
      applyAction(state, { type: 'play_card', playerId: p1.id, cardInstanceId: breath.instanceId, targetId: p3.id }).ok,
    ).toBe(false);

    // 7 dinars -> succeeds and flips 2 human shadows back face-down with empty hand.
    p1.dinars = 7;
    expect(
      applyAction(state, { type: 'play_card', playerId: p1.id, cardInstanceId: breath.instanceId, targetId: p3.id }).ok,
    ).toBe(true);
    applyAction(state, { type: 'resolve_response_window' });

    expect(p1.dinars).toBe(0);
    expect(p3.alive).toBe(true);
    expect(p3.hand.length).toBe(0);
    expect(p3.shadows.filter((s) => !s.revealed).length).toBe(2);
    assertCardInvariants(state);
  });

  it('reshuffles burn pile + remaining deck after night with night at bottom', () => {
    const state = createGame({
      players: makePlayers(4),
      seed: 21,
      characterOverrides: ['salem', 'omran', 'bashir', 'aisha'],
    });
    const [p1, p2] = state.players as [PlayerState, PlayerState];
    startTurn(state);

    // Burn a card so burn pile is non-empty.
    const wind = pullCardToHand(state, p1, 'wind');
    const t1 = pullCardToHand(state, p1, 'trace-1');
    applyAction(state, { type: 'play_card', playerId: p1.id, cardInstanceId: t1.instanceId, targetId: p2.id });
    applyAction(state, { type: 'resolve_response_window' });
    applyAction(state, { type: 'play_card', playerId: p1.id, cardInstanceId: wind.instanceId, targetId: p2.id });
    applyAction(state, { type: 'resolve_response_window' });
    const burnBefore = state.burn.length;
    const deckBefore = state.deck.length;
    expect(burnBefore).toBeGreaterThan(0);

    // End p1 turn so p2 can legally draw (cannot play and draw in the same turn).
    applyAction(state, { type: 'end_turn', playerId: p1.id });
    const nightIdx = state.deck.findIndex((c) => c.defId === 'night');
    const [night] = state.deck.splice(nightIdx, 1);
    state.deck.push(night!);
    const handCountP1 = p1.hand.length;
    expect(applyAction(state, { type: 'draw_two', playerId: p2.id }).ok).toBe(true);
    expect(state.phase).toBe('night_vote');

    // No votes = no victim -> finish night cleanly.
    applyAction(state, { type: 'night_finalize_votes' });
    applyAction(state, { type: 'night_finalize_protection' });
    applyAction(state, { type: 'night_finalize_risk' });

    expect(state.burn.length).toBe(0);
    expect(state.deck.length).toBe(deckBefore + burnBefore);
    expect(state.deck[0]?.defId).toBe('night');
    expect(p1.hand.length).toBe(handCountP1);
    assertCardInvariants(state);
  });

  it('enforces character constraints: Salem 1 trace/turn, Mabrouka no yellow, Khalifa +2/+4, Aisha disabled on reveal', () => {
    const state = createGame({
      players: makePlayers(4),
      seed: 22,
      characterOverrides: ['salem', 'khalifa', 'mabrouka', 'aisha'],
    });
    const [salem, khalifa, mabrouka, aisha] = state.players as [PlayerState, PlayerState, PlayerState, PlayerState];
    startTurn(state);

    // Salem can play 1 red trace, not 2 in same turn.
    const r1 = pullCardToHand(state, salem, 'trace-1');
    const r2 = pullCardToHand(state, salem, 'trace-1');
    expect(applyAction(state, { type: 'play_card', playerId: salem.id, cardInstanceId: r1.instanceId, targetId: khalifa.id }).ok).toBe(true);
    applyAction(state, { type: 'resolve_response_window' });
    expect(applyAction(state, { type: 'play_card', playerId: salem.id, cardInstanceId: r2.instanceId, targetId: khalifa.id }).ok).toBe(false);

    // Mabrouka cannot play yellow cards.
    const gh = pullCardToHand(state, mabrouka, 'guard-hand');
    const t3 = pullCardToHand(state, salem, 'trace-3');
    applyAction(state, { type: 'end_turn', playerId: salem.id });

    // Khalifa turn: first trace-1 placed counts as 2, and trace-3 ON khalifa counts as 4.
    const kt1 = pullCardToHand(state, khalifa, 'trace-1');
    expect(applyAction(state, { type: 'play_card', playerId: khalifa.id, cardInstanceId: kt1.instanceId, targetId: mabrouka.id }).ok).toBe(true);
    expect(applyAction(state, { type: 'play_card', playerId: mabrouka.id, cardInstanceId: gh.instanceId }).ok).toBe(false);
    applyAction(state, { type: 'resolve_response_window' });
    expect(getTraceTotal(mabrouka)).toBe(2);

    // Advance to salem and play trace-3 on Khalifa -> +4!
    applyAction(state, { type: 'end_turn', playerId: khalifa.id });
    applyAction(state, { type: 'end_turn', playerId: mabrouka.id });
    // Aisha can peek before any shadow reveals.
    expect(applyAction(state, { type: 'use_character_ability', playerId: aisha.id }).ok).toBe(true);
    expect(aisha.lastPrivateInfo).toContain('أعلى 3 أوراق');
    applyAction(state, { type: 'end_turn', playerId: aisha.id });

    // Place trace-3 on Khalifa (had 1 + 4 = 5).
    expect(applyAction(state, { type: 'play_card', playerId: salem.id, cardInstanceId: t3.instanceId, targetId: khalifa.id }).ok).toBe(true);
    applyAction(state, { type: 'resolve_response_window' });
    expect(getTraceTotal(khalifa)).toBe(5);

    // Reveal one shadow -> Aisha loses her ability.
    state.anyShadowRevealed = true;
    applyAction(state, { type: 'end_turn', playerId: salem.id });
    applyAction(state, { type: 'end_turn', playerId: khalifa.id });
    applyAction(state, { type: 'end_turn', playerId: mabrouka.id });
    expect(applyAction(state, { type: 'use_character_ability', playerId: aisha.id }).ok).toBe(false);
    assertCardInvariants(state);
  });

  it('never leaks hidden hands, unrevealed shadows, deck order, or secret votes in getPlayerView', () => {
    const state = createGame({ players: makePlayers(5), seed: 23 });
    startTurn(state);
    const tracker = state.players.find((p) => p.shadows.some((s) => s.kind === 'tracker'))!;
    const mirage = state.players.find((p) => hasMirageShadow(p))!;
    const human = state.players.find(
      (p) => !hasMirageShadow(p) && p.id !== tracker.id,
    )!;

    // Human view must show OWN shadows (kind/seal) while NEVER exposing other players' hands or unrevealed shadows.
    const humanView = getPlayerView(state, human.id);
    for (const pv of humanView.players) {
      if (pv.id !== human.id) {
        expect(pv.hand).toBeUndefined();
        for (const sv of pv.shadows) {
          expect(sv.kind).toBeUndefined();
          expect(sv.seal).toBeUndefined();
        }
      } else {
        expect(pv.hand?.length).toBe(human.hand.length);
        for (const sv of pv.shadows) {
          expect(sv.kind).toBeDefined();
        }
      }
      expect(pv.isMirageAlly).toBeUndefined();
    }
    expect('deck' in humanView).toBe(false);

    // Reordering own shadows accepts valid permutation and rejects duplicates/foreign IDs.
    const origIds = human.shadows.map((s) => s.id);
    const reversedIds = [...origIds].reverse();
    expect(applyAction(state, { type: 'reorder_shadows', playerId: human.id, shadowIds: reversedIds }).ok).toBe(true);
    expect(getPlayerView(state, human.id).players.find((p) => p.id === human.id)!.shadows.map((s) => s.id)).toEqual(reversedIds);
    expect(applyAction(state, { type: 'reorder_shadows', playerId: human.id, shadowIds: [origIds[0]!, origIds[0]!, ...origIds.slice(2)] }).ok).toBe(false);
    expect(applyAction(state, { type: 'reorder_shadows', playerId: human.id, shadowIds: [mirage.shadows[0]!.id, ...origIds.slice(1)] }).ok).toBe(false);

    // Mirage sees mirage allies; Tracker sees mirageVotes during night_vote.
    const mirageView = getPlayerView(state, mirage.id);
    expect(mirageView.players.filter((p) => p.isMirageAlly).length).toBe(2);

    state.phase = 'night_vote';
    state.pendingNight = {
      nightNumber: 1,
      votes: {},
      voteTimerMs: NIGHT_VOTE_MS,
      guideTimerMs: NIGHT_GUIDE_MS,
      riskTimerMs: NIGHT_RISK_MS,
      riskDecisions: {},
      revealedByPlayerId: {},
      triggeredBy: 'test',
      resumePlayerIndex: 0,
    };
    applyAction(state, { type: 'night_vote', playerId: mirage.id, targetId: human.id });
    applyAction(state, { type: 'night_vote', playerId: human.id, targetId: mirage.id });

    expect(getPlayerView(state, human.id).night?.mirageVotes).toBeUndefined();
    expect(getPlayerView(state, tracker.id).night?.mirageVotes).toEqual({ [mirage.id]: human.id });
    expect(getPlayerView(state, mirage.id).night?.mirageVotes).toEqual({ [mirage.id]: human.id });
    expect(YELLOW_WINDOW_MS).toBe(5000);
  });
});

describe('Sarab Phase 1 — card-game skill mandatory checks', () => {
  it('Fisher-Yates shuffle passes chi-square uniformity over 24,000 shuffles (p < 0.01 threshold 41.6)', () => {
    const rng = createRng(987654321);
    const counts = new Map<string, number>();
    const iterations = 24_000;
    for (let i = 0; i < iterations; i++) {
      const arr = ['A', 'B', 'C', 'D'];
      shuffle(arr, rng);
      const key = arr.join('');
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    expect(counts.size).toBe(24);
    const expected = iterations / 24;
    let chiSquare = 0;
    for (const obs of counts.values()) {
      chiSquare += ((obs - expected) ** 2) / expected;
    }
    expect(chiSquare).toBeLessThan(41.6);
  });

  it('replays deterministically to the exact same state hash given same seed and actions', () => {
    const run = () => {
      const s = createGame({ players: makePlayers(6), seed: 4242 });
      startTurn(s);
      applyAction(s, { type: 'draw_two', playerId: s.players[0]!.id });
      applyAction(s, { type: 'draw_two', playerId: s.players[1]!.id });
      return hashState(s);
    };
    expect(run()).toBe(run());
  });

  it('stops infinite trigger loops at MAX_STACK_DEPTH = 100 with warning log', () => {
    const state = createGame({ players: makePlayers(4), seed: 99 });
    const dummyCard = makeCard('trace-1', 'loop');
    const entry = {
      id: 'loop-root',
      actorId: state.players[0]!.id,
      card: dummyCard,
      cancelled: false,
    };
    pushStackEntry(state, entry);
    // Repeatedly push loop ops via interpreter directly.
    for (let i = 0; i < 150; i++) {
      executeOps(state, [{ op: 'trigger_loop_test' }], entry);
    }
    expect(state.stackPushCount).toBe(MAX_STACK_DEPTH);
    expect(state.lastLoopWarning).toContain(`${MAX_STACK_DEPTH}`);
    resolveFullStack(state);
    expect(state.stack.length).toBe(0);
  });

  it('survives 10,000 random legal turns with strict 61-card conservation and zero leaks', () => {
    const fuzzRng = createRng(20261222);
    let state = createGame({ players: makePlayers(6), seed: 1337 });
    startTurn(state);
    let gamesCompleted = 0;

    for (let step = 0; step < 10_000; step++) {
      if (state.phase === 'ended') {
        gamesCompleted++;
        state = createGame({ players: makePlayers(6), seed: 1337 + gamesCompleted });
        startTurn(state);
        continue;
      }

      if (state.phase === 'turn') {
        const active = state.players[state.activePlayerIndex]!;
        if (state.pendingOmranReturn) {
          const cid = state.pendingOmranReturn.drawnIds[0]!;
          applyAction(state, { type: 'omran_return_card', playerId: active.id, cardInstanceId: cid });
        } else {
          const roll = nextIntInclusive(fuzzRng, 0, 9);
          const others = state.players.filter((p) => p.alive && p.id !== active.id);
          if (roll < 4 && !active.playedCardThisTurn) {
            applyAction(state, { type: 'draw_two', playerId: active.id });
          } else if (roll < 9 && active.hand.length > 0 && others.length > 0) {
            const c = active.hand[nextIntInclusive(fuzzRng, 0, active.hand.length - 1)]!;
            const t1 = others[nextIntInclusive(fuzzRng, 0, others.length - 1)]!;
            const t2 = others.find((o) => o.id !== t1.id);
            const blue = t1.blueCards[0];
            const res = applyAction(state, {
              type: 'play_card',
              playerId: active.id,
              cardInstanceId: c.instanceId,
              targetId: t1.id,
              ...(t2 ? { secondaryTargetId: t2.id } : {}),
              saddlebagChoice: 'take_dinar',
              ...(blue ? { untieCardInstanceId: blue.instanceId } : {}),
            });
            if (!res.ok) {
              applyAction(state, { type: 'end_turn', playerId: active.id });
            }
          } else {
            applyAction(state, { type: 'end_turn', playerId: active.id });
          }
        }
      } else if (state.phase === 'response_window') {
        applyAction(state, { type: 'resolve_response_window' });
      } else if (state.phase === 'resilience_window') {
        applyAction(state, { type: 'resolve_resilience_yellow' });
      } else if (state.phase === 'resilience_choose_shadow' && state.pendingResilience) {
        const target = state.players.find((p) => p.id === state.pendingResilience!.targetId)!;
        const hidden = target.shadows.find((s) => !s.revealed)!;
        applyAction(state, {
          type: 'choose_resilience_shadow',
          playerId: state.pendingResilience.chooserId,
          shadowId: hidden.id,
        });
      } else if (state.phase === 'night_vote') {
        const alive = state.players.filter((p) => p.alive);
        for (const p of alive) {
          const target = alive[nextIntInclusive(fuzzRng, 0, alive.length - 1)]!;
          applyAction(state, { type: 'night_vote', playerId: p.id, targetId: target.id });
        }
        applyAction(state, { type: 'night_finalize_votes' });
      } else if (state.phase === 'night_guide') {
        const guide = state.players.find((p) => p.alive && p.shadows.some((s) => s.kind === 'guide'));
        if (guide) {
          const other = state.players.find((p) => p.alive && p.id !== guide.id);
          if (other) {
            applyAction(state, { type: 'night_guide_protect', playerId: guide.id, targetId: other.id });
          }
        }
        applyAction(state, { type: 'night_finalize_protection' });
      } else if (state.phase === 'night_risk') {
        for (const p of state.players.filter((pl) => pl.alive)) {
          const hidden = p.shadows.find((s) => !s.revealed);
          if (hidden && nextIntInclusive(fuzzRng, 0, 1) === 0) {
            applyAction(state, { type: 'night_risk_decision', playerId: p.id, decision: 'reveal', shadowId: hidden.id });
          } else {
            applyAction(state, { type: 'night_risk_decision', playerId: p.id, decision: 'risk' });
          }
        }
        applyAction(state, { type: 'night_finalize_risk' });
      }

      assertCardInvariants(state);
      // Sample leak check periodically.
      if (step % 250 === 0 && (state as GameState).phase !== 'ended') {
        const viewer = state.players[0]!;
        const view = getPlayerView(state, viewer.id);
        for (const pv of view.players) {
          if (pv.id !== viewer.id) {
            expect(pv.hand).toBeUndefined();
            for (const sv of pv.shadows) {
              if (!sv.revealed && !(viewer.knownShadows[sv.id])) {
                expect(sv.kind).toBeUndefined();
              }
            }
          }
        }
      }
    }

    expect(gamesCompleted).toBeGreaterThan(0);
    assertCardInvariants(state);
  });
});
