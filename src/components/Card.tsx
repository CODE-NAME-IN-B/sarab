'use client';

import React, { useRef } from 'react';
import { getCardDef, getCharacterDef } from '@/engine/data';
import type { CardInstance, CharacterId, SealKind, ShadowKind } from '@/engine/types';
import { BACK_IMAGES, CARD_TEXT, COLOR_LABELS, SEAL_IMAGES, SEAL_LABELS, SHADOW_IMAGES, SHADOW_LABELS } from '@/lib/cardMeta';
import { CardTypeIcon, StarIcon } from './Icons';
import './card.css';

interface DeckCardProps {
  card: CardInstance;
  mini?: boolean;
  selected?: boolean;
  dimmed?: boolean;
  animateDraw?: boolean;
  onSelect?: () => void;
  onInspect?: () => void;
}

export function DeckCard({
  card,
  mini = false,
  selected = false,
  dimmed = false,
  animateDraw = false,
  onSelect,
  onInspect,
}: DeckCardProps) {
  const def = getCardDef(card.defId);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressedRef = useRef(false);

  const handlePointerDown = () => {
    longPressedRef.current = false;
    if (!onInspect) return;
    timerRef.current = setTimeout(() => {
      longPressedRef.current = true;
      onInspect();
    }, 420);
  };

  const clearTimer = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const handleClick = () => {
    if (longPressedRef.current) {
      longPressedRef.current = false;
      return;
    }
    onSelect?.();
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      onPointerDown={handlePointerDown}
      onPointerUp={clearTimer}
      onPointerCancel={clearTimer}
      onPointerLeave={clearTimer}
      onContextMenu={(e) => {
        if (onInspect) {
          e.preventDefault();
          onInspect();
        }
      }}
      className={[
        'sarab-card',
        mini ? 'sarab-card--mini' : 'sarab-card--full',
        selected ? 'sarab-card--selected' : '',
        dimmed ? 'sarab-card--dim' : '',
        animateDraw ? 'anim-draw' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      aria-label={`${def.name} (${COLOR_LABELS[def.type]})${def.value ? ` +${def.value}` : ''}`}
      style={{ padding: 0, cursor: 'pointer' }}
    >
      <div className={`sarab-card-bar sarab-card-bar--${def.type}`}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <CardTypeIcon type={def.type} size={mini ? 12 : 16} />
          {!mini && <span>{COLOR_LABELS[def.type]}</span>}
        </span>
        {def.value !== undefined && <span className="sarab-card-value-pill">+{def.value}</span>}
      </div>
      <div className="sarab-card-art">
        <img src={`/${def.image}`} alt={def.name} draggable={false} />
      </div>
      <div className="sarab-card-body">
        <div className="sarab-card-name">{def.name}</div>
        {!mini && <div className="sarab-card-desc">{CARD_TEXT[def.id]}</div>}
      </div>
    </button>
  );
}

export function CharacterCard({ characterId }: { characterId: CharacterId }) {
  const def = getCharacterDef(characterId);
  return (
    <div className="sarab-card sarab-card--full" role="region" aria-label={def.name}>
      <div className="sarab-char-res" title={`الثبات ${def.resilience}`}>
        {def.resilience}
      </div>
      <div className="sarab-char-tier" aria-label={`المستوى ${def.tier}`}>
        {Array.from({ length: def.tier }).map((_, i) => (
          <StarIcon key={i} size={13} />
        ))}
      </div>
      <div className="sarab-card-art" style={{ flex: '0 0 56%' }}>
        <img src={`/${def.image}`} alt={def.name} draggable={false} />
      </div>
      <div className="sarab-card-body" style={{ justifyContent: 'flex-start', paddingTop: 10 }}>
        <div className="sarab-card-name" style={{ fontSize: 19 }}>{def.name}</div>
        <div className="sarab-char-pro">{def.pro}</div>
        <div className="sarab-char-con">{def.con}</div>
      </div>
    </div>
  );
}

interface ShadowFlipCardProps {
  revealed: boolean;
  kind?: ShadowKind;
  seal?: SealKind;
  size?: 'sm' | 'md' | 'lg';
  selectable?: boolean;
  onClick?: () => void;
}

export function ShadowFlipCard({
  revealed,
  kind,
  seal,
  size = 'md',
  selectable = false,
  onClick,
}: ShadowFlipCardProps) {
  const isMirage = kind === 'mirage';
  const showFront = revealed || Boolean(kind);
  const className = [
    'sarab-shadow-slot',
    size === 'sm' ? 'sarab-shadow-slot--sm' : size === 'lg' ? 'sarab-shadow-slot--lg' : '',
    revealed ? 'sarab-shadow-slot--revealed' : '',
    isMirage ? 'sarab-shadow-slot--mirage' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const content = (
    <div className="sarab-shadow-inner">
      <div className="sarab-shadow-face sarab-shadow-back">
        <img
          src={BACK_IMAGES.shadow}
          alt={kind && !revealed ? `ظل مخفي (${SHADOW_LABELS[kind]})` : 'ظل مخفي'}
          draggable={false}
        />
        {!revealed && kind && (
          <span
            style={{
              position: 'absolute',
              inset: 'auto 0 0 0',
              fontSize: 10,
              fontWeight: 700,
              background: isMirage ? 'rgba(110,74,158,0.9)' : 'rgba(20,26,51,0.88)',
              color: '#fff',
              textAlign: 'center',
              padding: '1px 2px',
            }}
          >
            {SHADOW_LABELS[kind]}
          </span>
        )}
      </div>
      <div className="sarab-shadow-face sarab-shadow-front">
        {showFront && kind && (
          <img src={SHADOW_IMAGES[kind]} alt={SHADOW_LABELS[kind]} draggable={false} />
        )}
        {revealed && seal && (
          <div className="sarab-seal-overlay" title={SEAL_LABELS[seal]}>
            <img src={SEAL_IMAGES[seal]} alt={SEAL_LABELS[seal]} draggable={false} />
          </div>
        )}
      </div>
    </div>
  );

  if (selectable || onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={className}
        style={{
          padding: 0,
          background: 'transparent',
          border: 'none',
          cursor: 'pointer',
          outlineOffset: 3,
        }}
        aria-label={revealed && kind ? SHADOW_LABELS[kind] : 'اختر هذا الظل'}
      >
        {content}
      </button>
    );
  }

  return <div className={className}>{content}</div>;
}
