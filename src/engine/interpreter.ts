import { getCardDef } from './data';
import {
  MAX_STACK_DEPTH,
  addDinars,
  burnCard,
  burnTracesOf,
  canEraseTracesOf,
  drawCards,
  drawSingleCard,
  emitEvent,
  executeQibli,
  getPlayer,
  getPlayerOrThrow,
  isShackled,
  queueResilienceIfReached,
  recomputeRopeLink,
  removeCardById,
  removeCardFromGame,
  revealShadow,
  swapCharacters,
  triggerNightPhase,
} from './helpers';
import type { CardInstance, CardOp, GameState, StackEntry } from './types';

export interface OpContext {
  state: GameState;
  entry: StackEntry;
}

type OpHandler = (op: CardOp, ctx: OpContext) => void;

const OPS: Record<CardOp['op'], OpHandler> = {
  add_trace: (op, { state, entry }) => {
    if (op.op !== 'add_trace' || !entry.targetId) return;
    const actor = getPlayerOrThrow(state, entry.actorId);
    const target = getPlayerOrThrow(state, entry.targetId);
    if (!target.alive) {
      burnCard(state, entry.card);
      return;
    }

    let amount = op.amount;
    // Khalifa pro: first trace card he places counts as 2 (if trace-1).
    if (
      actor.character.defId === 'khalifa' &&
      !isShackled(actor) &&
      actor.tracesPlayedThisTurn === 0 &&
      entry.card.defId === 'trace-1'
    ) {
      amount = 2;
    }
    // Khalifa con: heavy trace (trace-3) placed on Khalifa increases by +1 (to 4).
    if (
      target.character.defId === 'khalifa' &&
      !isShackled(target) &&
      entry.card.defId === 'trace-3'
    ) {
      amount += 1;
    }

    entry.card.effectiveTraceValue = amount;
    entry.card.placedBy = actor.id;
    target.traces.push(entry.card);
    actor.tracesPlayedThisTurn++;

    emitEvent(state, 'trace_placed', `وضع ${actor.name} أثراً (+${amount}) على ${target.name}`, {
      actorId: actor.id,
      targetId: target.id,
      meta: { cardId: entry.card.defId, amount },
    });

    queueResilienceIfReached(state, target, actor.id, actor.id);
  },

  erase_traces: (_op, { state, entry }) => {
    if (!entry.targetId) return;
    const target = getPlayerOrThrow(state, entry.targetId);
    if (!target.alive || !canEraseTracesOf(target)) {
      emitEvent(state, 'erase_blocked', `تعذّر محو آثار ${target.name}`, {
        actorId: entry.actorId,
        targetId: target.id,
      });
      return;
    }
    const removed = burnTracesOf(state, target);
    emitEvent(state, 'traces_erased', `مُحيت آثار ${target.name} (${removed} أوراق)`, {
      actorId: entry.actorId,
      targetId: target.id,
    });
  },

  skip_turn: (_op, { state, entry }) => {
    if (!entry.targetId) return;
    const target = getPlayerOrThrow(state, entry.targetId);
    if (!target.alive) return;
    target.skipNextTurn = true;
    emitEvent(state, 'nap_applied', `سيتخطّى ${target.name} دوره القادم`, {
      actorId: entry.actorId,
      targetId: target.id,
    });
  },

  burn_hand: (_op, { state, entry }) => {
    if (!entry.targetId) return;
    const target = getPlayerOrThrow(state, entry.targetId);
    if (!target.alive) return;
    const burnedCount = target.hand.length;
    while (target.hand.length > 0) {
      burnCard(state, target.hand.pop() as CardInstance);
    }
    // Omran con: when his hand is burned, he loses 1 dinar.
    if (target.character.defId === 'omran' && !isShackled(target) && burnedCount > 0 && target.dinars > 0) {
      target.dinars -= 1;
    }
    emitEvent(state, 'hand_burned', `احترقت يد ${target.name} (${burnedCount} أوراق)`, {
      actorId: entry.actorId,
      targetId: target.id,
    });
  },

  transfer_hand: (_op, { state, entry }) => {
    if (!entry.targetId || !entry.secondaryTargetId) return;
    const from = getPlayerOrThrow(state, entry.targetId);
    const to = getPlayerOrThrow(state, entry.secondaryTargetId);
    if (!from.alive || !to.alive) return;
    if (from.character.defId === 'bashir' && !isShackled(from)) return;
    const count = from.hand.length;
    while (from.hand.length > 0) {
      to.hand.push(from.hand.shift() as CardInstance);
    }
    emitEvent(state, 'hand_transferred', `نُقلت يد ${from.name} (${count}) إلى ${to.name}`, {
      actorId: entry.actorId,
      targetId: from.id,
      meta: { toId: to.id },
    });
  },

  saddlebag_choice: (_op, { state, entry }) => {
    if (!entry.targetId || !entry.saddlebagChoice) return;
    const actor = getPlayerOrThrow(state, entry.actorId);
    const target = getPlayerOrThrow(state, entry.targetId);
    if (!target.alive) return;

    if (entry.saddlebagChoice === 'swap_character') {
      swapCharacters(state, actor, target, actor.id);
      return;
    }

    if (entry.saddlebagChoice === 'take_hand') {
      if (target.character.defId === 'bashir' && !isShackled(target)) return;
      const count = target.hand.length;
      while (target.hand.length > 0) {
        actor.hand.push(target.hand.shift() as CardInstance);
      }
      emitEvent(state, 'saddlebag_hand', `أخذ ${actor.name} يد ${target.name} (${count})`, {
        actorId: actor.id,
        targetId: target.id,
      });
      if (target.character.defId === 'taher' && !isShackled(target)) {
        drawSingleCard(state, actor);
      }
      return;
    }

    if (entry.saddlebagChoice === 'take_dinar') {
      if (target.dinars <= 0) return;
      target.dinars -= 1;
      addDinars(actor, 1);
      emitEvent(state, 'saddlebag_dinar', `أخذ ${actor.name} ديناراً من ${target.name}`, {
        actorId: actor.id,
        targetId: target.id,
      });
      if (target.character.defId === 'taher' && !isShackled(target)) {
        drawSingleCard(state, actor);
      }
    }
  },

  untie_blue: (_op, { state, entry }) => {
    if (!entry.targetId || !entry.untieCardInstanceId) return;
    const actor = getPlayerOrThrow(state, entry.actorId);
    const target = getPlayerOrThrow(state, entry.targetId);
    const cardIdx = target.blueCards.findIndex((c) => c.instanceId === entry.untieCardInstanceId);
    if (cardIdx === -1) return;

    const [blueCard] = target.blueCards.splice(cardIdx, 1);
    const card = blueCard as CardInstance;

    if (entry.untieMoveToPlayerId) {
      const dest = getPlayer(state, entry.untieMoveToPlayerId);
      if (
        dest &&
        dest.alive &&
        !(card.defId === 'rope' && dest.character.defId === 'fatima' && !isShackled(dest))
      ) {
        dest.blueCards.push(card);
        emitEvent(state, 'blue_moved', `نقل ${actor.name} ورقة زرقاء من ${target.name} إلى ${dest.name}`, {
          actorId: actor.id,
          targetId: dest.id,
        });
        // Mansour pro: moving a blue or green card draws 2 cards.
        if (actor.character.defId === 'mansour' && !isShackled(actor)) {
          drawCards(state, actor, 2);
        }
      } else {
        burnCard(state, card);
      }
    } else {
      burnCard(state, card);
      emitEvent(state, 'blue_removed', `أزال ${actor.name} ورقة زرقاء من ${target.name}`, {
        actorId: actor.id,
        targetId: target.id,
      });
    }

    // Ruling row 4: Recompute rope link immediately whenever a rope card moves or burns.
    recomputeRopeLink(state);
  },

  give_dinar: (op, { state, entry }) => {
    if (op.op !== 'give_dinar' || !entry.targetId) return;
    const target = getPlayerOrThrow(state, entry.targetId);
    if (!target.alive || target.character.defId === 'darwish') return;
    const gained = addDinars(target, op.amount);
    emitEvent(state, 'dinar_given', `مُنح ${target.name} ${gained} دينار ملح`, {
      actorId: entry.actorId,
      targetId: target.id,
    });
  },

  revive_human: (_op, { state, entry }) => {
    if (!entry.targetId) return;
    const actor = getPlayerOrThrow(state, entry.actorId);
    const target = getPlayerOrThrow(state, entry.targetId);
    if (state.phase === 'ended' || target.alive || target.eliminatedWithMirage) return;
    if (actor.dinars < 7) return;

    const revealedHumans = target.shadows.filter((s) => s.revealed && s.kind !== 'mirage');
    if (revealedHumans.length < 2) return;

    actor.dinars -= 7;
    // Flip 2 revealed human shadows back face-down.
    const toFlip = revealedHumans.slice(0, 2);
    for (const s of toFlip) {
      s.revealed = false;
      delete s.revealedAtTurn;
    }
    target.alive = true;
    delete target.eliminatedTurn;
    // Returned player starts with an empty hand (already empty on elimination).
    emitEvent(state, 'player_revived', `عاد ${target.name} بنفَس الواحة و7 دنانير بظلين مقلوبين`, {
      actorId: actor.id,
      targetId: target.id,
    });
  },

  attach_blue: (op, { state, entry }) => {
    if (op.op !== 'attach_blue' || !entry.targetId) return;
    const target = getPlayerOrThrow(state, entry.targetId);
    if (!target.alive) {
      burnCard(state, entry.card);
      return;
    }
    if (op.blueKind === 'rope' && target.character.defId === 'fatima' && !isShackled(target)) {
      burnCard(state, entry.card);
      return;
    }
    target.blueCards.push(entry.card);
    if (op.blueKind === 'tongue') {
      target.tongueTiedRounds = Math.max(target.tongueTiedRounds, 1);
    }
    if (op.blueKind === 'rope') {
      recomputeRopeLink(state);
    }
    emitEvent(state, 'blue_attached', `وُضعت ورقة ${op.blueKind} أمام ${target.name}`, {
      actorId: entry.actorId,
      targetId: target.id,
    });
  },

  reflect_traces: (_op, { state, entry }) => {
    const pending = state.pendingResilience;
    if (!pending) return;
    const target = getPlayerOrThrow(state, pending.targetId);
    const lastActorId = pending.lastTraceActorId;
    const lastActor = lastActorId ? getPlayer(state, lastActorId) : undefined;

    // Ruling row 5: Last Moment when last trace actor already exited -> burn traces only.
    if (!lastActor || !lastActor.alive) {
      const burned = burnTracesOf(state, target);
      state.pendingResilience = undefined;
      emitEvent(
        state,
        'last_moment_no_actor',
        `آخر لحظة: صاحب آخر أثر خارج — أُحرقت آثار ${target.name} فقط (${burned})`,
        { actorId: entry.actorId, targetId: target.id },
      );
      return;
    }

    // Move all traces from target to lastActor.
    const moved = target.traces.length;
    while (target.traces.length > 0) {
      const c = target.traces.shift() as CardInstance;
      c.placedBy = target.id;
      lastActor.traces.push(c);
    }
    const resumePhase = pending.resumePhase;
    state.pendingResilience = undefined;

    emitEvent(
      state,
      'last_moment_reflected',
      `آخر لحظة: عكست ${target.name} آثارها (${moved}) على ${lastActor.name}`,
      { actorId: target.id, targetId: lastActor.id },
    );

    queueResilienceIfReached(state, lastActor, target.id, target.id, {
      reflected: true,
      resumePhase,
    });
  },

  counter_top: (_op, { state, entry }) => {
    // Targets the stack entry immediately below this Guard Hand (LIFO: top of remaining stack).
    const targetEntry = state.stack[state.stack.length - 1];
    if (!targetEntry) return;
    const targetDef = getCardDef(targetEntry.card.defId);
    if (targetDef.type === 'black') return;
    targetEntry.cancelled = true;
    emitEvent(state, 'card_countered', `ألغت يد الحارس ورقة ${targetDef.name}`, {
      actorId: entry.actorId,
      targetId: targetEntry.actorId,
      meta: { counteredCard: targetDef.id },
    });
  },

  reveal_shadow_of_target: (_op, { state, entry }) => {
    if (!entry.targetId) return;
    const target = getPlayerOrThrow(state, entry.targetId);
    if (!target.alive || target.hand.length < 8) return;
    const unrevealed = target.shadows.find((s) => !s.revealed);
    if (!unrevealed) return;
    emitEvent(state, 'mirror_triggered', `مرآة: كُشف ظل لـ ${target.name}`, {
      actorId: entry.actorId,
      targetId: target.id,
    });
    revealShadow(state, target, unrevealed.id, { lastTraceActorId: entry.actorId });
  },

  start_night: (_op, { state, entry }) => {
    triggerNightPhase(state, entry.actorId);
  },

  trigger_qibli: (_op, { state, entry }) => {
    executeQibli(state, entry.actorId);
  },

  trigger_loop_test: (op, { state, entry }) => {
    if (op.op !== 'trigger_loop_test') return;
    const nextEntry: StackEntry = {
      id: `loop#${state.stackPushCount + 1}`,
      actorId: entry.actorId,
      card: entry.card,
      cancelled: false,
    };
    pushStackEntry(state, nextEntry);
  },
};

