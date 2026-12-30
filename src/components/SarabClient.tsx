'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { applyAction, createGame, getPlayerView } from '@/engine/engine';
import { chooseBotAction } from '@/engine/bot';
import type { GameAction, GameState, PlayerView } from '@/engine/types';
import type { RoomEventPayload, RoomLobbySnapshot } from '@/lib/roomStore';
import { VoiceMeshManager } from '@/lib/voice';
import { BACK_IMAGES, SEAL_IMAGES, SEAL_LABELS, SHADOW_IMAGES, SHADOW_LABELS } from '@/lib/cardMeta';
import { CharacterCard } from './Card';
import { GameTable } from './GameTable';
import { CopyIcon, MicIcon, MicOffIcon, ShareIcon } from './Icons';

type AppScreen = 'home' | 'lobby' | 'role_reveal' | 'game';

const BOT_NAMES = ['سالم', 'نوّارة', 'عمران', 'فطيمة', 'خليفة', 'زينب', 'منصور', 'صالحة', 'بشير', 'مسعودة', 'عيشة'];

export function SarabClient() {
  const [screen, setScreen] = useState<AppScreen>('home');
  const [playerName, setPlayerName] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [botCount, setBotCount] = useState(5);
  const [error, setError] = useState<string | null>(null);
  const [copiedMsg, setCopiedMsg] = useState<string | null>(null);

  // Local mode state
  const [mode, setMode] = useState<'local' | 'online'>('local');
  const localGameRef = useRef<GameState | null>(null);
  const [localView, setLocalView] = useState<PlayerView | null>(null);
  const localSelfId = 'p1';

  // Online mode state
  const [room, setRoom] = useState<RoomLobbySnapshot | null>(null);
  const [onlineSelfId, setOnlineSelfId] = useState<string | null>(null);
  const [onlineView, setOnlineView] = useState<PlayerView | null>(null);
  const sseRef = useRef<EventSource | null>(null);
  const voiceRef = useRef<VoiceMeshManager | null>(null);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [voiceMuted, setVoiceMuted] = useState(true);

  // Role reveal hold state
  const [roleRevealed, setRoleRevealed] = useState(false);

  const activeView = mode === 'local' ? localView : onlineView;
  const activeSelfId = mode === 'local' ? localSelfId : onlineSelfId ?? '';

  // Read ?room=XXXXX query parameter on load for instant WhatsApp invite joins.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const code = params.get('room');
    if (code) {
      setJoinCode(code.toUpperCase().slice(0, 5));
    }
  }, []);

  // Auto-mute WebRTC voice during Night phase.
  useEffect(() => {
    const isNight =
      activeView?.phase === 'night_vote' ||
      activeView?.phase === 'night_guide' ||
      activeView?.phase === 'night_risk';
    voiceRef.current?.setNightMuted(Boolean(isNight));
  }, [activeView?.phase]);

  // Cleanup SSE and WebRTC on unmount.
  useEffect(() => {
    return () => {
      sseRef.current?.close();
      voiceRef.current?.destroy();
    };
  }, []);

  // Local mode paced bot loop (fast, crisp UNO/Baloot pacing — zero 5s spam when player has no yellow card!).
  useEffect(() => {
    if (mode !== 'local' || screen !== 'game') return;
    const timer = setInterval(() => {
      const game = localGameRef.current;
      if (!game || game.phase === 'ended') return;

      let acted = false;
      const bots = game.players.filter((p) => p.id !== localSelfId && p.alive);
      const human = game.players.find((p) => p.id === localSelfId);
      const humanShackled = Boolean(human?.blueCards.some((b) => b.defId === 'shackle'));
      const humanCanYellow = Boolean(human && human.alive && !(human.character.defId === 'mabrouka' && !humanShackled));

      if (game.phase === 'dawn') {
        for (const bot of bots) {
          const a = chooseBotAction(game, bot.id);
          if (a && applyAction(game, a).ok) {
            acted = true;
            break;
          }
        }
      } else if (game.phase === 'turn') {
        const active = game.players[game.activePlayerIndex];
        if (active && active.id !== localSelfId) {
          if (game.pendingOmranReturn?.playerId === active.id) {
            acted = applyAction(game, {
              type: 'omran_return_card',
              playerId: active.id,
              cardInstanceId: game.pendingOmranReturn.drawnIds[0]!,
            }).ok;
          } else {
            const a = chooseBotAction(game, active.id);
            if (a && applyAction(game, a).ok) acted = true;
          }
        }
      } else if (game.phase === 'response_window') {
        // Resolve all bot responses in one clean batch (stop if a bot actually fires Guard Hand so player sees it).
        let botPlayedCounter = false;
        for (const bot of bots) {
          if (game.responsePassedPlayerIds.includes(bot.id)) continue;
          const a = chooseBotAction(game, bot.id);
          if (a && applyAction(game, a).ok) {
            acted = true;
            if (a.type === 'play_card') {
              botPlayedCounter = true;
              break;
            }
          }
        }
        if (!botPlayedCounter && game.phase === 'response_window') {
          const hasGuardHand = Boolean(humanCanYellow && human?.hand.some((c) => c.defId === 'guard-hand'));
          if (hasGuardHand) {
            // Player actually has a playable Guard Hand: keep real 5s window ticking.
            if (applyAction(game, { type: 'tick_timers', deltaMs: 900 }).ok) acted = true;
          } else {
            // Player has no Guard Hand in solo mode: resolve immediately so game flows like UNO/Baloot!
            if (applyAction(game, { type: 'resolve_response_window' }).ok) acted = true;
          }
        }
      } else if (game.phase === 'resilience_window' && game.pendingResilience) {
        let botPlayedLM = false;
        for (const bot of bots) {
          if (game.pendingResilience.passedPlayerIds.includes(bot.id)) continue;
          const a = chooseBotAction(game, bot.id);
          if (a && applyAction(game, a).ok) {
            acted = true;
            if (a.type === 'play_card') {
              botPlayedLM = true;
              break;
            }
          }
        }
        if (!botPlayedLM && game.phase === 'resilience_window' && game.pendingResilience) {
          const isHumanTargetWithLM = Boolean(
            humanCanYellow &&
              game.pendingResilience.targetId === localSelfId &&
              human?.hand.some((c) => c.defId === 'last-moment'),
          );
          if (isHumanTargetWithLM) {
            if (applyAction(game, { type: 'tick_timers', deltaMs: 900 }).ok) acted = true;
          } else {
            if (applyAction(game, { type: 'resolve_resilience_yellow' }).ok) acted = true;
          }
        }
      } else if (game.phase === 'resilience_choose_shadow' && game.pendingResilience) {
        if (game.pendingResilience.chooserId !== localSelfId) {
          const a = chooseBotAction(game, game.pendingResilience.chooserId);
          if (a && applyAction(game, a).ok) acted = true;
        }
      } else if (game.phase === 'night_vote' && game.pendingNight) {
        for (const bot of bots) {
          if (game.pendingNight.votes[bot.id]) continue;
          const a = chooseBotAction(game, bot.id);
          if (a && applyAction(game, a).ok) acted = true;
        }
      } else if (game.phase === 'night_guide' && game.pendingNight) {
        for (const bot of bots) {
          const a = chooseBotAction(game, bot.id);
          if (a && applyAction(game, a).ok) acted = true;
        }
      } else if (game.phase === 'night_risk' && game.pendingNight) {
        for (const bot of bots) {
          if (
            game.pendingNight.riskDecisions[bot.id] ||
            bot.id === game.pendingNight.protectedPlayerId ||
            bot.id === game.pendingNight.wanisSelfProtectedPlayerId
          ) {
            continue;
          }
          const a = chooseBotAction(game, bot.id);
          if (a && applyAction(game, a).ok) acted = true;
        }
      }

      if (acted) {
        setLocalView(getPlayerView(game, localSelfId));
      }
    }, 900);
    return () => clearInterval(timer);
  }, [mode, screen]);

  const startLocalGame = () => {
    setError(null);
    const name = playerName.trim() || 'أنت';
    const players = [
      { id: localSelfId, name },
      ...Array.from({ length: botCount }, (_, i) => ({
        id: `bot${i + 1}`,
        name: BOT_NAMES[i % BOT_NAMES.length]!,
      })),
    ];
    const seed = Math.floor(Math.random() * 0xffffffff);
    const game = createGame({ players, seed });
    localGameRef.current = game;
    setMode('local');
    setRoleRevealed(false);
    setLocalView(getPlayerView(game, localSelfId));
    setScreen('role_reveal');
  };

  const connectRoomStream = useCallback((code: string, pid: string, enableVoice: boolean) => {
    sseRef.current?.close();
    const es = new EventSource(`/api/rooms/${encodeURIComponent(code)}/stream?playerId=${encodeURIComponent(pid)}`);
    sseRef.current = es;

    if (enableVoice) {
      voiceRef.current?.destroy();
      voiceRef.current = new VoiceMeshManager(code, pid);
    }

    es.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data) as RoomEventPayload;
        if (msg.event === 'lobby') {
          setRoom(msg.room);
          if (voiceRef.current) {
            const humans = msg.room.members.filter((m) => !m.isBot).map((m) => m.id);
            void voiceRef.current.connectToPeers(humans);
          }
        } else if (msg.event === 'state') {
          setOnlineView(msg.view);
          setScreen((prev) => (prev === 'lobby' ? 'role_reveal' : prev));
        } else if (msg.event === 'signal') {
          void voiceRef.current?.handleSignal(msg.signal);
        } else if (msg.event === 'error') {
          setError(msg.message);
        }
      } catch {
        // Ignore malformed heartbeat.
      }
    };
  }, []);

  const handleCreateRoom = async () => {
    setError(null);
    try {
      const res = await fetch('/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: playerName.trim() || 'مسافر', voiceEnabled }),
      });
      if (!res.ok) {
        const msg = res.status === 403 ? 'الخادم رفض إنشاء الغرفة (403)' : `تعذّر إنشاء الغرفة (${res.status})`;
        setError(msg);
        return;
      }
      const data = (await res.json()) as { room?: RoomLobbySnapshot; playerId?: string; error?: string };
      if (!data.room || !data.playerId) {
        setError(data.error ?? 'تعذّر إنشاء الغرفة');
        return;
      }
      setMode('online');
      setRoom(data.room);
      setOnlineSelfId(data.playerId);
      setOnlineView(null);
      setScreen('lobby');
      connectRoomStream(data.room.code, data.playerId, voiceEnabled);
    } catch {
      setError('تعذّر الاتصال بخادم الغرف. جرّب اللعب ضد الذكاء الاصطناعي.');
    }
  };

  const handleJoinRoom = async () => {
    setError(null);
    const cleanCode = joinCode.trim().toUpperCase();
    if (cleanCode.length !== 5) {
      setError('أدخل رمز الغرفة المكوّن من 5 أحرف');
      return;
    }
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(cleanCode)}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ intent: 'join', name: playerName.trim() || 'مسافر' }),
      });
      if (!res.ok) {
        setError(`تعذّر الانضمام للغرفة (${res.status})`);
        return;
      }
      const data = (await res.json()) as { room?: RoomLobbySnapshot; playerId?: string; error?: string };
      if (!data.room || !data.playerId) {
        setError(data.error ?? 'تعذّر الانضمام للغرفة');
        return;
      }
      setMode('online');
      setRoom(data.room);
      setOnlineSelfId(data.playerId);
      setOnlineView(null);
      setScreen('lobby');
      connectRoomStream(data.room.code, data.playerId, data.room.voiceEnabled);
    } catch {
      setError('تعذّر الاتصال بالخادم للانضمام إلى الغرفة.');
    }
  };

  const handleStartOnline = async () => {
    if (!room || !onlineSelfId) return;
    setError(null);
    const res = await fetch(`/api/rooms/${encodeURIComponent(room.code)}/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ intent: 'start', playerId: onlineSelfId, fillBots: true }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok && data.error) setError(data.error);
  };

  const handleAddBots = async () => {
    if (!room || !onlineSelfId) return;
    await fetch(`/api/rooms/${encodeURIComponent(room.code)}/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        intent: 'add_bots',
        playerId: onlineSelfId,
        targetTotal: Math.min(12, Math.max(4, room.members.length + 1)),
      }),
    });
  };

  const handleToggleVoice = async () => {
    if (!voiceRef.current) return;
    if (voiceMuted) {
      const ok = await voiceRef.current.enable();
      if (!ok) {
        setError('تعذّر الوصول إلى الميكروفون');
        return;
      }
      voiceRef.current.setUserMuted(false);
      setVoiceMuted(false);
    } else {
      voiceRef.current.setUserMuted(true);
      setVoiceMuted(true);
    }
  };

  const handleGameAction = useCallback(
    (action: GameAction) => {
      setError(null);
      if (mode === 'local') {
        const game = localGameRef.current;
        if (!game) return;
        const res = applyAction(game, action);
        if (!res.ok) {
          setError(res.error ?? 'حركة غير صالحة');
        }
        setLocalView(getPlayerView(game, localSelfId));
        return;
      }
      if (mode === 'online' && room && onlineSelfId) {
        void fetch(`/api/rooms/${encodeURIComponent(room.code)}/action`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ playerId: onlineSelfId, action }),
        })
          .then((r) => r.json())
          .then((data: { ok: boolean; error?: string; view?: PlayerView }) => {
            if (!data.ok && data.error) setError(data.error);
            if (data.view) setOnlineView(data.view);
          })
          .catch(() => setError('انقطع الاتصال بالخادم'));
      }
    },
    [mode, room, onlineSelfId],
  );

  const handleLeave = () => {
    sseRef.current?.close();
    sseRef.current = null;
    voiceRef.current?.destroy();
    voiceRef.current = null;
    setVoiceMuted(true);
    setRoom(null);
    setOnlineSelfId(null);
    setOnlineView(null);
    localGameRef.current = null;
    setLocalView(null);
    setError(null);
    setScreen('home');
  };

  const inviteUrl =
    typeof window !== 'undefined' && room
      ? `${window.location.origin}/?room=${room.code}`
      : '';

  // 1) Home / Start Screen
  if (screen === 'home') {
    return (
      <div className="scene-shell">
        <div className="scene-bg-layer scene-bg-oasis" />
        <main className="scene-content" style={{ justifyContent: 'center', gap: 16 }}>
          <header style={{ textAlign: 'center', display: 'grid', gap: 8 }}>
            <img
              src={BACK_IMAGES.character}
              alt="شعار قافلة سراب"
              style={{
                width: 96,
                height: 144,
                objectFit: 'cover',
                borderRadius: 14,
                margin: '0 auto',
                border: '2.5px solid var(--sand)',
                boxShadow: '0 14px 32px rgba(0,0,0,0.55)',
              }}
            />
            <h1 style={{ fontSize: 48, color: 'var(--parchment)', lineHeight: 1.05, textShadow: '0 4px 16px rgba(0,0,0,0.65)' }}>
              سراب
            </h1>
            <p style={{ margin: 0, color: 'var(--sand)', fontSize: 15, fontWeight: 700 }}>
              قافلة الصحراء · 4 إلى 12 لاعباً · خداع وكشف ظلال
            </p>
          </header>

          <section className="panel" style={{ display: 'grid', gap: 12 }}>
            <label style={{ display: 'grid', gap: 6 }}>
              <span style={{ fontWeight: 700, fontSize: 14, color: 'var(--sand)' }}>اسمك في القافلة</span>
              <input
                id="player-name-input"
                type="text"
                className="input-field"
                placeholder="مثال: سالم"
                value={playerName}
                onChange={(e) => setPlayerName(e.target.value)}
                maxLength={20}
              />
            </label>

            <div style={{ display: 'grid', gap: 6 }}>
              <span style={{ fontWeight: 700, fontSize: 14, color: 'var(--sand)' }}>
                عدد اللاعبين الآليين (لعب فوري): {botCount}
              </span>
              <input
                type="range"
                min={3}
                max={11}
                value={botCount}
                onChange={(e) => setBotCount(Number(e.target.value))}
                style={{ width: '100%', accentColor: 'var(--card-yellow)', minHeight: 32 }}
              />
              <button
                id="start-local-btn"
                type="button"
                className="btn btn-primary btn-full"
                onClick={startLocalGame}
              >
                ابدأ اللعب ضد الذكاء الاصطناعي
              </button>
            </div>

            <div style={{ borderTop: '1px solid rgba(217,182,128,0.22)', paddingTop: 12, display: 'grid', gap: 8 }}>
              <button
                id="create-room-btn"
                type="button"
                className="btn btn-secondary btn-full"
                onClick={() => void handleCreateRoom()}
              >
                إنشاء غرفة أونلاين (رابط واتساب + صوت)
              </button>

              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  id="room-code-input"
                  type="text"
                  className="input-field"
                  placeholder="رمز الغرفة (5 أحرف)"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase().slice(0, 5))}
                  style={{ textAlign: 'center', letterSpacing: 3 }}
                  maxLength={5}
                />
                <button
                  id="join-room-btn"
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => void handleJoinRoom()}
                  style={{ flexShrink: 0 }}
                >
                  انضمام
                </button>
              </div>
            </div>

            {error && (
              <div role="alert" style={{ color: '#ff9d92', fontWeight: 700, textAlign: 'center' }}>
                {error}
              </div>
            )}
          </section>
        </main>
      </div>
    );
  }

  // 2) Online Lobby Screen
  if (screen === 'lobby' && room) {
    const isHost = room.hostId === onlineSelfId;
    const whatsappHref = `https://wa.me/?text=${encodeURIComponent(
      `انضم إليّ في لعبة سراب! رمز الغرفة: ${room.code}\n${inviteUrl}`,
    )}`;

    return (
      <div className="scene-shell">
        <div className="scene-bg-layer scene-bg-day" />
        <main className="scene-content" style={{ justifyContent: 'center', gap: 14 }}>
          <section className="panel" style={{ display: 'grid', gap: 12, textAlign: 'center' }}>
            <h1 style={{ fontSize: 28, color: 'var(--sand)' }}>غرفة القافلة</h1>
            <div
              style={{
                fontSize: 36,
                letterSpacing: 8,
                fontWeight: 800,
                padding: '10px 14px',
                borderRadius: 12,
                background: 'rgba(12,16,36,0.85)',
                border: '2px dashed var(--sand)',
              }}
            >
              {room.code}
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ flex: 1 }}
                onClick={() => {
                  if (typeof navigator !== 'undefined' && navigator.clipboard) {
                    void navigator.clipboard.writeText(inviteUrl);
                    setCopiedMsg('تم نسخ الرابط');
                    setTimeout(() => setCopiedMsg(null), 2000);
                  }
                }}
              >
                <CopyIcon size={16} /> {copiedMsg ?? 'نسخ الرابط'}
              </button>
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-primary"
                style={{ flex: 1, textDecoration: 'none' }}
              >
                <ShareIcon size={16} /> واتساب
              </a>
            </div>

            <button
              type="button"
              className="btn btn-ghost btn-full"
              onClick={() => void handleToggleVoice()}
            >
              {voiceMuted ? <MicOffIcon size={18} /> : <MicIcon size={18} />}
              {voiceMuted ? 'تفعيل صوت WebRTC' : 'الميكروفون مفعّل (اضغط للكتم)'}
            </button>

            <div style={{ display: 'grid', gap: 6, textAlign: 'right' }}>
              <div style={{ fontSize: 13, color: 'var(--sand)', fontWeight: 700 }}>
                اللاعبون ({room.members.length}/12)
              </div>
              {room.members.map((m) => (
                <div
                  key={m.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '8px 10px',
                    borderRadius: 10,
                    background: 'rgba(12,16,36,0.72)',
                  }}
                >
                  <span style={{ fontWeight: 700 }}>{m.name}</span>
                  <span className="badge-chip">
                    {m.isHost ? 'مضيف' : m.isBot ? 'آلي' : 'لاعب'}
                  </span>
                </div>
              ))}
            </div>

            {isHost ? (
              <div style={{ display: 'grid', gap: 8 }}>
                <button type="button" className="btn btn-secondary btn-full" onClick={() => void handleAddBots()}>
                  إضافة لاعب آلي
                </button>
                <button type="button" className="btn btn-primary btn-full" onClick={() => void handleStartOnline()}>
                  بدء المباراة ({room.members.length < 4 ? 'تُكمَّل بآليين إلى 4' : 'جاهز'})
                </button>
              </div>
            ) : (
              <div style={{ color: 'var(--sand)', fontWeight: 700 }}>
                بانتظار المضيف لبدء المباراة...
              </div>
            )}

            <button type="button" className="btn btn-ghost btn-full" onClick={handleLeave}>
              مغادرة الغرفة
            </button>
            {error && <div style={{ color: '#ff9d92', fontWeight: 700 }}>{error}</div>}
          </section>
        </main>
      </div>
    );
  }

  // 3) Role Reveal Screen (press-and-hold OR toggle button)
  if (screen === 'role_reveal' && activeView) {
    const me = activeView.players.find((p) => p.id === activeSelfId);
    if (!me) return null;
    const isMirage = Boolean(me.isMirageAlly);

    return (
      <div className="scene-shell">
        <div className="scene-bg-layer scene-bg-night" style={{ opacity: 1 }} />
        <main className="scene-content" style={{ justifyContent: 'center', alignItems: 'center', gap: 16 }}>
          <h1 style={{ fontSize: 30, color: 'var(--sand)' }}>كشف دورك السرّي</h1>
          {roleRevealed ? (
            <div style={{ display: 'grid', justifyItems: 'center', gap: 12 }}>
              <CharacterCard characterId={me.characterId} />
              <div className="panel" style={{ textAlign: 'center', width: '100%', display: 'grid', gap: 8 }}>
                <div style={{ fontSize: 18, fontWeight: 800, color: isMirage ? '#c7a4f5' : 'var(--sand)' }}>
                  {isMirage ? 'تحمل ظل سراب — أنت مع فريق السراب' : 'أنت مع القافلة (تحقّق من ظلالك)'}
                </div>
                <div className="self-shadows-row" aria-label="ظلالك الستة">
                  {me.shadows.map((s, idx) => {
                    const kind = s.kind ?? 'human';
                    const shortLabel =
                      kind === 'mirage'
                        ? 'سراب'
                        : kind === 'guide'
                          ? 'دليل'
                          : kind === 'tracker'
                            ? 'قصّاص'
                            : 'مسافر';
                    return (
                      <div
                        key={s.id}
                        className={[
                          'self-shadow-tile',
                          kind === 'mirage' ? 'self-shadow-tile--mirage' : '',
                          kind === 'guide' ? 'self-shadow-tile--guide' : '',
                          kind === 'tracker' ? 'self-shadow-tile--tracker' : '',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                        title={SHADOW_LABELS[kind]}
                      >
                        <img src={SHADOW_IMAGES[kind]} alt={SHADOW_LABELS[kind]} />
                        <span className="self-shadow-num">{idx + 1}</span>
                        {s.seal && (
                          <span className="self-shadow-seal" title={SEAL_LABELS[s.seal]}>
                            <img src={SEAL_IMAGES[s.seal]} alt={SEAL_LABELS[s.seal]} />
                          </span>
                        )}
                        <span className="self-shadow-tag">{shortLabel}</span>
                      </div>
                    );
                  })}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  أنت وحدك ترى رسمات ظلالك الستة ويمكنك إعادة ترتيبها في الطاولة.
                </div>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="btn btn-secondary"
              style={{
                width: 220,
                height: 300,
                borderRadius: 18,
                flexDirection: 'column',
                padding: 16,
                borderWidth: 3,
                borderColor: 'var(--sand)',
                backgroundImage: `linear-gradient(180deg, rgba(20,26,51,0.7), rgba(20,26,51,0.9)), url('${BACK_IMAGES.character}')`,
                backgroundSize: 'cover',
              }}
              onPointerDown={() => setRoleRevealed(true)}
              onPointerUp={() => setRoleRevealed(false)}
              onPointerLeave={() => setRoleRevealed(false)}
              onClick={() => setRoleRevealed(true)}
            >
              <span style={{ fontSize: 19, color: 'var(--parchment)' }}>اضغط مطولاً لترى</span>
              <span style={{ fontSize: 13, color: 'var(--sand)' }}>تأكد أنه لا ينظر أحد لشاشتك</span>
            </button>
          )}

          <button
            id="enter-table-btn"
            type="button"
            className="btn btn-primary btn-full"
            onClick={() => setScreen('game')}
          >
            ادخل إلى الطاولة
          </button>
        </main>
      </div>
    );
  }

  // 4) Active Game Table Screen
  if (activeView) {
    return (
      <GameTable
        view={activeView}
        selfId={activeSelfId}
        onAction={handleGameAction}
        roomCode={mode === 'online' ? room?.code : undefined}
        voiceEnabled={mode === 'online' && Boolean(room?.voiceEnabled)}
        voiceMuted={voiceMuted}
        onToggleVoiceMute={() => void handleToggleVoice()}
        onLeave={handleLeave}
        onRestart={mode === 'local' ? startLocalGame : undefined}
        statusMessage={error}
      />
    );
  }

  return null;
}
