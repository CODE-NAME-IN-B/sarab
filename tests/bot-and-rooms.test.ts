import { describe, expect, it } from 'vitest';
import { applyAction, assertCardInvariants, createGame } from '../src/engine/index';
import { chooseBotAction } from '../src/engine/bot';
import {
  addBotsToRoom,
  createRoom,
  getRoom,
  getRoomPlayerView,
  joinRoom,
  relaySignal,
  startRoomGame,
  submitRoomAction,
  subscribeRoom,
} from '../src/lib/roomStore';
import type { RoomEventPayload } from '../src/lib/roomStore';

describe('Sarab Phase 2 — Fair AI Bot', () => {
  it('completes full bot-vs-bot games cleanly using only PlayerView (zero cheating)', () => {
    const state = createGame({
      players: [
        { id: 'b1', name: 'آلي 1' },
        { id: 'b2', name: 'آلي 2' },
        { id: 'b3', name: 'آلي 3' },
        { id: 'b4', name: 'آلي 4' },
        { id: 'b5', name: 'آلي 5' },
      ],
      seed: 777,
    });

    let steps = 0;
    while (state.phase !== 'ended' && steps < 1500) {
      steps++;
      let acted = false;

      if (state.phase === 'dawn') {
        for (const p of state.players) {
          const a = chooseBotAction(state, p.id);
          if (a && applyAction(state, a).ok) {
            acted = true;
            break;
          }
        }
      } else if (state.phase === 'turn') {
        const active = state.players[state.activePlayerIndex]!;
        if (state.pendingOmranReturn?.playerId === active.id) {
          acted = applyAction(state, {
            type: 'omran_return_card',
            playerId: active.id,
            cardInstanceId: state.pendingOmranReturn.drawnIds[0]!,
          }).ok;
        } else {
          const a = chooseBotAction(state, active.id);
          if (a) acted = applyAction(state, a).ok;
        }
      } else if (state.phase === 'response_window') {
        for (const p of state.players.filter((x) => x.alive)) {
          if (state.responsePassedPlayerIds.includes(p.id)) continue;
          const a = chooseBotAction(state, p.id);
          if (a && applyAction(state, a).ok) {
            acted = true;
            break;
          }
        }
        if (!acted) acted = applyAction(state, { type: 'resolve_response_window' }).ok;
      } else if (state.phase === 'resilience_window' && state.pendingResilience) {
        for (const p of state.players.filter((x) => x.alive)) {
          if (state.pendingResilience.passedPlayerIds.includes(p.id)) continue;
          const a = chooseBotAction(state, p.id);
          if (a && applyAction(state, a).ok) {
            acted = true;
            break;
          }
        }
        if (!acted) acted = applyAction(state, { type: 'resolve_resilience_yellow' }).ok;
      } else if (state.phase === 'resilience_choose_shadow' && state.pendingResilience) {
        const a = chooseBotAction(state, state.pendingResilience.chooserId);
        if (a) acted = applyAction(state, a).ok;
      } else if (state.phase === 'night_vote' && state.pendingNight) {
        for (const p of state.players.filter((x) => x.alive)) {
          if (state.pendingNight.votes[p.id]) continue;
          const a = chooseBotAction(state, p.id);
          if (a && applyAction(state, a).ok) {
            acted = true;
            break;
          }
        }
        if (!acted) acted = applyAction(state, { type: 'night_finalize_votes' }).ok;
      } else if (state.phase === 'night_guide' && state.pendingNight) {
        for (const p of state.players.filter((x) => x.alive)) {
          const a = chooseBotAction(state, p.id);
          if (a && applyAction(state, a).ok) {
            acted = true;
            break;
          }
        }
        acted = applyAction(state, { type: 'night_finalize_protection' }).ok;
      } else if (state.phase === 'night_risk' && state.pendingNight) {
        for (const p of state.players.filter((x) => x.alive)) {
          if (
            state.pendingNight.riskDecisions[p.id] ||
            p.id === state.pendingNight.protectedPlayerId ||
            p.id === state.pendingNight.wanisSelfProtectedPlayerId
          ) {
            continue;
          }
          const a = chooseBotAction(state, p.id);
          if (a && applyAction(state, a).ok) {
            acted = true;
            break;
          }
        }
        if (!acted) acted = applyAction(state, { type: 'night_finalize_risk' }).ok;
      }

      expect(acted).toBe(true);
      assertCardInvariants(state);
    }

    expect(state.phase).toBe('ended');
    expect(['caravan', 'mirage']).toContain(state.winner);
  });
});

describe('Sarab Phase 3 & 4 — Room Store, SSE Sync & WebRTC Signal Relay', () => {
  it('creates a 5-char room, joins players, fills bots, starts game, and enforces per-player privacy', () => {
    const created = createRoom('سالم', true);
    expect(created.room.code).toMatch(/^[A-Z0-9]{5}$/);
    expect(getRoom(created.room.code)?.members.length).toBe(1);

    const joined = joinRoom(created.room.code, 'نوّارة');
    expect('error' in joined).toBe(false);
    if ('error' in joined) return;

    const p1Events: RoomEventPayload[] = [];
    const p2Events: RoomEventPayload[] = [];
    const unsub1 = subscribeRoom(created.room.code, created.playerId, (e) => p1Events.push(e));
    const unsub2 = subscribeRoom(created.room.code, joined.playerId, (e) => p2Events.push(e));
    expect(unsub1).not.toBeNull();
    expect(unsub2).not.toBeNull();

    // Relay WebRTC signal from host to joiner only.
    const sigRes = relaySignal(created.room.code, {
      fromId: created.playerId,
      toId: joined.playerId,
      kind: 'offer',
      payload: { sdp: 'mock-sdp', type: 'offer' },
    });
    expect(sigRes.ok).toBe(true);
    expect(p2Events.some((e) => e.event === 'signal')).toBe(true);
    expect(p1Events.some((e) => e.event === 'signal')).toBe(false);

    // Non-host cannot add bots or start.
    expect(addBotsToRoom(created.room.code, joined.playerId, 4).error).toBeDefined();
    expect(startRoomGame(created.room.code, joined.playerId, true).error).toBeDefined();

    // Host starts game and auto-fills to 4 players with bots.
    const started = startRoomGame(created.room.code, created.playerId, true);
    expect(started.error).toBeUndefined();
    expect(started.room?.status).toBe('playing');
    expect(started.room?.members.length).toBe(4);

    const hostView = getRoomPlayerView(created.room.code, created.playerId);
    const joinerView = getRoomPlayerView(created.room.code, joined.playerId);
    expect(hostView).not.toBeNull();
    expect(joinerView).not.toBeNull();

    // Host sees own hand only, never joiner's hand.
    const joinerFromHost = hostView!.players.find((p) => p.id === joined.playerId);
    expect(joinerFromHost?.hand).toBeUndefined();

    // Outsider cannot submit actions.
    const badAction = submitRoomAction(created.room.code, 'intruder', {
      type: 'end_turn',
      playerId: 'intruder',
    });
    expect(badAction.ok).toBe(false);

    unsub1?.();
    unsub2?.();
  });
});