export function pushStackEntry(state: GameState, entry: StackEntry): boolean {
  if (state.stackPushCount >= MAX_STACK_DEPTH) {
    state.lastLoopWarning = `Stack loop stopped at depth cap (${MAX_STACK_DEPTH}) for card ${entry.card.defId}`;
    emitEvent(state, 'stack_loop_capped', state.lastLoopWarning);
    return false;
  }
  state.stackPushCount++;
  state.stack.push(entry);
  return true;
}

/** Executes an explicit list of CardOps through the single interpreter. */
export function executeOps(state: GameState, ops: readonly CardOp[], entry: StackEntry): void {
  for (const op of ops) {
    if (state.phase === 'ended') break;
    OPS[op.op](op, { state, entry });
  }
}

/**
 * Resolves the entire LIFO stack from top to bottom (Last-In First-Out).
 * Ensures Guard Hand on Guard Hand resolves cleanly in reverse play order (Ruling row 6).
 */
export function resolveFullStack(state: GameState): void {
  let steps = 0;
  while (state.stack.length > 0) {
    if (steps++ >= MAX_STACK_DEPTH) {
      state.lastLoopWarning = `Stack resolution stopped at depth cap (${MAX_STACK_DEPTH})`;
      emitEvent(state, 'stack_loop_capped', state.lastLoopWarning);
      while (state.stack.length > 0) {
        const dropped = state.stack.pop() as StackEntry;
        if (state.limbo.some((c) => c.instanceId === dropped.card.instanceId)) {
          removeCardById(state.limbo, dropped.card.instanceId, 'limbo');
          burnCard(state, dropped.card);
        }
      }
      break;
    }

    const entry = state.stack.pop() as StackEntry;
    const def = getCardDef(entry.card.defId);

    // Move card out of limbo first if it is destined for burn/removed on resolution or cancel.
    const inLimbo = state.limbo.some((c) => c.instanceId === entry.card.instanceId);

    if (entry.cancelled) {
      if (inLimbo) {
        removeCardById(state.limbo, entry.card.instanceId, 'limbo');
        if (def.destination === 'removed') {
          removeCardFromGame(state, entry.card);
        } else {
          burnCard(state, entry.card);
        }
      }
      continue;
    }

    // For target_traces / target_blue, pop from limbo before op places it onto target.
    if (inLimbo) {
      removeCardById(state.limbo, entry.card.instanceId, 'limbo');
    }

    executeOps(state, def.ops, entry);

    // If the op didn't already place the card onto target's traces or blueCards, send to destination.
    const placedOnPlayer = state.players.some(
      (p) =>
        p.traces.some((c) => c.instanceId === entry.card.instanceId) ||
        p.blueCards.some((c) => c.instanceId === entry.card.instanceId),
    );
    const alreadyInPile =
      state.burn.some((c) => c.instanceId === entry.card.instanceId) ||
      state.removed.some((c) => c.instanceId === entry.card.instanceId);

    if (!placedOnPlayer && !alreadyInPile) {
      if (def.destination === 'removed') {
        removeCardFromGame(state, entry.card);
      } else {
        burnCard(state, entry.card);
      }
    }
  }

  state.stackPushCount = 0;
  state.responsePassedPlayerIds = [];
  state.responseTimerMs = 0;
}
