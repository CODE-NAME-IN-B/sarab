import { applyAction, createGame, getPlayerView } from '../engine/index';
import { chooseBotAction } from '../engine/bot';
import type { GameAction, GameState, PlayerView } from '../engine/types';

export interface RoomMember {
  id: string;
  name: string;
  isBot: boolean;
  isHost: boolean;
  ready: boolean;
}

export interface RoomSignalMessage {
  fromId: string;
  toId?: string;
  kind: 'offer' | 'answer' | 'ice' | 'mute_state';
  payload: unknown;
}

export type RoomEventPayload =
  | { event: 'lobby'; room: RoomLobbySnapshot }
  | { event: 'state'; view: PlayerView }
  | { event: 'signal'; signal: RoomSignalMessage }
  | { event: 'error'; message: string };

export interface RoomLobbySnapshot {
  code: string;
  status: 'lobby' | 'playing' | 'ended';
  voiceEnabled: boolean;
  members: RoomMember[];
  hostId: string;
  updatedAt: number;
}

interface Subscriber {
  playerId: string;
  send: (payload: RoomEventPayload) => void;
}

interface RoomRecord {
  code: string;
  hostId: string;
  voiceEnabled: boolean;
  members: RoomMember[];
  game: GameState | null;
  subscribers: Set<Subscriber>;
  updatedAt: number;
  botTimer?: ReturnType<typeof setTimeout>;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const BOT_NAMES = [
  'سالم الآلي',
  'مريم القافلة',
  'راشد الصحراء',
  'سعيد الحارس',
  'ليلى النجمة',
  'عمر الراوي',
  'حفصة الدليل',
  'طارق المسافر',
  'أمل الواحة',
  'يوسف الصياد',
  'زهرة الرمال',
];

function generateCode(existing: Map<string, RoomRecord>): string {
  for (let attempt = 0; attempt < 100; attempt++) {
    let code = '';
    for (let i = 0; i < 5; i++) {
      code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
    if (!existing.has(code)) return code;
  }
  return Math.random().toString(36).slice(2, 7).toUpperCase();
}

function makeId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

// Keep room store alive across Next.js HMR reloads in dev.
const globalForRooms = globalThis as unknown as { __sarabRooms?: Map<string, RoomRecord> };
const rooms = globalForRooms.__sarabRooms ?? new Map<string, RoomRecord>();
globalForRooms.__sarabRooms = rooms;

function toLobbySnapshot(room: RoomRecord): RoomLobbySnapshot {
  return {
    code: room.code,
    status: !room.game ? 'lobby' : room.game.phase === 'ended' ? 'ended' : 'playing',
    voiceEnabled: room.voiceEnabled,
    members: room.members.map((m) => ({ ...m })),
    hostId: room.hostId,
    updatedAt: room.updatedAt,
  };
}

function broadcast(room: RoomRecord): void {
  room.updatedAt = Date.now();
  const lobby = toLobbySnapshot(room);
  for (const sub of room.subscribers) {
    try {
      sub.send({ event: 'lobby', room: lobby });
      if (room.game) {
        const view = getPlayerView(room.game, sub.playerId);
        sub.send({ event: 'state', view });
      }
    } catch {
      room.subscribers.delete(sub);
    }
  }
}

export function createRoom(hostName: string, voiceEnabled = true): {
  room: RoomLobbySnapshot;
  playerId: string;
} {
  const code = generateCode(rooms);
  const playerId = makeId('p');
  const trimmed = hostName.trim().slice(0, 20) || 'مسافر';
  const record: RoomRecord = {
    code,
    hostId: playerId,
    voiceEnabled,
    members: [{ id: playerId, name: trimmed, isBot: false, isHost: true, ready: true }],
    game: null,
    subscribers: new Set(),
    updatedAt: Date.now(),
  };
  rooms.set(code, record);
  return { room: toLobbySnapshot(record), playerId };
}

export function getRoom(code: string): RoomLobbySnapshot | null {
  const room = rooms.get(code.toUpperCase());
  return room ? toLobbySnapshot(room) : null;
}

export function getRoomPlayerView(code: string, playerId: string): PlayerView | null {
  const room = rooms.get(code.toUpperCase());
  if (!room || !room.game) return null;
  if (!room.members.some((m) => m.id === playerId)) return null;
  return getPlayerView(room.game, playerId);
}

export function joinRoom(code: string, playerName: string): {
  room: RoomLobbySnapshot;
  playerId: string;
} | { error: string } {
  const room = rooms.get(code.toUpperCase());
  if (!room) return { error: 'الغرفة غير موجودة' };
  if (room.game) return { error: 'المباراة بدأت بالفعل' };
  if (room.members.length >= 12) return { error: 'الغرفة ممتلئة (12 لاعباً كحد أقصى)' };

  const playerId = makeId('p');
  const trimmed = playerName.trim().slice(0, 20) || `مسافر ${room.members.length + 1}`;
  room.members.push({ id: playerId, name: trimmed, isBot: false, isHost: false, ready: true });
  broadcast(room);
  return { room: toLobbySnapshot(room), playerId };
}

export function addBotsToRoom(code: string, hostId: string, targetTotal: number): {
  room?: RoomLobbySnapshot;
  error?: string;
} {
  const room = rooms.get(code.toUpperCase());
  if (!room) return { error: 'الغرفة غير موجودة' };
  if (room.hostId !== hostId) return { error: 'المضيف فقط يضيف لاعبين آليين' };
  if (room.game) return { error: 'المباراة بدأت بالفعل' };
  const clamped = Math.max(4, Math.min(12, targetTotal));
  while (room.members.length < clamped) {
    const idx = room.members.filter((m) => m.isBot).length;
    const name = BOT_NAMES[idx % BOT_NAMES.length]!;
    room.members.push({ id: makeId('bot'), name, isBot: true, isHost: false, ready: true });
  }
  broadcast(room);
  return { room: toLobbySnapshot(room) };
}

export function startRoomGame(code: string, hostId: string, fillBots = true): {
  room?: RoomLobbySnapshot;
  error?: string;
} {
  const room = rooms.get(code.toUpperCase());
  if (!room) return { error: 'الغرفة غير موجودة' };
  if (room.hostId !== hostId) return { error: 'المضيف فقط يبدأ المباراة' };
  if (fillBots && room.members.length < 4) {
    addBotsToRoom(code, hostId, 4);
  }
  if (room.members.length < 4) {
    return { error: 'تحتاج اللعبة إلى 4 لاعبين على الأقل' };
  }

  const seed = Math.floor(Math.random() * 0xffffffff);
  room.game = createGame({
    players: room.members.map((m) => ({ id: m.id, name: m.name })),
    seed,
  });
  broadcast(room);
  scheduleBotStep(room);
  return { room: toLobbySnapshot(room) };
}

export function submitRoomAction(code: string, playerId: string, action: GameAction): {
  ok: boolean;
  error?: string;
  view?: PlayerView;
} {
  const room = rooms.get(code.toUpperCase());
  if (!room || !room.game) return { ok: false, error: 'المباراة غير موجودة' };
  const member = room.members.find((m) => m.id === playerId);
  if (!member) return { ok: false, error: 'أنت لست في هذه الغرفة' };

  const res = applyAction(room.game, action);
  if (!res.ok) return { ok: false, error: res.error };

  broadcast(room);
  scheduleBotStep(room);
  return { ok: true, view: getPlayerView(room.game, playerId) };
}

export function relaySignal(code: string, message: RoomSignalMessage): { ok: boolean; error?: string } {
  const room = rooms.get(code.toUpperCase());
  if (!room) return { ok: false, error: 'الغرفة غير موجودة' };
  for (const sub of room.subscribers) {
    if (sub.playerId === message.fromId) continue;
    if (message.toId && sub.playerId !== message.toId) continue;
    try {
      sub.send({ event: 'signal', signal: message });
    } catch {
      room.subscribers.delete(sub);
    }
  }
  return { ok: true };
}

export function subscribeRoom(
  code: string,
  playerId: string,
  send: (payload: RoomEventPayload) => void,
): (() => void) | null {
  const room = rooms.get(code.toUpperCase());
  if (!room) return null;
  const sub: Subscriber = { playerId, send };
  room.subscribers.add(sub);
  // Immediately send initial snapshot.
  send({ event: 'lobby', room: toLobbySnapshot(room) });
  if (room.game) {
    send({ event: 'state', view: getPlayerView(room.game, playerId) });
  }
  return () => {
    room.subscribers.delete(sub);
  };
}

/** Runs bots automatically in small paced steps whenever it is a bot's turn or response window. */
function scheduleBotStep(room: RoomRecord): void {
  if (room.botTimer) clearTimeout(room.botTimer);
  if (!room.game || room.game.phase === 'ended') return;

  room.botTimer = setTimeout(() => {
    const game = room.game;
    if (!game || game.phase === 'ended') return;

    const botIds = new Set(room.members.filter((m) => m.isBot).map((m) => m.id));
    let acted = false;

    if (game.phase === 'dawn') {
      for (const m of room.members) {
        if (!m.isBot) continue;
        const a = chooseBotAction(game, m.id);
        if (a && applyAction(game, a).ok) {
          acted = true;
          break;
        }
      }
    } else if (game.phase === 'turn') {
      const active = game.players[game.activePlayerIndex];
      if (active && botIds.has(active.id)) {
        if (game.pendingOmranReturn?.playerId === active.id) {
          const retId = game.pendingOmranReturn.drawnIds[0]!;
          acted = applyAction(game, { type: 'omran_return_card', playerId: active.id, cardInstanceId: retId }).ok;
        } else {
          const a = chooseBotAction(game, active.id);
          if (a) acted = applyAction(game, a).ok;
        }
      }
    } else if (game.phase === 'response_window') {
      for (const m of room.members) {
        if (!m.isBot) continue;
        if (game.responsePassedPlayerIds.includes(m.id)) continue;
        const a = chooseBotAction(game, m.id);
        if (a && applyAction(game, a).ok) {
          acted = true;
          break;
        }
      }
      if (!acted) {
        acted = applyAction(game, { type: 'tick_timers', deltaMs: 650 }).ok;
      }
    } else if (game.phase === 'resilience_window' && game.pendingResilience) {
      for (const m of room.members) {
        if (!m.isBot) continue;
        if (game.pendingResilience.passedPlayerIds.includes(m.id)) continue;
        const a = chooseBotAction(game, m.id);
        if (a && applyAction(game, a).ok) {
          acted = true;
          break;
        }
      }
      if (!acted) {
        acted = applyAction(game, { type: 'tick_timers', deltaMs: 650 }).ok;
      }
    } else if (game.phase === 'resilience_choose_shadow' && game.pendingResilience) {
      if (botIds.has(game.pendingResilience.chooserId)) {
        const a = chooseBotAction(game, game.pendingResilience.chooserId);
        if (a) acted = applyAction(game, a).ok;
      }
    } else if (game.phase === 'night_vote' && game.pendingNight) {
      for (const m of room.members) {
        if (!m.isBot || game.pendingNight.votes[m.id]) continue;
        const a = chooseBotAction(game, m.id);
        if (a && applyAction(game, a).ok) {
          acted = true;
          break;
        }
      }
    } else if (game.phase === 'night_guide' && game.pendingNight) {
      for (const m of room.members) {
        if (!m.isBot) continue;
        const a = chooseBotAction(game, m.id);
        if (a && applyAction(game, a).ok) {
          acted = true;
          break;
        }
      }
    } else if (game.phase === 'night_risk' && game.pendingNight) {
      for (const m of room.members) {
        if (!m.isBot || game.pendingNight.riskDecisions[m.id]) continue;
        const a = chooseBotAction(game, m.id);
        if (a && applyAction(game, a).ok) {
          acted = true;
          break;
        }
      }
    }

    if (acted) {
      broadcast(room);
      scheduleBotStep(room);
    }
  }, 650);
}
