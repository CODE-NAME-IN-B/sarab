import rawCards from './data/cards.json' with { type: 'json' };
import rawCharacters from './data/characters.json' with { type: 'json' };
import type { CardDef, CardDefId, CardInstance, CharacterDef, CharacterId } from './types';

export const CARD_DEFS: readonly CardDef[] = rawCards as CardDef[];
export const CHARACTER_DEFS: readonly CharacterDef[] = rawCharacters as CharacterDef[];

export const CARD_DEF_MAP: ReadonlyMap<CardDefId, CardDef> = new Map(
  CARD_DEFS.map((c) => [c.id, c]),
);

export const CHARACTER_DEF_MAP: ReadonlyMap<CharacterId, CharacterDef> = new Map(
  CHARACTER_DEFS.map((c) => [c.id, c]),
);

export function getCardDef(defId: CardDefId): CardDef {
  const def = CARD_DEF_MAP.get(defId);
  if (!def) {
    throw new Error(`Unknown card defId: ${defId}`);
  }
  return def;
}

export function getCharacterDef(defId: CharacterId): CharacterDef {
  const def = CHARACTER_DEF_MAP.get(defId);
  if (!def) {
    throw new Error(`Unknown character defId: ${defId}`);
  }
  return def;
}

/** Builds all 61 unique card instances from cards.json. */
export function buildDeckInstances(): { shuffledPool: CardInstance[]; nightCard: CardInstance } {
  const shuffledPool: CardInstance[] = [];
  let nightCard: CardInstance | null = null;
  let seq = 1;

  for (const def of CARD_DEFS) {
    for (let i = 0; i < def.count; i++) {
      const instance: CardInstance = {
        instanceId: `${def.id}#${seq++}`,
        defId: def.id,
        type: def.type,
        ...(def.value !== undefined ? { value: def.value } : {}),
      };
      if (def.fixedBottom) {
        nightCard = instance;
      } else {
        shuffledPool.push(instance);
      }
    }
  }

  if (!nightCard) {
    throw new Error('Deck definition must contain a fixedBottom night card');
  }

  return { shuffledPool, nightCard };
}
