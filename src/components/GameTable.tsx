'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getCardDef, getCharacterDef } from '@/engine/data';
import type { CardInstance, GameAction, PlayerPublicView, PlayerView } from '@/engine/types';
import { sarabAudio } from '@/lib/audio';
import { BACK_IMAGES, BG_IMAGES, CARD_TEXT, SHADOW_LABELS } from '@/lib/cardMeta';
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
  const isNight =
    view.phase === 'night_vote' || view.phase === 'night_guide' || view.phase === 'night_risk';
  const isMyTurn = view.phase === 'turn' && view.activePlayerId === selfId;

  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [swapFirstTargetId, setSwapFirstTargetId] = useState<string | null>(null);
  const [saddlebagTargetId, setSaddlebagTargetId] = useState<string | null>(null);
  const [untieTargetId, setUntieTargetId] = useState<string | null>(null);
  const [dinarPeekMode, setDinarPeekMode] = useState(false);
  const [inspectCard, setInspectCard] = useState<CardInstance | null>(null);
  const [inspectCharId, setInspectCharId] = useState<PlayerPublicView['characterId'] | null>(null);
  const [showLog, setShowLog] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [sfxMuted, setSfxMuted] = useState(false);
  const [stampedPlayerId, setStampedPlayerId] = useState<string | null>(null);
  const [nightVotePickedId, setNightVotePickedId] = useState<string | null>(null);
  const [riskShadowModal, setRiskShadowModal] = useState(false);
  const [yellowDisplayMs, setYellowDisplayMs] = useState(5000);
  const lastEventSeqRef = useRef(0);

  const selectedCard = useMemo(
    () => me?.hand?.find((c) => c.instanceId === selectedCardId) ?? null,
    [me?.hand, selectedCardId],
  );
  const selectedDef = selectedCard ? getCardDef(selectedCard.defId) : null;

  const showToast = (msg: string) => {
    setToast(msg);
  };

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  // Phase 4: Night music starts automatically in night phase; stops at dawn/day.
  useEffect(() => {
    if (isNight) {
      sarabAudio.startNightMusic();
    } else {
      sarabAudio.stopNightMusic();
    }
    return () => sarabAudio.stopNightMusic();
  }, [isNight]);

  // Reset per-phase local pickers.
  useEffect(() => {
    if (view.phase !== 'turn') {
      setSelectedCardId(null);
      setSwapFirstTargetId(null);
      setSaddlebagTargetId(null);
      setUntieTargetId(null);
      setDinarPeekMode(false);
    }
    if (view.phase !== 'night_vote') {
      setNightVotePickedId(null);
    }
    if (view.phase !== 'night_risk') {
      setRiskShadowModal(false);
    }
  }, [view.phase]);

  // Countdown tick visual for shared 5s yellow ring.
  useEffect(() => {
    if (view.phase !== 'response_window' && view.phase !== 'resilience_window') return;
    setYellowDisplayMs(5000);
    const interval = setInterval(() => {
      setYellowDisplayMs((prev) => Math.max(0, prev - 100));
    }, 100);
    return () => clearInterval(interval);
  }, [view.phase, view.stackDepth, view.resilienceTargetId]);

  // Trigger audio + trace stamp animation from new server events (event-driven HUD!).
  useEffect(() => {
    const newest = view.events[view.events.length - 1];
    if (!newest || newest.seq <= lastEventSeqRef.current) return;
    lastEventSeqRef.current = newest.seq;

    if (newest.type === 'cards_drawn') sarabAudio.playDraw();
    if (newest.type === 'trace_placed' && newest.targetId) {
      sarabAudio.playTraceStamp();
      setStampedPlayerId(newest.targetId);
      setTimeout(() => setStampedPlayerId(null), 380);
    }
    if (newest.type === 'shadow_revealed') {
      const kind = newest.meta?.kind;
      sarabAudio.playShadowFlip(kind === 'mirage');
    }
    if (newest.type === 'game_ended') {
      sarabAudio.playVictory();
    }
  }, [view.events]);

  if (!me) return null;

  const isShackled = me.blueCards.some((b) => b.defId === 'shackle');
  const latestEvent = view.events[view.events.length - 1]?.publicMessage ?? 'بدأت القافلة رحلتها...';

  /** Explains why a target is disallowed (spec: الهدف غير المسموح باهت، ولمسه يشرح السبب). */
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
    if (selectedDef.id === 'swap' && !swapFirstTargetId && target.characterId === 'bashir' && !target.blueCards.some((b) => b.defId === 'shackle')) {
      return 'بشير الضرير لا تُسرق يده ولا تُنقل';
    }
    if (selectedDef.id === 'swap' && swapFirstTargetId === target.id) {
      return 'اختر لاعباً ثانياً مختلفاً';
    }
    return null;
  };

  const handleOpponentClick = (target: PlayerPublicView) => {
    // Dawn: mirage places bone.
    if (view.phase === 'dawn') {
      if (!me.isMirageAlly) {
        showToast('السراب وحدهم يضعون العظمة عند الفجر');
        return;
      }
      onAction({ type: 'dawn_place_bone', actorId: selfId, targetId: target.id });
      return;
    }

    // Night voting (identical layout for everyone!).
    if (view.phase === 'night_vote') {
      setNightVotePickedId(target.id);
      onAction({ type: 'night_vote', playerId: selfId, targetId: target.id });
      showToast(`لمست اسم ${target.name}`);
      return;
    }

    // Night guide protection.
    if (view.phase === 'night_guide') {
      onAction({ type: 'night_guide_protect', playerId: selfId, targetId: target.id });
      showToast(`حماية ${target.name}`);
      return;
    }

    // Dinar peek mode.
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

    // Card play targeting.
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

  // Yellow window state (shown to everyone!).
  const guardHandCard = me.hand?.find((c) => c.defId === 'guard-hand');
  const lastMomentCard = me.hand?.find((c) => c.defId === 'last-moment');
  const canGuardHand = Boolean(guardHandCard && view.phase === 'response_window' && !(me.characterId === 'mabrouka' && !isShackled));
  const canLastMoment = Boolean(
    lastMomentCard &&
      view.phase === 'resilience_window' &&
      view.resilienceTargetId === selfId &&
      !(me.characterId === 'mabrouka' && !isShackled),
  );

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
                  <div key={ev.seq} style={{ padding: '6px 8px', borderRadius: 8, background: 'rgba(241,232,214,0.08)' }}>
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

  const remainingToBreak = Math.max(0, me.resilience - me.traceTotal);
  const myDanger = remainingToBreak <= 2 && me.traceTotal > 0;

  return (
    <div className={`scene-shell ${isNight ? 'scene-shell--night' : ''}`}>
      <div className="scene-bg-layer scene-bg-day" />
      <div className="scene-bg-layer scene-bg-night" />

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}

      <main className="scene-content">
        {/* Top HUD Bar */}
        <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span className="badge-chip" style={{ fontSize: 13 }}>
              {roomCode ? `غرفة ${roomCode}` : 'لعب مع آليين'}
            </span>
            <span className={`badge-chip ${isNight ? 'badge-chip--purple' : ''}`}>
              {isNight && <MoonIcon size={13} />}
              {isNight ? 'ليلة السراب' : `دور ${view.turn}`}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            {voiceEnabled && onToggleVoiceMute && (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={onToggleVoiceMute}
                style={{ minHeight: 44, padding: '0 10px' }}
                aria-label={isNight || voiceMuted ? 'الصوت مكتوم' : 'كتم الميكروفون'}
                title={isNight ? 'مكتوم تلقائياً في الليل' : 'الصوت'}
              >
                {isNight || voiceMuted ? <MicOffIcon size={18} /> : <MicIcon size={18} />}
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                const next = !sfxMuted;
                setSfxMuted(next);
                sarabAudio.setMuted(next);
              }}
              style={{ minHeight: 44, padding: '0 10px' }}
              aria-label={sfxMuted ? 'تشغيل المؤثرات' : 'كتم المؤثرات'}
            >
              <SoundIcon size={18} />
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={onLeave}
              style={{ minHeight: 44, padding: '0 10px', fontSize: 13 }}
            >
              خروج
            </button>
          </div>
        </header>

        {statusMessage && (
          <div style={{ textAlign: 'center', fontSize: 13, color: 'var(--sand)', fontWeight: 700 }}>
            {statusMessage}
          </div>
        )}

        {/* Opponents Grid */}
        <section
          aria-label="اللاعبون"
          className={`opponents-grid ${opponents.length > 4 ? 'opponents-grid--many' : ''}`}
        >
          {opponents.map((opp) => {
            const isActive = view.activePlayerId === opp.id && view.phase === 'turn';
            const reason = selectedCard || dinarPeekMode ? getTargetBlockReason(opp) : null;
            const targetable = Boolean(
              (view.phase === 'dawn' && me.isMirageAlly && opp.alive) ||
                view.phase === 'night_vote' ||
                (view.phase === 'night_guide' && opp.alive) ||
                ((selectedCard || dinarPeekMode) && !reason),
            );
            const dimmed = Boolean((selectedCard || dinarPeekMode) && reason);
            const oppDanger = opp.resilience - opp.traceTotal <= 2 && opp.traceTotal > 0;
            const isStamped = stampedPlayerId === opp.id;

            return (
              <button
                key={opp.id}
                type="button"
                onClick={() => handleOpponentClick(opp)}
                className={[
                  'seat-card',
                  isActive ? 'seat-card--active' : '',
                  targetable ? 'seat-card--targetable' : '',
                  dimmed ? 'seat-card--dim' : '',
                  !opp.alive ? 'seat-card--dead' : '',
                  opp.isMirageAlly ? 'seat-card--mirage-ally' : '',
                  isStamped ? 'anim-trace' : '',
                  oppDanger ? 'anim-resilience-danger' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                <div className="seat-header">
                  <img
                    src={`/${getCharacterDef(opp.characterId).image}`}
                    alt={opp.characterName}
                    className="seat-avatar"
                  />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="seat-name">
                      {opp.name}
                      {nightVotePickedId === opp.id && view.phase === 'night_vote' ? ' ✓' : ''}
                    </div>
                    <div className="seat-meta">
                      <span>
                        {opp.traceTotal}/{opp.resilience}
                      </span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                        <DinarIcon size={12} /> {opp.dinars}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Tiny shadow row */}
                <div style={{ display: 'flex', gap: 3, alignItems: 'center', flexWrap: 'wrap' }}>
                  {opp.shadows.map((s) => (
                    <ShadowFlipCard key={s.id} revealed={s.revealed} kind={s.kind} seal={s.seal} size="sm" />
                  ))}
                </div>

                {/* Badges */}
                <div style={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
                  <span className="badge-chip">{opp.handCount} أوراق</span>
                  {opp.hasBone && (
                    <span className="badge-chip badge-chip--yellow" title="العظمة">
                      <BoneIcon size={11} />
                    </span>
                  )}
                  {opp.hasShield && (
                    <span className="badge-chip badge-chip--blue" title="درع الدليل">
                      <ShieldIcon size={11} />
                    </span>
                  )}
                  {opp.blueCards.map((b) => (
                    <span key={b.instanceId} className="badge-chip badge-chip--blue">
                      <RopeIcon size={10} />
                      {b.defId === 'rope' ? 'حبل' : b.defId === 'shackle' ? 'قيد' : 'لسان'}
                    </span>
                  ))}
                  {opp.isMirageAlly && <span className="badge-chip badge-chip--purple">سراب</span>}
                </div>
              </button>
            );
          })}
        </section>

        {/* Center Deck & Burn Piles */}
        <section className="table-center" aria-label="كومة السحب والمحروقات">
          <div className="pile-box">
            <img src={BACK_IMAGES.deck} alt="كومة السحب" />
            <div className="pile-count">سحب: {view.deckCount}</div>
          </div>
          <div
            className="pile-box"
            style={{
              background: 'rgba(43, 27, 18, 0.85)',
              display: 'grid',
              placeItems: 'center',
              borderColor: 'rgba(178, 58, 46, 0.7)',
            }}
          >
            <FootprintIcon size={28} />
            <div className="pile-count">حرق: {view.burnCount}</div>
          </div>
          {view.ropeLink && (
            <span className="badge-chip badge-chip--blue" style={{ padding: '6px 10px' }}>
              <RopeIcon size={14} /> رابط نشط
            </span>
          )}
        </section>

        {/* Event Ticker */}
        <button type="button" className="event-ticker" onClick={() => setShowLog(true)}>
          <span>«{latestEvent}»</span>
          <span style={{ color: 'var(--sand)', fontSize: 12, flexShrink: 0 }}>السجل</span>
        </button>

        {/* Phase Banners (Dawn / Night / Shared Yellow 5s Ring / Choose Shadow) */}
        {view.phase === 'dawn' && (
          <section className="panel" style={{ textAlign: 'center', borderColor: 'var(--sand)' }}>
            <strong style={{ fontSize: 15 }}>
              {me.isMirageAlly
                ? 'مرحلة الفجر: أنت من السراب — المس لاعباً لوضع العظمة وبدء اللعبة'
                : 'مرحلة الفجر: يتعارف السراب ويضعون العظمة الآن...'}
            </strong>
          </section>
        )}

        {(view.phase === 'response_window' || view.phase === 'resilience_window') && (
          <YellowRing
            remainingMs={yellowDisplayMs}
            label={
              view.phase === 'response_window'
                ? 'مهلة ردّ لحظية (5 ثوانٍ)'
                : 'مهلة اكتمال الثبات الصفراء (5 ثوانٍ)'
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
        )}

        {view.phase === 'resilience_choose_shadow' && view.resilienceTargetId && (
          <section className="panel" style={{ borderColor: 'var(--card-red)', textAlign: 'center' }}>
            <strong style={{ display: 'block', marginBottom: 8 }}>
              {view.resilienceChooserId === selfId
                ? 'اختر ظلاً لكشفه:'
                : 'ينتظر اختيار ظل لكشفه...'}
            </strong>
            {view.resilienceChooserId === selfId && (
              <div style={{ display: 'flex', justifyContent: 'center', gap: 8, flexWrap: 'wrap' }}>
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
                        onAction({
                          type: 'choose_resilience_shadow',
                          playerId: selfId,
                          shadowId: s.id,
                        })
                      }
                    />
                  ))}
              </div>
            )}
          </section>
        )}

        {/* Night Phase Panel — IDENTICAL layout for everyone literally */}
        {isNight && (
          <section className="panel" style={{ borderColor: '#9b72d4', textAlign: 'center', display: 'grid', gap: 8 }}>
            <div style={{ fontWeight: 800, fontSize: 16 }}>
              {view.phase === 'night_vote'
                ? 'ليلة السراب: المس اسماً واحداً (الجميع يلمس)'
                : view.phase === 'night_guide'
                  ? 'مرحلة الحماية الليلية (10 ثوانٍ)'
                  : 'قرار النجاة (30 ثانية): اكشف ظلاً أو خاطر'}
            </div>
            {view.phase === 'night_vote' && view.night?.mirageVotes && (
              <div style={{ fontSize: 13, color: '#c7a4f5', fontWeight: 700 }}>
                اختيارات السراب:{' '}
                {Object.values(view.night.mirageVotes)
                  .map((tid) => view.players.find((p) => p.id === tid)?.name)
                  .filter(Boolean)
                  .join('، ') || 'لم يصوّتوا بعد'}
              </div>
            )}
            {view.phase === 'night_risk' && (
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-primary btn-full"
                  onClick={() => setRiskShadowModal(true)}
                >
                  اكشف ظلاً للتحصّن
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-full"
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
                onClick={() => onAction({ type: 'night_wanis_protect', playerId: selfId })}
              >
                حماية نفسك (قدرة ونيس — مرة واحدة)
              </button>
            )}
            {/* Host/local manual finalize fallback */}
            <button
              type="button"
              className="btn btn-ghost btn-full"
              onClick={() => {
                if (view.phase === 'night_vote') onAction({ type: 'night_finalize_votes' });
                if (view.phase === 'night_guide') onAction({ type: 'night_finalize_protection' });
                if (view.phase === 'night_risk') onAction({ type: 'night_finalize_risk' });
              }}
            >
              تثبيت هذه المرحلة الآن
            </button>
          </section>
        )}

        {/* Your Private Info Strip */}
        {view.lastPrivateInfo && (
          <div className="panel" style={{ padding: '8px 12px', fontSize: 13, color: 'var(--sand)' }}>
            سرّك: {view.lastPrivateInfo}
          </div>
        )}

        {/* Your Own Player Area */}
        <section
          className={`panel ${myDanger ? 'anim-resilience-danger' : ''} ${stampedPlayerId === selfId ? 'anim-trace' : ''}`}
          style={{ padding: 10, display: 'grid', gap: 8 }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <button
              type="button"
              onClick={() => setInspectCharId(me.characterId)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                background: 'transparent',
                border: 'none',
                color: 'inherit',
                padding: 0,
                cursor: 'pointer',
                textAlign: 'right',
              }}
            >
              <img
                src={`/${getCharacterDef(me.characterId).image}`}
                alt={me.characterName}
                style={{ width: 42, height: 42, borderRadius: 10, objectFit: 'cover', border: '2px solid var(--sand)' }}
              />
              <div>
                <div style={{ fontWeight: 800, fontSize: 15 }}>{me.characterName}</div>
                <div className="footprint-bar" aria-label={`الآثار ${me.traceTotal} من ${me.resilience}`}>
                  {Array.from({ length: Math.min(12, me.resilience) }).map((_, i) => (
                    <span key={i} className={i < me.traceTotal ? 'fp-on' : 'fp-off'}>
                      <FootprintIcon size={13} />
                    </span>
                  ))}
                  <span style={{ marginInlineStart: 4, fontSize: 12, fontWeight: 800, color: 'var(--sand)' }}>
                    {me.traceTotal}/{me.resilience}
                  </span>
                </div>
              </div>
            </button>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span className="badge-chip badge-chip--yellow" style={{ fontSize: 14, padding: '4px 8px' }}>
                <DinarIcon size={14} /> {me.dinars}
              </span>
              {me.hasBone && (
                <span className="badge-chip badge-chip--yellow">
                  <BoneIcon size={13} />
                </span>
              )}
              {me.hasShield && (
                <span className="badge-chip badge-chip--blue">
                  <ShieldIcon size={13} />
                </span>
              )}
            </div>
          </div>

          {/* Your 6 Shadows */}
          <div style={{ display: 'flex', justifyContent: 'center', gap: 6, flexWrap: 'wrap' }}>
            {me.shadows.map((s) => (
              <ShadowFlipCard key={s.id} revealed={s.revealed} kind={s.kind} seal={s.seal} size="md" />
            ))}
          </div>

          {/* Hand Fan (overlapping mini cards width={88}) */}
          <div className="hand-fan" aria-label="أوراق يدك">
            {(me.hand ?? []).map((card) => (
              <DeckCard
                key={card.instanceId}
                card={card}
                mini
                selected={selectedCardId === card.instanceId}
                animateDraw
                onSelect={() => {
                  const def = getCardDef(card.defId);
                  if (def.type === 'yellow' && view.phase === 'turn') {
                    setInspectCard(card);
                    showToast(CARD_TEXT[def.id]);
                    return;
                  }
                  setDinarPeekMode(false);
                  setSwapFirstTargetId(null);
                  setSelectedCardId((prev) => (prev === card.instanceId ? null : card.instanceId));
                }}
                onInspect={() => setInspectCard(card)}
              />
            ))}
            {(me.hand ?? []).length === 0 && (
              <div style={{ color: 'var(--text-muted)', fontSize: 14, padding: 20 }}>يدك فارغة حالياً</div>
            )}
          </div>

          {/* Bottom Primary Actions (48px min height) */}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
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
                  إلغاء التحديد
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ flex: 1 }}
                  disabled={!isMyTurn}
                  onClick={() => onAction({ type: 'draw_two', playerId: selfId })}
                >
                  اسحب ورقتين
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ flex: 1 }}
                  disabled={!isMyTurn}
                  onClick={() => onAction({ type: 'end_turn', playerId: selfId })}
                >
                  إنهاء الدور
                </button>
                {me.dinars >= 1 && me.characterId !== 'bashir' && isMyTurn && (
                  <button
                    type="button"
                    className={`btn ${dinarPeekMode ? 'btn-primary' : 'btn-ghost'}`}
                    onClick={() => setDinarPeekMode((prev) => !prev)}
                    aria-label="أنفق ديناراً لكشف ظل"
                  >
                    <EyeIcon size={16} /> دينار
                  </button>
                )}
              </>
            )}
          </div>
          {!isMyTurn && view.phase === 'turn' && (
            <div style={{ textAlign: 'center', fontSize: 13, color: 'var(--sand)', fontWeight: 700 }}>
              دور {view.players.find((p) => p.id === view.activePlayerId)?.name ?? '...'}
            </div>
          )}
        </section>
      </main>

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

      {/* Night Risk Reveal Shadow Modal */}
      {riskShadowModal && (
        <div className="modal-backdrop" onClick={() => setRiskShadowModal(false)}>
          <div className="modal-card" style={{ alignItems: 'center' }} onClick={(e) => e.stopPropagation()}>
            <h2 style={{ fontSize: 20 }}>اختر ظلاً لكشفه</h2>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
              {me.shadows
                .filter((s) => !s.revealed)
                .map((s) => (
                  <ShadowFlipCard
                    key={s.id}
                    revealed={false}
                    kind={s.kind}
                    size="lg"
                    selectable
                    onClick={() => {
                      onAction({
                        type: 'night_risk_decision',
                        playerId: selfId,
                        decision: 'reveal',
                        shadowId: s.id,
                      });
                      setRiskShadowModal(false);
                    }}
                  />
                ))}
            </div>
            <button type="button" className="btn btn-ghost btn-full" onClick={() => setRiskShadowModal(false)}>
              إلغاء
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
                    fontSize: 14,
                  }}
                >
                  {ev.publicMessage}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Keep unused SHADOW_LABELS ref clean via hidden sr helper if needed */}
      <span style={{ display: 'none' }}>{SHADOW_LABELS.human}{BG_IMAGES.day}</span>
    </div>
  );
}
