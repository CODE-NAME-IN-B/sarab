'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getCardDef, getCharacterDef } from '@/engine/data';
import type { CardDefId, CardInstance, GameAction, PlayerPublicView, PlayerView } from '@/engine/types';
import { sarabAudio } from '@/lib/audio';
import { BACK_IMAGES, CARD_TEXT, SEAL_IMAGES, SEAL_LABELS, SHADOW_IMAGES, SHADOW_LABELS } from '@/lib/cardMeta';
import { CharacterCard, DeckCard, ShadowFlipCard } from './Card';
import {
  BoneIcon,
  CloseIcon,
  DinarIcon,
  EyeIcon,
  FootprintIcon,
  MicIcon,
  MicOffIcon,
  MoonIcon,
  RopeIcon,
  ShieldIcon,
  SoundIcon,
} from './Icons';
import { YellowRing } from './YellowRing';

interface GameTableProps {
  view: PlayerView;
  selfId: string;
  onAction: (action: GameAction) => void;
  roomCode?: string;
  voiceEnabled?: boolean;
  voiceMuted?: boolean;
  onToggleVoiceMute?: () => void;
  onLeave: () => void;
  onRestart?: () => void;
  statusMessage?: string | null;
}

/** Places 1..11 opponents around an authentic top horseshoe arc of an oval card table. */
function getArcPosition(index: number, total: number): { left: string; top: string } {
  if (total === 1) return { left: '50%', top: '16%' };
  // Spread smoothly from right (20deg) over top (90deg) to left (160deg) — or slightly wider for 6+.
  const startDeg = total <= 3 ? 28 : total <= 6 ? 16 : 8;
  const endDeg = 180 - startDeg;
  const t = index / (total - 1);
  const angleRad = ((startDeg + t * (endDeg - startDeg)) * Math.PI) / 180;
  const rx = total <= 4 ? 38 : 42;
  const ry = total <= 4 ? 34 : 38;
  const cx = 50;
  const cy = 50;
  const left = cx + rx * Math.cos(angleRad);
  const top = cy - ry * Math.sin(angleRad) + 2;
  return { left: `${left.toFixed(1)}%`, top: `${top.toFixed(1)}%` };
}

