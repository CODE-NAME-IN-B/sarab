import type { GameState, RngState } from './types';

/**
 * Mulberry32 deterministic PRNG with serializable state.
 * Dedicated per-game RNG ensures reproducible shuffles and replays.
 */
export function createRng(seed: number): RngState {
  const s = seed >>> 0;
  return { seed: s, state: s };
}

/** Advances the RNG state and returns a float in [0, 1). */
export function nextFloat(rng: RngState): number {
  let t = (rng.state = (rng.state + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Returns an integer uniformly in [min, max] inclusive. */
export function nextIntInclusive(rng: RngState, min: number, max: number): number {
  if (max < min) {
    throw new Error(`Invalid RNG range: [${min}, ${max}]`);
  }
  const span = max - min + 1;
  return min + Math.floor(nextFloat(rng) * span);
}

/** In-place Fisher-Yates shuffle using the inclusive upper bound [0, i]. */
export function shuffle<T>(items: T[], rng: RngState): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = nextIntInclusive(rng, 0, i);
    const tmp = items[i] as T;
    items[i] = items[j] as T;
    items[j] = tmp;
  }
  return items;
}

/** Deterministic FNV-1a 32-bit hash of the serialized game state for replay verification. */
export function hashState(state: GameState): string {
  const payload = JSON.stringify(state);
  let hash = 0x811c9dc5;
  for (let i = 0; i < payload.length; i++) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
