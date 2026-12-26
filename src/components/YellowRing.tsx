'use client';

import React from 'react';

interface YellowRingProps {
  remainingMs: number;
  totalMs?: number;
  label: string;
  canPlayYellow: boolean;
  yellowButtonLabel: string;
  onPlayYellow: () => void;
  onSkip: () => void;
}

export function YellowRing({
  remainingMs,
  totalMs = 5000,
  label,
  canPlayYellow,
  yellowButtonLabel,
  onPlayYellow,
  onSkip,
}: YellowRingProps) {
  const ratio = Math.max(0, Math.min(1, remainingMs / totalMs));
  const r = 21;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ * (1 - ratio);
  const seconds = Math.ceil(remainingMs / 1000);

  return (
    <div
      className="panel"
      role="region"
      aria-label={label}
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
        padding: '10px 12px',
        borderColor: 'var(--card-yellow)',
        background: 'rgba(20, 26, 51, 0.94)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
        <div style={{ position: 'relative', width: 52, height: 52, flexShrink: 0 }}>
          <svg className="yellow-ring" viewBox="0 0 52 52" aria-hidden="true">
            <circle className="yellow-ring-track" cx="26" cy="26" r={r} />
            <circle
              className="yellow-ring-fill"
              cx="26"
              cy="26"
              r={r}
              strokeDasharray={circ}
              strokeDashoffset={dashOffset}
            />
          </svg>
          <span
            style={{
              position: 'absolute',
              inset: 0,
              display: 'grid',
              placeItems: 'center',
              fontWeight: 800,
              fontSize: 16,
              color: 'var(--card-yellow)',
            }}
          >
            {seconds}
          </span>
        </div>
        <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--parchment)' }}>{label}</div>
      </div>

      <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!canPlayYellow}
          onClick={onPlayYellow}
          style={{ padding: '8px 12px', fontSize: 14 }}
        >
          {yellowButtonLabel}
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={onSkip}
          style={{ padding: '8px 12px', fontSize: 14 }}
        >
          تخطَّ
        </button>
      </div>
    </div>
  );
}