export function GameTable({
  view,
  selfId,
  onAction,
  roomCode,
  voiceEnabled = false,
  voiceMuted = true,
  onToggleVoiceMute,
  onLeave,
  onRestart,
  statusMessage,
}: GameTableProps) {
  const me = useMemo(() => view.players.find((p) => p.id === selfId), [view.players, selfId]);
  const opponents = useMemo(() => view.players.filter((p) => p.id !== selfId), [view.players, selfId]);
  const activePlayer = useMemo(
    () => view.players.find((p) => p.id === view.activePlayerId),
    [view.players, view.activePlayerId],
  );
  const isNight =
    view.phase === 'night_vote' || view.phase === 'night_guide' || view.phase === 'night_risk';
  const isMyTurn = view.phase === 'turn' && view.activePlayerId === selfId;
  const hasPlayedThisTurn = Boolean(view.selfTurn?.playedCardThisTurn);
  const hasDrewThisTurn = Boolean(view.selfTurn?.drewThisTurn);
  const canDrawNow = isMyTurn && !hasPlayedThisTurn && !hasDrewThisTurn && view.deckCount > 0;

  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [swapFirstTargetId, setSwapFirstTargetId] = useState<string | null>(null);
  const [saddlebagTargetId, setSaddlebagTargetId] = useState<string | null>(null);
  const [untieTargetId, setUntieTargetId] = useState<string | null>(null);
  const [dinarPeekMode, setDinarPeekMode] = useState(false);
  const [inspectCard, setInspectCard] = useState<CardInstance | null>(null);
  const [inspectCharId, setInspectCharId] = useState<PlayerPublicView['characterId'] | null>(null);
  const [showLog, setShowLog] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [showShadowsModal, setShowShadowsModal] = useState(false);
  const [reorderPickIdx, setReorderPickIdx] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [sfxMuted, setSfxMuted] = useState(false);
  const [stampedPlayerId, setStampedPlayerId] = useState<string | null>(null);
  const [nightVotePickedId, setNightVotePickedId] = useState<string | null>(null);
  const [riskShadowModal, setRiskShadowModal] = useState(false);
  const [yellowDisplayMs, setYellowDisplayMs] = useState(5000);
  const [lastPlayedCard, setLastPlayedCard] = useState<{ defId: CardDefId; seq: number; actorName: string } | null>(null);

  const lastEventSeqRef = useRef(0);
  const prevIsMyTurnRef = useRef(false);

  const selectedCard = useMemo(
    () => me?.hand?.find((c) => c.instanceId === selectedCardId) ?? null,
    [me?.hand, selectedCardId],
  );
  const selectedDef = selectedCard ? getCardDef(selectedCard.defId) : null;

  const showToast = (msg: string) => setToast(msg);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2400);
    return () => clearTimeout(t);
  }, [toast]);

  // Subtle chime + clear mental reset whenever turn transitions to YOU.
  useEffect(() => {
    if (isMyTurn && !prevIsMyTurnRef.current) {
      sarabAudio.playYourTurn();
    }
    prevIsMyTurnRef.current = isMyTurn;
  }, [isMyTurn]);

  // Phase 4: Ambient desert night music.
  useEffect(() => {
    if (isNight) sarabAudio.startNightMusic();
    else sarabAudio.stopNightMusic();
    return () => sarabAudio.stopNightMusic();
  }, [isNight]);

  // Reset per-phase pickers cleanly.
  useEffect(() => {
    if (view.phase !== 'turn') {
      setSelectedCardId(null);
      setSwapFirstTargetId(null);
      setSaddlebagTargetId(null);
      setUntieTargetId(null);
      setDinarPeekMode(false);
    }
    if (view.phase !== 'night_vote') setNightVotePickedId(null);
    if (view.phase !== 'night_risk') setRiskShadowModal(false);
  }, [view.phase]);

  // Shared 5-second countdown visual.
  useEffect(() => {
    if (view.phase !== 'response_window' && view.phase !== 'resilience_window') return;
    setYellowDisplayMs(5000);
    const interval = setInterval(() => {
      setYellowDisplayMs((prev) => Math.max(0, prev - 100));
    }, 100);
    return () => clearInterval(interval);
  }, [view.phase, view.stackDepth, view.resilienceTargetId]);

  // Event-driven audio, card throw display, and trace stamp FX.
  useEffect(() => {
    const newEvents = view.events.filter((e) => e.seq > lastEventSeqRef.current);
    if (newEvents.length === 0) return;
    lastEventSeqRef.current = newEvents[newEvents.length - 1]!.seq;

    for (const ev of newEvents) {
      if (ev.type === 'card_played' && typeof ev.meta?.cardId === 'string') {
        const actorName = view.players.find((p) => p.id === ev.actorId)?.name ?? '';
        setLastPlayedCard({ defId: ev.meta.cardId as CardDefId, seq: ev.seq, actorName });
        sarabAudio.playCardSnap();
      } else if (ev.type === 'cards_drawn') {
        sarabAudio.playDraw();
      } else if (ev.type === 'trace_placed' && ev.targetId) {
        sarabAudio.playTraceStamp();
        setStampedPlayerId(ev.targetId);
        setTimeout(() => setStampedPlayerId(null), 380);
      } else if (ev.type === 'shadow_revealed') {
        sarabAudio.playShadowFlip(ev.meta?.kind === 'mirage');
      } else if (ev.type === 'game_ended') {
        sarabAudio.playVictory();
      }
    }
  }, [view.events, view.players]);

  if (!me) return null;

  const isShackled = me.blueCards.some((b) => b.defId === 'shackle');
  const latestEvent = view.events[view.events.length - 1]?.publicMessage ?? 'بدأت القافلة رحلتها...';

  // Yellow window check (online always shows to everyone; solo auto-skips when you have no yellow!).
  const guardHandCard = me.hand?.find((c) => c.defId === 'guard-hand');
  const lastMomentCard = me.hand?.find((c) => c.defId === 'last-moment');
  const canGuardHand = Boolean(
    guardHandCard && view.phase === 'response_window' && !(me.characterId === 'mabrouka' && !isShackled),
  );
  const canLastMoment = Boolean(
    lastMomentCard &&
      view.phase === 'resilience_window' &&
      view.resilienceTargetId === selfId &&
      !(me.characterId === 'mabrouka' && !isShackled),
  );
  const showYellowBar =
    (view.phase === 'response_window' && (Boolean(roomCode) || canGuardHand)) ||
    (view.phase === 'resilience_window' && (Boolean(roomCode) || canLastMoment));

  const getTargetBlockReason = (target: PlayerPublicView): string | null => {
    if (!target.alive && selectedDef?.id !== 'oasis-breath') return 'اللاعب خارج اللعبة';
    if (dinarPeekMode) {
      return target.shadows.some((s) => !s.revealed) ? null : 'كل ظلال هذا اللاعب مكشوفة';
    }
    if (!selectedDef) return null;
    if (selectedDef.id === 'oasis-breath') {
      if (me.dinars < 7) return 'تحتاج نفَس الواحة إلى 7 دنانير ملح';
      if (target.alive) return 'اللاعب ما زال حيّاً';
      const revHumans = target.shadows.filter((s) => s.revealed && s.kind !== 'mirage').length;
      if (revHumans < 2) return 'لا يملك ظلين بشريين مكشوفين أو خرج بسراب';
      return null;
    }
    if (selectedDef.id === 'dinar-card' && target.characterId === 'darwish') {
      return 'لا يمكن اختيار الدرويش هدفاً لدينار الملح';
    }
    if (selectedDef.id === 'rope' && target.characterId === 'fatima' && !target.blueCards.some((b) => b.defId === 'shackle')) {
      return 'فطيمة الخيّاطة لا تُربط بالحبل';
    }
    if (selectedDef.id === 'wind' && target.characterId === 'wanis' && !target.blueCards.some((b) => b.defId === 'shackle')) {
      return 'آثار ونيس لا تُمحى إلا بوجود القيد عليه';
    }
    if (selectedDef.id === 'untie' && target.blueCards.length === 0) {
      return 'لا توجد أوراق زرقاء أمام هذا اللاعب';
    }
    if (selectedDef.id === 'mirror' && target.handCount < 8) {
      return 'الهدف يحمل أقل من 8 أوراق في يده';
    }
    if (
      selectedDef.id === 'swap' &&
      !swapFirstTargetId &&
      target.characterId === 'bashir' &&
      !target.blueCards.some((b) => b.defId === 'shackle')
    ) {
      return 'بشير الضرير لا تُسرق يده ولا تُنقل';
    }
    if (selectedDef.id === 'swap' && swapFirstTargetId === target.id) {
      return 'اختر لاعباً ثانياً مختلفاً';
    }
    return null;
  };

  const handleOpponentClick = (target: PlayerPublicView) => {
    if (view.phase === 'dawn') {
      if (!me.isMirageAlly) {
        showToast('السراب وحدهم يضعون العظمة عند الفجر');
        return;
      }
      onAction({ type: 'dawn_place_bone', actorId: selfId, targetId: target.id });
      return;
    }
    if (view.phase === 'night_vote') {
      setNightVotePickedId(target.id);
      onAction({ type: 'night_vote', playerId: selfId, targetId: target.id });
      showToast(`لمست اسم ${target.name}`);
      return;
    }
    if (view.phase === 'night_guide') {
      onAction({ type: 'night_guide_protect', playerId: selfId, targetId: target.id });
      showToast(`حماية ${target.name}`);
      return;
    }
    if (dinarPeekMode) {
      const hidden = target.shadows.find((s) => !s.revealed);
      if (!hidden) {
        showToast('كل ظلال هذا اللاعب مكشوفة');
        return;
      }
      onAction({ type: 'use_dinar_peek', playerId: selfId, targetId: target.id, shadowId: hidden.id });
      setDinarPeekMode(false);
      return;
    }
    if (!selectedCard || !selectedDef) {
      setInspectCharId(target.characterId);
      return;
    }
    const reason = getTargetBlockReason(target);
    if (reason) {
      showToast(reason);
      return;
    }
    if (selectedDef.id === 'saddlebag') {
      setSaddlebagTargetId(target.id);
      return;
    }
    if (selectedDef.id === 'untie') {
      setUntieTargetId(target.id);
      return;
    }
    if (selectedDef.id === 'swap') {
      if (!swapFirstTargetId) {
        setSwapFirstTargetId(target.id);
        showToast(`الآن اختر من يستلم يد ${target.name}`);
        return;
      }
      onAction({
        type: 'play_card',
        playerId: selfId,
        cardInstanceId: selectedCard.instanceId,
        targetId: swapFirstTargetId,
        secondaryTargetId: target.id,
      });
      setSelectedCardId(null);
      setSwapFirstTargetId(null);
      return;
    }
    onAction({
      type: 'play_card',
      playerId: selfId,
      cardInstanceId: selectedCard.instanceId,
      targetId: target.id,
    });
    setSelectedCardId(null);
  };

  // Single crystal-clear Arabic turn cue ribbon.
  let ribbonText = '';
  let ribbonTone: 'mine' | 'wait' | 'night' | 'action' = 'wait';
  if (view.phase === 'dawn') {
    if (me.isMirageAlly) {
      ribbonText = 'أنت من السراب — المس لاعباً لوضع العظمة وبدء اللعبة';
      ribbonTone = 'mine';
    } else {
      ribbonText = 'الفجر: يتعارف السراب ويضعون العظمة...';
      ribbonTone = 'wait';
    }
  } else if (isNight) {
    ribbonTone = 'night';
    ribbonText =
      view.phase === 'night_vote'
        ? 'ليلة السراب: المس صورة لاعب (الجميع يلمس)'
        : view.phase === 'night_guide'
          ? 'حماية الليل: الدليل يحمي لاعباً آخر'
          : 'قرار النجاة: اختر «اكشف ظلاً» أو «خاطر»';
  } else if (view.phase === 'resilience_choose_shadow') {
    ribbonTone = view.resilienceChooserId === selfId ? 'action' : 'wait';
    ribbonText =
      view.resilienceChooserId === selfId
        ? 'اكتمل الثبات! اختر ظلاً لكشفه'
        : 'جاري اختيار ظل لكشفه...';
  } else if (canGuardHand) {
    ribbonTone = 'action';
    ribbonText = 'يمكنك لعب «يد الحارس» لإلغاء الورقة الآن!';
  } else if (canLastMoment) {
    ribbonTone = 'action';
    ribbonText = 'اكتمل ثباتك! العب «آخر لحظة» الآن أو تخطَّ';
  } else if (dinarPeekMode) {
    ribbonTone = 'mine';
    ribbonText = 'المس لاعباً لدفع دينار وفحص ظل مخفي له';
  } else if (selectedDef) {
    ribbonTone = 'mine';
    ribbonText = `المس لاعباً مضاءً بالأصفر للعب «${selectedDef.name}»`;
  } else if (isMyTurn) {
    ribbonTone = 'mine';
    ribbonText = hasPlayedThisTurn
      ? 'دورك — العب ورقة أخرى أو اضغط «إنهاء الدور»'
      : 'دورك الآن! العب ورقة أو المس الكومة للسحب';
  } else {
    ribbonTone = 'wait';
    ribbonText = `دور ${activePlayer?.name ?? '...'} — راقب الطاولة`;
  }

  // Victory / End Screen.
  if (view.phase === 'ended') {
    const caravanWon = view.winner === 'caravan';
    return (
      <div className="scene-shell">
        <div className="scene-bg-layer scene-bg-oasis" />
        <main className="scene-content" style={{ justifyContent: 'center', gap: 14 }}>
          <section className="panel" style={{ textAlign: 'center', display: 'grid', gap: 12 }}>
            <h1 style={{ fontSize: 34, color: caravanWon ? 'var(--sand)' : '#c7a4f5' }}>
              {caravanWon ? 'انتصرت القافلة!' : 'انتصر السراب!'}
            </h1>
            <p style={{ margin: 0, fontSize: 15, color: 'var(--parchment)' }}>
              {view.winReason === 'all_mirage_revealed'
                ? 'كُشفت كل ظلال السراب قبل فوات الأوان.'
                : view.winReason === 'mutual_rope_elimination'
                  ? 'خرج آخر بشري وآخر سراب مربوطين بالحبل معاً.'
                  : 'لم يبقَ مسافر بشري حي في القافلة.'}
            </p>
            <div style={{ display: 'grid', gap: 8, textAlign: 'right' }}>
              {view.players.map((p) => (
                <div
                  key={p.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    padding: '8px 10px',
                    borderRadius: 10,
                    background: 'rgba(12, 16, 36, 0.72)',
                    border: '1px solid rgba(217, 182, 128, 0.25)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <img
                      src={`/${getCharacterDef(p.characterId).image}`}
                      alt={p.name}
                      style={{ width: 34, height: 34, borderRadius: 8, objectFit: 'cover' }}
                    />
                    <div>
                      <div style={{ fontWeight: 800 }}>{p.name}</div>
                      <div style={{ fontSize: 12, color: 'var(--sand)' }}>{p.characterName}</div>
                    </div>
                  </div>
                  <span className={`badge-chip ${p.alive ? 'badge-chip--blue' : 'badge-chip--red'}`}>
                    {p.alive ? 'نجا' : 'خرج'}
                  </span>
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              {onRestart && (
                <button type="button" className="btn btn-primary btn-full" onClick={onRestart}>
                  جولة جديدة
                </button>
              )}
              <button type="button" className="btn btn-secondary btn-full" onClick={onLeave}>
                الرئيسية
              </button>
            </div>
            <button type="button" className="btn btn-ghost btn-full" onClick={() => setShowLog(true)}>
              عرض سجل المباراة
            </button>
          </section>
        </main>
      </div>
    );
  }

  const remainingToBreak = Math.max(0, me.resilience - me.traceTotal);
  const myDanger = remainingToBreak <= 2 && me.traceTotal > 0;
  const handCards = me.hand ?? [];
  const lastPlayedDef = lastPlayedCard ? getCardDef(lastPlayedCard.defId) : null;

  return (
    <div className={`scene-shell table-shell ${isNight ? 'scene-shell--night' : ''}`}>
      <div className="scene-bg-layer scene-bg-day" />
      <div className="scene-bg-layer scene-bg-night" />

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}

      <main className="table-content">
        {/* 1. Slim Top HUD Bar */}
        <header className="table-topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span className="badge-chip">{roomCode ? `غرفة ${roomCode}` : 'ضد الآليين'}</span>
            <span className={`badge-chip ${isNight ? 'badge-chip--purple' : ''}`}>
              {isNight && <MoonIcon size={12} />}
              {isNight ? 'ليل' : `دور ${view.turn}`}
            </span>
            {view.ropeLink && (
              <span className="badge-chip badge-chip--blue">
                <RopeIcon size={11} /> مربوطان
              </span>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <button
              type="button"
              className="icon-btn"
              onClick={() => setShowHelp(true)}
              aria-label="كيف ألعب"
              title="كيف ألعب؟"
            >
              ؟
            </button>
            {voiceEnabled && onToggleVoiceMute && (
              <button
                type="button"
                className="icon-btn"
                onClick={onToggleVoiceMute}
                aria-label={isNight || voiceMuted ? 'الصوت مكتوم' : 'كتم الميكروفون'}
              >
                {isNight || voiceMuted ? <MicOffIcon size={16} /> : <MicIcon size={16} />}
              </button>
            )}
            <button
              type="button"
              className="icon-btn"
              onClick={() => {
                const next = !sfxMuted;
                setSfxMuted(next);
                sarabAudio.setMuted(next);
              }}
              aria-label={sfxMuted ? 'تشغيل المؤثرات' : 'كتم المؤثرات'}
            >
              <SoundIcon size={16} />
            </button>
            <button type="button" className="icon-btn" onClick={onLeave}>
              خروج
            </button>
          </div>
        </header>

        {statusMessage && (
          <div style={{ textAlign: 'center', fontSize: 12, color: '#ff9d92', fontWeight: 700 }}>
            {statusMessage}
          </div>
        )}

        {/* 2. True Oval Campfire Card Table Arena */}
        <section className="oval-arena" aria-label="طاولة سراب">
          <div className="oval-mat" />

          {/* Opponents arranged around the horseshoe arc */}
          {opponents.map((opp, idx) => {
            const pos = getArcPosition(idx, opponents.length);
            const isActive = view.activePlayerId === opp.id && view.phase === 'turn';
            const reason = selectedCard || dinarPeekMode ? getTargetBlockReason(opp) : null;
            const targetable = Boolean(
              (view.phase === 'dawn' && me.isMirageAlly && opp.alive) ||
                view.phase === 'night_vote' ||
                (view.phase === 'night_guide' && opp.alive) ||
                ((selectedCard || dinarPeekMode) && !reason),
            );
            const dimmed = Boolean((selectedCard || dinarPeekMode) && reason);
            const isStamped = stampedPlayerId === opp.id;
            const oppDanger = opp.resilience - opp.traceTotal <= 2 && opp.traceTotal > 0;
            const dense = opponents.length >= 7;

            return (
              <button
                key={opp.id}
                type="button"
                onClick={() => handleOpponentClick(opp)}
                style={{ left: pos.left, top: pos.top }}
                className={[
                  'arc-seat',
                  dense ? 'arc-seat--dense' : '',
                  isActive ? 'arc-seat--active' : '',
                  targetable ? 'arc-seat--targetable' : '',
                  dimmed ? 'arc-seat--dim' : '',
                  !opp.alive ? 'arc-seat--dead' : '',
                  opp.isMirageAlly ? 'arc-seat--mirage-ally' : '',
                  isStamped ? 'anim-trace' : '',
                  oppDanger ? 'anim-resilience-danger' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                aria-label={`${opp.name} ${opp.traceTotal}/${opp.resilience}`}
              >
                <div className="arc-avatar-wrap">
                  <img src={`/${getCharacterDef(opp.characterId).image}`} alt={opp.characterName} />
                  {isActive && <span className="arc-turn-dot">دوره</span>}
                  {nightVotePickedId === opp.id && view.phase === 'night_vote' && (
                    <span className="arc-turn-dot">✓</span>
                  )}
                  <span className="arc-status-badge" title="الآثار/الثبات">
                    {opp.traceTotal}/{opp.resilience}
                  </span>
                  <span className="arc-dinars-badge" title="الدنانير">
                    {opp.dinars}
                  </span>
                </div>
                <div className="arc-seat-pill">
                  <div className="arc-seat-name">{opp.name}</div>
                  <div className="arc-seat-sub">
                    <span>{opp.handCount} ورق</span>
                    {opp.hasBone && <BoneIcon size={10} />}
                    {opp.hasShield && <ShieldIcon size={10} />}
                    {opp.blueCards.length > 0 && <RopeIcon size={10} />}
                  </div>
                  <div className="micro-shadows">
                    {opp.shadows.map((s) => (
                      <span
                        key={s.id}
                        className={[
                          'micro-sh',
                          s.revealed ? (s.kind === 'mirage' ? 'micro-sh--mirage' : 'micro-sh--human') : '',
                          !s.revealed && s.kind ? 'micro-sh--known' : '',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                        title={s.kind ? SHADOW_LABELS[s.kind] : 'ظل مخفي'}
                      />
                    ))}
                  </div>
                </div>
              </button>
            );
          })}

          {/* Center Mat: Draw Deck + Last Played Card + Event Line */}
          <div className="table-center-hub">
            <div className="center-piles">
              <button
                type="button"
                className={`center-pile-btn ${canDrawNow ? 'center-pile-btn--draw-ready' : ''}`}
                disabled={!canDrawNow}
                onClick={() => onAction({ type: 'draw_two', playerId: selfId })}
                aria-label="اسحب ورقتين"
              >
                <img src={BACK_IMAGES.deck} alt="كومة السحب" />
                {canDrawNow && <span className="pile-draw-tag">اسحب</span>}
                <span className="pile-count">{view.deckCount}</span>
              </button>

              <div className="played-card-slot" aria-label="آخر ورقة لُعبت">
                {lastPlayedDef ? (
                  <div key={lastPlayedCard!.seq} className="played-card-face">
                    <img src={`/${lastPlayedDef.image}`} alt={lastPlayedDef.name} />
                    <span className="played-card-caption">{lastPlayedDef.name}</span>
                  </div>
                ) : (
                  <span>الطاولة</span>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <button type="button" className="center-event-btn" onClick={() => setShowLog(true)}>
                {latestEvent}
              </button>
              <span className="badge-chip badge-chip--red">حرق {view.burnCount}</span>
            </div>
          </div>

          {/* Non-shifting inline overlays inside the arena */}
          {showYellowBar && (
            <div className="table-overlay-bar">
              <YellowRing
                remainingMs={yellowDisplayMs}
                label={
                  view.phase === 'response_window'
                    ? 'مهلة ردّ لحظية'
                    : 'مهلة اكتمال الثبات'
                }
                canPlayYellow={canGuardHand || canLastMoment}
                yellowButtonLabel={view.phase === 'response_window' ? 'يد الحارس' : 'آخر لحظة'}
                onPlayYellow={() => {
                  if (canGuardHand && guardHandCard) {
                    onAction({ type: 'play_card', playerId: selfId, cardInstanceId: guardHandCard.instanceId });
                  } else if (canLastMoment && lastMomentCard) {
                    onAction({ type: 'play_card', playerId: selfId, cardInstanceId: lastMomentCard.instanceId });
                  }
                }}
                onSkip={() => {
                  if (view.phase === 'response_window') {
                    onAction({ type: 'pass_response', playerId: selfId });
                  } else {
                    onAction({ type: 'pass_resilience_yellow', playerId: selfId });
                  }
                }}
              />
            </div>
          )}

          {view.phase === 'resilience_choose_shadow' && view.resilienceTargetId && (
            <div className="table-overlay-bar panel" style={{ padding: 10, textAlign: 'center' }}>
              <div style={{ fontWeight: 800, fontSize: 13, marginBottom: 6 }}>
                {view.resilienceChooserId === selfId ? 'اختر ظلاً لكشفه:' : 'انتظر اختيار ظل لكشفه...'}
              </div>
              {view.resilienceChooserId === selfId && (
                <div style={{ display: 'flex', justifyContent: 'center', gap: 6, flexWrap: 'wrap' }}>
                  {view.players
                    .find((p) => p.id === view.resilienceTargetId)
                    ?.shadows.filter((s) => !s.revealed)
                    .map((s) => (
                      <ShadowFlipCard
                        key={s.id}
                        revealed={false}
                        kind={s.kind}
                        size="md"
                        selectable
                        onClick={() =>
                          onAction({ type: 'choose_resilience_shadow', playerId: selfId, shadowId: s.id })
                        }
                      />
                    ))}
                </div>
              )}
            </div>
          )}

          {isNight && (
            <div className="table-overlay-bar panel" style={{ padding: 10, borderColor: '#a982e3', display: 'grid', gap: 6 }}>
              {view.phase === 'night_vote' && view.night?.mirageVotes && (
                <div style={{ fontSize: 12, color: '#dfc9ff', fontWeight: 700, textAlign: 'center' }}>
                  تصويت السراب:{' '}
                  {Object.values(view.night.mirageVotes)
                    .map((tid) => view.players.find((p) => p.id === tid)?.name)
                    .filter(Boolean)
                    .join('، ') || 'بانتظارهم'}
                </div>
              )}
              {view.phase === 'night_risk' && (
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-full"
                    style={{ minHeight: 42 }}
                    onClick={() => setRiskShadowModal(true)}
                  >
                    اكشف ظلاً
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger btn-full"
                    style={{ minHeight: 42 }}
                    onClick={() => onAction({ type: 'night_risk_decision', playerId: selfId, decision: 'risk' })}
                  >
                    خاطر
                  </button>
                </div>
              )}
              {view.phase === 'night_guide' && me.characterId === 'wanis' && !me.onceAbilityUsed && !isShackled && (
                <button
                  type="button"
                  className="btn btn-secondary btn-full"
                  style={{ minHeight: 40 }}
                  onClick={() => onAction({ type: 'night_wanis_protect', playerId: selfId })}
                >
                  حماية نفسك (ونيس)
                </button>
              )}
              <button
                type="button"
                className="btn btn-ghost btn-full"
                style={{ minHeight: 36, fontSize: 12 }}
                onClick={() => {
                  if (view.phase === 'night_vote') onAction({ type: 'night_finalize_votes' });
                  if (view.phase === 'night_guide') onAction({ type: 'night_finalize_protection' });
                  if (view.phase === 'night_risk') onAction({ type: 'night_finalize_risk' });
                }}
              >
                إنهاء مرحلة الليل الآن
              </button>
            </div>
          )}
        </section>

        {/* 3. Fixed Bottom Player Dock (always visible at thumb height!) */}
        <section
          className={[
            'player-dock',
            isMyTurn ? 'player-dock--my-turn' : '',
            myDanger ? 'anim-resilience-danger' : '',
            stampedPlayerId === selfId ? 'anim-trace' : '',
          ]
            .filter(Boolean)
            .join(' ')}
        >
          {/* Clear Turn Ribbon */}
          <div className={`turn-ribbon turn-ribbon--${ribbonTone}`}>{ribbonText}</div>

          {/* Compact Self Strip: Avatar + Resilience Footprints + Dinars + 6 Shadows */}
          <div className="self-strip">
            <button
              type="button"
              className="self-id-btn"
              onClick={() => setInspectCharId(me.characterId)}
            >
              <img
                src={`/${getCharacterDef(me.characterId).image}`}
                alt={me.characterName}
                className="self-avatar"
              />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 800, fontSize: 13, lineHeight: 1.1 }}>{me.characterName}</div>
                <div className="footprint-bar">
                  {Array.from({ length: Math.min(10, me.resilience) }).map((_, i) => (
                    <span key={i} className={i < me.traceTotal ? 'fp-on' : 'fp-off'}>
                      <FootprintIcon size={11} />
                    </span>
                  ))}
                  <span style={{ marginInlineStart: 3, fontSize: 11, fontWeight: 800, color: 'var(--sand)' }}>
                    {me.traceTotal}/{me.resilience}
                  </span>
                </div>
              </div>
            </button>

            <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
              <button
                type="button"
                className="badge-chip"
                onClick={() => setShowShadowsModal(true)}
                style={{ cursor: 'pointer', border: '1px solid rgba(217,182,128,0.45)', padding: '3px 7px' }}
              >
                رتّب ظلالك
              </button>
              <span className="badge-chip badge-chip--yellow" style={{ fontSize: 12, padding: '2px 7px' }}>
                <DinarIcon size={12} /> {me.dinars}
              </span>
              {me.hasBone && (
                <span className="badge-chip badge-chip--yellow">
                  <BoneIcon size={11} />
                </span>
              )}
              {me.hasShield && (
                <span className="badge-chip badge-chip--blue">
                  <ShieldIcon size={11} />
                </span>
              )}
            </div>
          </div>

          {/* Your Own 6 Shadow Cards — Real Artwork Always Visible ONLY To You (tap to inspect/reorder) */}
          <div className="self-shadows-row" aria-label="ظلالك الستة (اضغط للترتيب)">
            {me.shadows.map((s, idx) => {
              const kind = s.kind ?? 'human';
              const shortLabel = s.revealed
                ? 'مكشوف'
                : kind === 'mirage'
                  ? 'سراب'
                  : kind === 'guide'
                    ? 'دليل'
                    : kind === 'tracker'
                      ? 'قصّاص'
                      : 'مسافر';
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setReorderPickIdx(null);
                    setShowShadowsModal(true);
                  }}
                  className={[
                    'self-shadow-tile',
                    kind === 'mirage' ? 'self-shadow-tile--mirage' : '',
                    kind === 'guide' ? 'self-shadow-tile--guide' : '',
                    kind === 'tracker' ? 'self-shadow-tile--tracker' : '',
                    s.revealed ? 'self-shadow-tile--revealed' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  aria-label={`ظل ${idx + 1}: ${SHADOW_LABELS[kind]}${s.seal ? ` (${SEAL_LABELS[s.seal]})` : ''}${s.revealed ? ' - مكشوف' : ' - مقلوب عن الآخرين'}`}
                >
                  <img src={SHADOW_IMAGES[kind]} alt={SHADOW_LABELS[kind]} draggable={false} />
                  <span className="self-shadow-num">{idx + 1}</span>
                  {s.seal && (
                    <span className="self-shadow-seal" title={SEAL_LABELS[s.seal]}>
                      <img src={SEAL_IMAGES[s.seal]} alt={SEAL_LABELS[s.seal]} draggable={false} />
                    </span>
                  )}
                  <span className="self-shadow-tag">{shortLabel}</span>
                </button>
              );
            })}
          </div>

          {/* Curved Fanned Hand (Baloot / UNO arc) */}
          <div className="hand-fan" aria-label="أوراق يدك">
            {handCards.map((card, i) => {
              const mid = (handCards.length - 1) / 2;
              const angle = (i - mid) * 3.5;
              const lift = Math.abs(i - mid) * 2.5;
              const isSelected = selectedCardId === card.instanceId;
              return (
                <div
                  key={card.instanceId}
                  className={`hand-card-slot ${isSelected ? 'hand-card-slot--selected' : ''}`}
                  style={{ transform: `rotate(${angle.toFixed(1)}deg) translateY(${lift.toFixed(1)}px)` }}
                >
                  <DeckCard
                    card={card}
                    mini
                    selected={isSelected}
                    animateDraw
                    onSelect={() => {
                      const def = getCardDef(card.defId);
                      if (def.type === 'yellow' && view.phase === 'turn') {
                        setInspectCard(card);
                        showToast(CARD_TEXT[def.id]);
                        return;
                      }
                      if (!isMyTurn) {
                        showToast(`انتظر دورك — الآن دور ${activePlayer?.name ?? '...'}`);
                        setInspectCard(card);
                        return;
                      }
                      setDinarPeekMode(false);
                      setSwapFirstTargetId(null);
                      setSelectedCardId((prev) => (prev === card.instanceId ? null : card.instanceId));
                    }}
                    onInspect={() => setInspectCard(card)}
                  />
                </div>
              );
            })}
            {handCards.length === 0 && (
              <div style={{ color: 'var(--text-muted)', fontSize: 13, padding: 20 }}>يدك فارغة</div>
            )}
          </div>

          {/* Action Row (fixed 48px touch targets) */}
          <div className="action-row">
            {selectedCard ? (
              <>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ flex: 1 }}
                  onClick={() => setInspectCard(selectedCard)}
                >
                  تكبير البطاقة
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ flex: 1 }}
                  onClick={() => {
                    setSelectedCardId(null);
                    setSwapFirstTargetId(null);
                  }}
                >
                  إلغاء
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className={`btn btn-primary ${canDrawNow ? 'btn-pulse' : ''}`}
                  style={{ flex: 1 }}
                  disabled={!canDrawNow}
                  onClick={() => onAction({ type: 'draw_two', playerId: selfId })}
                >
                  اسحب ورقتين
                </button>
                <button
                  type="button"
                  className={`btn ${isMyTurn && hasPlayedThisTurn ? 'btn-primary btn-pulse' : 'btn-secondary'}`}
                  style={{ flex: 1 }}
                  disabled={!isMyTurn}
                  onClick={() => onAction({ type: 'end_turn', playerId: selfId })}
                >
                  إنهاء الدور
                </button>
                {me.dinars >= 1 && me.characterId !== 'bashir' && isMyTurn && !view.selfTurn?.usedDinarPeekThisTurn && (
                  <button
                    type="button"
                    className={`btn ${dinarPeekMode ? 'btn-primary' : 'btn-ghost'}`}
                    onClick={() => setDinarPeekMode((prev) => !prev)}
                    aria-label="أنفق ديناراً لفحص ظل"
                  >
                    <EyeIcon size={16} />
                  </button>
                )}
              </>
            )}
          </div>
        </section>
      </main>

      {/* Quick Help / How To Play Modal */}
      {showHelp && (
        <div className="modal-backdrop" onClick={() => setShowHelp(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 style={{ fontSize: 22, color: 'var(--sand)' }}>كيف تلعب سراب؟</h2>
              <button type="button" className="btn btn-ghost" onClick={() => setShowHelp(false)} aria-label="إغلاق">
                <CloseIcon />
              </button>
            </div>
            <div style={{ display: 'grid', gap: 8, fontSize: 14 }}>
              <div className="panel" style={{ padding: 10 }}>
                <strong style={{ color: 'var(--card-yellow)' }}>1. في دورك (يضيء الشريط بالذهبي):</strong>
                <div>اختر <strong>اسحب ورقتين</strong> (أو المس الكومة في الوسط) <strong>أو</strong> العب أي عدد من أوراقك ثم اضغط <strong>إنهاء الدور</strong>.</div>
              </div>
              <div className="panel" style={{ padding: 10 }}>
                <strong style={{ color: 'var(--sand)' }}>2. طريقة لعب ورقة:</strong>
                <div>المس الورقة من يدك → تضيء وجوه اللاعبين المسموح استهدافهم بالأصفر → المس اللاعب لتُرمى الورقة على الطاولة.</div>
              </div>
              <div className="panel" style={{ padding: 10 }}>
                <strong style={{ color: '#e66859' }}>3. الثبات والظلال الستة:</strong>
                <div>كل لاعب لديه رقم ثبات (مثل 7 أو 10). عند امتلاء الآثار ينكشف أحد ظلاله. <strong>تفوز القافلة</strong> إذا كُشفت كل ظلال السراب.</div>
              </div>
              <div className="panel" style={{ padding: 10 }}>
                <strong style={{ color: '#c7a4f5' }}>4. ليلة السراب:</strong>
                <div>عند سحب بطاقة الليل يختار السراب ضحية، يحمي الدليل لاعباً، ويقرر البقية: يكشف ظلاً ليأمن أو يخاطر.</div>
              </div>
            </div>
            <button type="button" className="btn btn-primary btn-full" onClick={() => setShowHelp(false)}>
              فهمت، لنلعب!
            </button>
          </div>
        </div>
      )}

      {/* Full Card Zoom Modal */}
      {inspectCard && (
        <div className="modal-backdrop" onClick={() => setInspectCard(null)}>
          <div className="modal-card" style={{ alignItems: 'center' }} onClick={(e) => e.stopPropagation()}>
            <DeckCard card={inspectCard} />
            <button type="button" className="btn btn-secondary btn-full" onClick={() => setInspectCard(null)}>
              إغلاق
            </button>
          </div>
        </div>
      )}

      {/* Character Card Modal */}
      {inspectCharId && (
        <div className="modal-backdrop" onClick={() => setInspectCharId(null)}>
          <div className="modal-card" style={{ alignItems: 'center' }} onClick={(e) => e.stopPropagation()}>
            <CharacterCard characterId={inspectCharId} />
            <button type="button" className="btn btn-secondary btn-full" onClick={() => setInspectCharId(null)}>
              إغلاق
            </button>
          </div>
        </div>
      )}

      {/* Saddlebag Choice Modal */}
      {saddlebagTargetId && selectedCard && (
        <div className="modal-backdrop" onClick={() => setSaddlebagTargetId(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h2 style={{ fontSize: 20 }}>الخُرج — اختر تأثيراً</h2>
            <button
              type="button"
              className="btn btn-primary btn-full"
              onClick={() => {
                onAction({
                  type: 'play_card',
                  playerId: selfId,
                  cardInstanceId: selectedCard.instanceId,
                  targetId: saddlebagTargetId,
                  saddlebagChoice: 'swap_character',
                });
                setSaddlebagTargetId(null);
                setSelectedCardId(null);
              }}
            >
              تبديل الشخصية
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-full"
              onClick={() => {
                onAction({
                  type: 'play_card',
                  playerId: selfId,
                  cardInstanceId: selectedCard.instanceId,
                  targetId: saddlebagTargetId,
                  saddlebagChoice: 'take_hand',
                });
                setSaddlebagTargetId(null);
                setSelectedCardId(null);
              }}
            >
              أخذ اليد كاملة
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-full"
              onClick={() => {
                onAction({
                  type: 'play_card',
                  playerId: selfId,
                  cardInstanceId: selectedCard.instanceId,
                  targetId: saddlebagTargetId,
                  saddlebagChoice: 'take_dinar',
                });
                setSaddlebagTargetId(null);
                setSelectedCardId(null);
              }}
            >
              أخذ دينار واحد
            </button>
            <button type="button" className="btn btn-ghost btn-full" onClick={() => setSaddlebagTargetId(null)}>
              إلغاء
            </button>
          </div>
        </div>
      )}

      {/* Untie Blue Card Picker Modal */}
      {untieTargetId && selectedCard && (
        <div className="modal-backdrop" onClick={() => setUntieTargetId(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h2 style={{ fontSize: 20 }}>فك العقدة — اختر الورقة الزرقاء</h2>
            {view.players
              .find((p) => p.id === untieTargetId)
              ?.blueCards.map((b) => (
                <button
                  key={b.instanceId}
                  type="button"
                  className="btn btn-primary btn-full"
                  onClick={() => {
                    onAction({
                      type: 'play_card',
                      playerId: selfId,
                      cardInstanceId: selectedCard.instanceId,
                      targetId: untieTargetId,
                      untieCardInstanceId: b.instanceId,
                    });
                    setUntieTargetId(null);
                    setSelectedCardId(null);
                  }}
                >
                  إزالة {getCardDef(b.defId).name}
                </button>
              ))}
            <button type="button" className="btn btn-ghost btn-full" onClick={() => setUntieTargetId(null)}>
              إلغاء
            </button>
          </div>
        </div>
      )}

      {/* Night Risk Reveal Shadow Modal (shows YOUR real artwork so you know which card you flip!) */}
      {riskShadowModal && (
        <div className="modal-backdrop" onClick={() => setRiskShadowModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h2 style={{ fontSize: 20, textAlign: 'center', color: 'var(--sand)' }}>اختر ظلاً لكشفه للجميع</h2>
            <div className="reorder-grid">
              {me.shadows.map((s, idx) => {
                if (s.revealed) return null;
                const kind = s.kind ?? 'human';
                return (
                  <button
                    key={s.id}
                    type="button"
                    className={`reorder-card ${kind === 'mirage' ? 'reorder-card--mirage' : kind === 'guide' ? 'reorder-card--guide' : kind === 'tracker' ? 'reorder-card--tracker' : ''}`}
                    style={{ cursor: 'pointer', color: 'var(--parchment)', textAlign: 'center' }}
                    onClick={() => {
                      onAction({
                        type: 'night_risk_decision',
                        playerId: selfId,
                        decision: 'reveal',
                        shadowId: s.id,
                      });
                      setRiskShadowModal(false);
                    }}
                  >
                    <div className="reorder-card-art">
                      <img src={SHADOW_IMAGES[kind]} alt={SHADOW_LABELS[kind]} />
                      <span className="self-shadow-num">{idx + 1}</span>
                      {s.seal && (
                        <span className="self-shadow-seal">
                          <img src={SEAL_IMAGES[s.seal]} alt={SEAL_LABELS[s.seal]} />
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 11, fontWeight: 800 }}>{SHADOW_LABELS[kind]}</div>
                  </button>
                );
              })}
            </div>
            <button type="button" className="btn btn-ghost btn-full" onClick={() => setRiskShadowModal(false)}>
              إلغاء
            </button>
          </div>
        </div>
      )}

      {/* Inspect & Reorder Own 6 Shadows Modal */}
      {showShadowsModal && (
        <div
          className="modal-backdrop"
          onClick={() => {
            setReorderPickIdx(null);
            setShowShadowsModal(false);
          }}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 style={{ fontSize: 20, color: 'var(--sand)' }}>ظلالك الستة (تراها وحدك)</h2>
              <button
                type="button"
                className="btn btn-ghost"
                style={{ minHeight: 38, padding: '0 10px' }}
                onClick={() => {
                  setReorderPickIdx(null);
                  setShowShadowsModal(false);
                }}
                aria-label="إغلاق"
              >
                <CloseIcon />
              </button>
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', textAlign: 'center' }}>
              {reorderPickIdx === null
                ? 'اضغط بطاقتين لتبديل مكانهما، أو استعمل الأسهم لإعادة الترتيب.'
                : `اختر بطاقة أخرى لتبديلها مع الظل رقم ${reorderPickIdx + 1}`}
            </div>
            <div className="reorder-grid">
              {me.shadows.map((s, idx) => {
                const kind = s.kind ?? 'human';
                const isSelected = reorderPickIdx === idx;
                const swapWith = (otherIdx: number) => {
                  if (otherIdx < 0 || otherIdx >= me.shadows.length || otherIdx === idx) return;
                  const ids = me.shadows.map((x) => x.id);
                  const tmp = ids[idx]!;
                  ids[idx] = ids[otherIdx]!;
                  ids[otherIdx] = tmp;
                  onAction({ type: 'reorder_shadows', playerId: selfId, shadowIds: ids });
                };

                return (
                  <div
                    key={s.id}
                    className={[
                      'reorder-card',
                      isSelected ? 'reorder-card--selected' : '',
                      kind === 'mirage' ? 'reorder-card--mirage' : '',
                      kind === 'guide' ? 'reorder-card--guide' : '',
                      kind === 'tracker' ? 'reorder-card--tracker' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                  >
                    <button
                      type="button"
                      className="reorder-card-art"
                      onClick={() => {
                        if (reorderPickIdx === null) {
                          setReorderPickIdx(idx);
                        } else if (reorderPickIdx === idx) {
                          setReorderPickIdx(null);
                        } else {
                          const ids = me.shadows.map((x) => x.id);
                          const tmp = ids[reorderPickIdx]!;
                          ids[reorderPickIdx] = ids[idx]!;
                          ids[idx] = tmp;
                          onAction({ type: 'reorder_shadows', playerId: selfId, shadowIds: ids });
                          setReorderPickIdx(null);
                        }
                      }}
                    >
                      <img src={SHADOW_IMAGES[kind]} alt={SHADOW_LABELS[kind]} />
                      <span className="self-shadow-num">{idx + 1}</span>
                      {s.seal && (
                        <span className="self-shadow-seal" title={SEAL_LABELS[s.seal]}>
                          <img src={SEAL_IMAGES[s.seal]} alt={SEAL_LABELS[s.seal]} />
                        </span>
                      )}
                      {s.revealed && <span className="self-shadow-tag">مكشوف للكل</span>}
                    </button>
                    <div style={{ textAlign: 'center', fontSize: 11, fontWeight: 800, color: 'var(--parchment)' }}>
                      {SHADOW_LABELS[kind]}
                    </div>
                    {s.seal && (
                      <div style={{ textAlign: 'center', fontSize: 10, color: 'var(--sand)' }}>
                        {SEAL_LABELS[s.seal]}
                      </div>
                    )}
                    <div className="reorder-arrows">
                      <button
                        type="button"
                        className="reorder-arrow-btn"
                        disabled={idx === 0}
                        onClick={() => swapWith(idx - 1)}
                        aria-label="تحريك لليمين"
                      >
                        ▶
                      </button>
                      <button
                        type="button"
                        className="reorder-arrow-btn"
                        disabled={idx === me.shadows.length - 1}
                        onClick={() => swapWith(idx + 1)}
                        aria-label="تحريك لليسار"
                      >
                        ◀
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            <button
              type="button"
              className="btn btn-primary btn-full"
              onClick={() => {
                setReorderPickIdx(null);
                setShowShadowsModal(false);
              }}
            >
              تم
            </button>
          </div>
        </div>
      )}

      {/* Full Event Log Modal */}
      {showLog && (
        <div className="modal-backdrop" onClick={() => setShowLog(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 style={{ fontSize: 20 }}>سجل الأحداث</h2>
              <button type="button" className="btn btn-ghost" onClick={() => setShowLog(false)} aria-label="إغلاق">
                <CloseIcon />
              </button>
            </div>
            <div style={{ display: 'grid', gap: 6, maxHeight: '55dvh', overflowY: 'auto' }}>
              {view.events.slice().reverse().map((ev) => (
                <div
                  key={ev.seq}
                  style={{
                    padding: '6px 8px',
                    borderRadius: 8,
                    background: 'rgba(241, 232, 214, 0.08)',
                    fontSize: 13,
                  }}
                >
                  {ev.publicMessage}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
