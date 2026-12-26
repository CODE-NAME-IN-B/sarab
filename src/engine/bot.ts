import { getCardDef } from './data';
import { nextIntInclusive } from './rng';
import type { GameAction, GameState, PlayerPublicView, PlayerView } from './types';
import { getPlayerView } from './engine';

/**
 * Fair, non-cheating AI bot for Sarab following Perceive -> Decide architecture.
 * Every decision reads ONLY `PlayerView` (strict fog-of-war: bots never peek hidden state!).
 */
function pickTargetByUtility(
  candidates: PlayerPublicView[],
  preferHighThreat: boolean,
  rng: GameState['rng'],
): PlayerPublicView | undefined {
  if (candidates.length === 0) return undefined;
  let best = candidates[0]!;
  let bestScore = -Infinity;
  for (const c of candidates) {
    const knownMirage = c.shadows.some((s) => s.kind === 'mirage' && !s.revealed);
    const revealedMirage = c.shadows.some((s) => s.kind === 'mirage' && s.revealed);
    const ratio = c.resilience > 0 ? c.traceTotal / c.resilience : 0;
    let score = nextIntInclusive(rng, 0, 10) / 100;
    if (preferHighThreat) {
      if (knownMirage) score += 100;
      if (revealedMirage) score += 25;
      score += ratio * 10;
      score += c.handCount * 0.4;
    } else {
      // Defensive / ally utility (e.g. wind, dinar-card, guide protect).
      if (knownMirage) score -= 100;
      score += (c.shadows.filter((s) => !s.revealed).length) * 0.5;
      score += c.dinars < 7 ? 1 : 0;
    }
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}

function chooseBotActionFromView(view: PlayerView, stateRng: GameState['rng'], botId: string): GameAction | null {
  const me = view.players.find((p) => p.id === botId);
  if (!me || !me.alive) return null;
  const others = view.players.filter((p) => p.alive && p.id !== botId);
  const hand = me.hand ?? [];

  if (view.phase === 'dawn') {
    const isMirage = me.isMirageAlly === true;
    if (!isMirage) return null;
    const pool = view.players.filter((p) => p.alive);
    const pick = pool[nextIntInclusive(stateRng, 0, pool.length - 1)]!;
    return { type: 'dawn_place_bone', actorId: botId, targetId: pick.id };
  }

  if (view.phase === 'response_window') {
    // Only occasionally fire guard-hand if holding it; mostly pass to keep pacing snappy.
    const gh = hand.find((c) => c.defId === 'guard-hand');
    if (gh && me.characterId !== 'mabrouka' && nextIntInclusive(stateRng, 0, 99) < 20) {
      return { type: 'play_card', playerId: botId, cardInstanceId: gh.instanceId };
    }
    return { type: 'pass_response', playerId: botId };
  }

  if (view.phase === 'resilience_window') {
    if (view.resilienceTargetId === botId) {
      const lm = hand.find((c) => c.defId === 'last-moment');
      if (lm && me.characterId !== 'mabrouka') {
        return { type: 'play_card', playerId: botId, cardInstanceId: lm.instanceId };
      }
    }
    return { type: 'pass_resilience_yellow', playerId: botId };
  }

  if (view.phase === 'resilience_choose_shadow') {
    if (view.resilienceChooserId !== botId || !view.resilienceTargetId) return null;
    const target = view.players.find((p) => p.id === view.resilienceTargetId);
    if (!target) return null;
    const knownMirage = target.shadows.find((s) => !s.revealed && s.kind === 'mirage');
    const hidden = target.shadows.filter((s) => !s.revealed);
    if (hidden.length === 0) return null;
    const pick = knownMirage ?? hidden[nextIntInclusive(stateRng, 0, hidden.length - 1)]!;
    return { type: 'choose_resilience_shadow', playerId: botId, shadowId: pick.id };
  }

  if (view.phase === 'night_vote') {
    if (others.length === 0) return null;
    const nonAllies = others.filter((p) => !p.isMirageAlly);
    const pool = me.isMirageAlly && nonAllies.length > 0 ? nonAllies : others;
    const pick = pickTargetByUtility(pool, true, stateRng) ?? pool[0]!;
    return { type: 'night_vote', playerId: botId, targetId: pick.id };
  }

  if (view.phase === 'night_guide') {
    // Only guide protects; if bot is Wanis and not shackled & unused, may self-protect.
    const amGuide = me.shadows.some((s) => s.kind === 'guide') || me.hasShield;
    if (amGuide && others.length > 0) {
      const target = pickTargetByUtility(others, false, stateRng) ?? others[0]!;
      return { type: 'night_guide_protect', playerId: botId, targetId: target.id };
    }
    if (me.characterId === 'wanis' && !me.onceAbilityUsed && !me.blueCards.some((b) => b.defId === 'shackle')) {
      return { type: 'night_wanis_protect', playerId: botId };
    }
    return null;
  }

  if (view.phase === 'night_risk') {
    const hidden = me.shadows.filter((s) => !s.revealed);
    const isSalihaNight1 = me.characterId === 'saliha' && view.night?.nightNumber === 1;
    const shouldReveal = hidden.length > 2 && !isSalihaNight1 && nextIntInclusive(stateRng, 0, 9) < 3;
    if (shouldReveal) {
      const s = hidden[nextIntInclusive(stateRng, 0, hidden.length - 1)]!;
      return { type: 'night_risk_decision', playerId: botId, decision: 'reveal', shadowId: s.id };
    }
    return { type: 'night_risk_decision', playerId: botId, decision: 'risk' };
  }

  if (view.phase !== 'turn' || view.activePlayerId !== botId) return null;

  const st = view.selfTurn;
  const alreadyDrew = st?.drewThisTurn ?? false;
  const alreadyPlayed = st?.playedCardThisTurn ?? false;
  const tracesPlayed = st?.tracesPlayedThisTurn ?? 0;
  const usedPeek = st?.usedDinarPeekThisTurn ?? false;

  // Turn decision: 1) Optional dinar peek if rich, not Bashir, and unused this turn.
  if (
    !usedPeek &&
    me.dinars >= 1 &&
    me.characterId !== 'bashir' &&
    others.length > 0 &&
    nextIntInclusive(stateRng, 0, 9) < 3
  ) {
    const unknownTarget = others.find((o) => o.shadows.some((s) => !s.revealed && !s.kind));
    const unknownShadow = unknownTarget?.shadows.find((s) => !s.revealed && !s.kind);
    if (unknownTarget && unknownShadow) {
      return { type: 'use_dinar_peek', playerId: botId, targetId: unknownTarget.id, shadowId: unknownShadow.id };
    }
  }

  // 2) Try playing a high-utility card from hand (~60% chance when holding playable cards).
  const shackled = me.blueCards.some((b) => b.defId === 'shackle');
  if (!alreadyDrew && hand.length > 0 && others.length > 0 && nextIntInclusive(stateRng, 0, 9) < 6) {
    const salemBlocked = me.characterId === 'salem' && !shackled && tracesPlayed >= 1;
    const playableRed = salemBlocked
      ? undefined
      : hand.find((c) => {
          const d = getCardDef(c.defId);
          if (d.type !== 'red') return false;
          if (d.id === 'trace-3' && me.characterId === 'mansour' && !shackled) return false;
          return true;
        });
    if (playableRed) {
      const target = pickTargetByUtility(
        me.isMirageAlly ? others.filter((o) => !o.isMirageAlly) : others,
        true,
        stateRng,
      );
      if (target) {
        return { type: 'play_card', playerId: botId, cardInstanceId: playableRed.instanceId, targetId: target.id };
      }
    }

    // Dinar card to a non-Darwish ally.
    const dinarCard = hand.find((c) => c.defId === 'dinar-card');
    if (dinarCard) {
      const nonDarwish = others.filter((o) => o.characterId !== 'darwish');
      const target = pickTargetByUtility(nonDarwish, false, stateRng);
      if (target) {
        return { type: 'play_card', playerId: botId, cardInstanceId: dinarCard.instanceId, targetId: target.id };
      }
    }

    // Oasis breath if holding 7+ dinars and an eliminated human exists.
    const breath = hand.find((c) => c.defId === 'oasis-breath');
    const fallenHuman = view.players.find(
      (p) => !p.alive && p.shadows.filter((s) => s.revealed && s.kind !== 'mirage').length >= 2,
    );
    if (breath && me.dinars >= 7 && fallenHuman) {
      return { type: 'play_card', playerId: botId, cardInstanceId: breath.instanceId, targetId: fallenHuman.id };
    }

    // Green disruptive cards.
    const nap = hand.find((c) => c.defId === 'nap');
    if (nap) {
      const target = pickTargetByUtility(others, true, stateRng);
      if (target) return { type: 'play_card', playerId: botId, cardInstanceId: nap.instanceId, targetId: target.id };
    }
    const fire = hand.find((c) => c.defId === 'fire');
    if (fire && !(me.characterId === 'masouda' && !shackled)) {
      const target = pickTargetByUtility(others, true, stateRng);
      if (target) return { type: 'play_card', playerId: botId, cardInstanceId: fire.instanceId, targetId: target.id };
    }
  }

  // 3) Otherwise draw two (only if no card was played this turn and deck has cards), else end turn.
  if (!alreadyPlayed && !alreadyDrew && view.deckCount > 0) {
    return { type: 'draw_two', playerId: botId };
  }
  return { type: 'end_turn', playerId: botId };
}

/** Public helper returning the bot's next legal action using ONLY its fog-of-war PlayerView. */
export function chooseBotAction(state: GameState, botId: string): GameAction | null {
  const view = getPlayerView(state, botId);
  return chooseBotActionFromView(view, state.rng, botId);
}
