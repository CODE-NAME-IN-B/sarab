import React from 'react';
import type { CardColor } from '@/engine/types';

interface IconProps {
  size?: number;
  className?: string;
}

/** Footprint icon (Red / Trace). */
export function FootprintIcon({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <ellipse cx="12" cy="14.5" rx="4.2" ry="5.5" />
      <circle cx="8.2" cy="6.6" r="1.5" />
      <circle cx="11.2" cy="5.3" r="1.6" />
      <circle cx="14.4" cy="6" r="1.4" />
      <circle cx="16.8" cy="7.9" r="1.2" />
    </svg>
  );
}

/** Wind swirl icon (Green / Action). */
export function WindIcon({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" aria-hidden="true" className={className}>
      <path d="M3 8h11a2.5 2.5 0 1 0-2.5-2.5" />
      <path d="M3 12h15a2.5 2.5 0 1 1-2.5 2.5" />
      <path d="M3 16h8" />
    </svg>
  );
}

/** Rope/Knot icon (Blue / Persistent). */
export function RopeIcon({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" aria-hidden="true" className={className}>
      <circle cx="9" cy="12" r="4" />
      <circle cx="15" cy="12" r="4" />
      <path d="M2 12h3M19 12h3" />
    </svg>
  );
}

/** Lightning bolt icon (Yellow / Instant reaction). */
export function BoltIcon({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M13 2 4.5 13h6l-1 9L19.5 10.5h-6L13 2Z" />
    </svg>
  );
}

/** Crescent moon icon (Black / Event). */
export function MoonIcon({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M14.5 3.5a8.5 8.5 0 1 0 6 14.5A7 7 0 0 1 14.5 3.5Z" />
    </svg>
  );
}

/** Star icon for character tier. */
export function StarIcon({ size = 14, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="m12 2.5 2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4 6.1 20.5l1.2-6.5L2.5 9.4l6.6-.9L12 2.5Z" />
    </svg>
  );
}

/** Salt Dinar diamond coin icon. */
export function DinarIcon({ size = 16, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M12 2 20 12 12 22 4 12 12 2Z" />
    </svg>
  );
}

/** Shield icon (Guide protection). */
export function ShieldIcon({ size = 16, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M12 3 5 6v6c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6l-7-3Z" />
    </svg>
  );
}

/** Bone icon (starting marker). */
export function BoneIcon({ size = 16, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M6.5 7.5a2.5 2.5 0 0 1 3.7-2.2L12 6.6l1.8-1.3a2.5 2.5 0 1 1 3.3 3.7L16 10.5l1.1 1.5a2.5 2.5 0 1 1-3.3 3.7L12 14.4l-1.8 1.3a2.5 2.5 0 1 1-3.3-3.7L8 10.5 6.9 9a2.5 2.5 0 0 1-.4-1.5Z" />
    </svg>
  );
}

/** Microphone active icon. */
export function MicIcon({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className={className}>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3M8 21h8" />
    </svg>
  );
}

/** Microphone muted icon. */
export function MicOffIcon({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className={className}>
      <path d="M9 9v2a3 3 0 0 0 5.1 2.1M15 9V6a3 3 0 0 0-5.4-1.7M5 11a7 7 0 0 0 11.4 5.5M12 18v3M8 21h8M3 3l18 18" />
    </svg>
  );
}

/** Speaker icon. */
export function SoundIcon({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className={className}>
      <path d="M11 5 6 9H3v6h3l5 4V5Z" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a9 9 0 0 1 0 14" />
    </svg>
  );
}

/** Eye icon (peek). */
export function EyeIcon({ size = 16, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className={className}>
      <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

/** Returns the SVG symbol paired with each card color (never color alone). */
export function CardTypeIcon({ type, size = 16 }: { type: CardColor; size?: number }) {
  switch (type) {
    case 'red':
      return <FootprintIcon size={size} />;
    case 'green':
      return <WindIcon size={size} />;
    case 'blue':
      return <RopeIcon size={size} />;
    case 'yellow':
      return <BoltIcon size={size} />;
    case 'black':
      return <MoonIcon size={size} />;
  }
}

/** Close X icon. */
export function CloseIcon({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true" className={className}>
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}

/** Copy icon. */
export function CopyIcon({ size = 16, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className={className}>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15V5a2 2 0 0 1 2-2h10" />
    </svg>
  );
}

/** Share icon (WhatsApp room invite). */
export function ShareIcon({ size = 16, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className={className}>
      <circle cx="18" cy="5" r="2.5" />
      <circle cx="6" cy="12" r="2.5" />
      <circle cx="18" cy="19" r="2.5" />
      <path d="M8.3 10.8 15.7 6.2M8.3 13.2l7.4 4.6" />
    </svg>
  );
}
