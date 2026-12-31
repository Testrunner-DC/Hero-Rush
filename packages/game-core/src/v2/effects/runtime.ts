import { signalCardV2 } from "../cardSignals";
import { applyAtomicOperationsV2, expireTurnEffectsV2 } from "./atomicOps";
import { getEffectForCardInstanceV2, triggerLookupV2 } from "./registry";
import { otherPlayerV2 } from "../invariants";
import { cardControllerV2, effectSourceZoneV2 } from "../control";
import { isCardEffectSuppressedV2 } from "./suppression";
import { normalizeEffectTargetsV2 } from "./targeting";
import type { GameEventV2, GameStateV2, PlayerIndex, QueuedEffectV2, ValueEffectResumeV2 } from "../model";

export function queueActivatedEffectV2(
  state: GameStateV2,
  actor: PlayerIndex,
  sourceCardId: string,
  effectId: string,
  targetCardIds: readonly string[] = [],
): { state: GameStateV2; event: GameEventV2 } | null {
  const card = state.cards[sourceCardId];
  if (!card) return null;
  if (isCardEffectSuppressedV2(state, sourceCardId)) return null;
  const definition = getEffectForCardInstanceV2(state, sourceCardId, effectId);
  if (!definition?.activation) return null;
  const queued: QueuedEffectV2 = {
    id: `effect:${state.revision + 1}:${state.effects.queue.length}`,
    sourceCardId,
    controller: actor,
    effectId,
    trigger: "manual",
    optional: false,
    operations: definition.buildOperations(state, actor, sourceCardId, targetCardIds),
  };
  return {
    state: { ...state, effects: { ...state.effects, queue: [...state.effects.queue, queued] } },
    event: { type: "EFFECT_QUEUED", actor, sourceCardId, effectId },
  };
}

type Resume = ValueEffectResumeV2 & { events: GameEventV2[] };

export function resolveEffectQueueV2(
  input: GameStateV2,
  resume?: Resume,
): { state: GameStateV2; events: GameEventV2[] } {
  let state: GameStateV2 = { ...input, effects: { ...input.effects, resolving: true } };
  if (resume) state.effects.queue = [resume.effect, ...state.effects.queue];
  const events: GameEventV2[] = [];
  while (state.effects.queue.length > 0 && state.status === "playing") {
    const [effect, ...remaining] = state.effects.queue;
    state = { ...state, effects: { ...state.effects, queue: remaining } };
    const sourceCard = state.cards[effect.sourceCardId];
    const definition = getEffectForCardInstanceV2(state, effect.sourceCardId, effect.effectId);
    if (sourceCard && !resume) {
      // 304.1.g.2/g.4, 304.2.d: only a committed hand effect is shown.
      // No sourceCardId here: a rules reveal must not resume an effect's
      // own reveal-and-select operation (e.g. SD01-009).
      const first = effect.operations[0];
      const revealsSelf = first?.kind === "REVEAL" && first.cardIds.includes(effect.sourceCardId);
      if (!revealsSelf && (!definition?.sourceZones || definition.sourceZones.includes("hand"))
        && state.players[effect.controller].hand.includes(effect.sourceCardId)) {
        events.push({ type: "CARDS_REVEALED", presentationOnly: true, cards: [
          { instanceId: effect.sourceCardId, definitionId: sourceCard.definitionId },
        ] });
      }
      events.push({
        type: "EFFECT_PRESENTED",
        actor: effect.controller,
        sourceCardId: effect.sourceCardId,
        definitionId: sourceCard.definitionId,
        effectId: effect.effectId,
        effectLabel: definition?.label ?? effect.effectId,
        // An accepted trigger or later part of the same clause needs no second owner presentation.
        ...(definition?.optional || definition?.continuation || definition?.follows ? { confirmed: true as const } : {}),
        activation: effect.trigger === "manual"
          ? definition?.activation === "response" ? "response" : "action"
          : "trigger",
      });
    }
    const applied = applyAtomicOperationsV2(state, effect.operations, effect.sourceCardId,
      { previousSucceeded: resume?.previousSucceeded ?? true });
    state = applied.state;
    events.push(...applied.events);
    if (state.valueOrdering) {
      const last = applied.trace.at(-1)!;
      state = { ...state, valueOrdering: {
        ...state.valueOrdering,
        events: [...(resume?.events ?? []), ...events],
        resume: {
          effect: { ...effect, operations: effect.operations.slice(applied.trace.length) },
          previousSucceeded: last.succeeded && !last.partial,
        },
      } };
      break;
    }
    const steps = applied.trace.filter(step => step.kind !== "MARK_EFFECT_USED");
    const result = resume || !steps.length ? "unknown"
      : steps.every(step => step.succeeded && !step.partial) && applied.trace.length === effect.operations.length ? "complete"
      : steps.some(step => step.succeeded || step.partial) ? "partial" : "failed";
    const quantity = applied.events.reduce((n, e) =>
      e.type === "CARDS_PLACED_IN_BASE" && e.face === "down" ? n + e.cardIds.length : n, 0);
    resume = undefined;
    events.push(signalCardV2({ type: "EFFECT_RESOLVED", effectInstanceId: effect.id }, { effect, result, quantity }));
    state = {
      ...state,
      effects: {
        ...state.effects,
        resolvedEffectIds: [...state.effects.resolvedEffectIds, effect.id],
      },
    };
  }
  state = { ...state, effects: { ...state.effects, resolving: false } };
  return { state, events };
}

export function collectTriggeredEffectsV2(
  state: GameStateV2,
  events: readonly GameEventV2[],
): QueuedEffectV2[] {
  const candidates: QueuedEffectV2[] = [];
  appendTriggers(state, events, candidates);
  return candidates;
}

// Base-count abilities also see deployments, calls, detachments and moves.
// Use an identity-free trigger only inside the queue, never a second public event.
function baseIncrease(state: GameStateV2, event: GameEventV2): GameEventV2 | undefined {
  let actor: PlayerIndex | undefined;
  if (event.type === "BASE_DEPLOYED") actor = event.actor;
  if (event.type === "CHARACTER_SUMMONED" && event.destination === "base") actor = event.actor;
  if (event.type === "BATTLE_BASE_MOVED" && event.destination === "base" && !event.swap) actor = event.actor;
  if (event.type === "CARD_ATTACHED") actor = event.baseIncreaseActor;
  if (event.type === "CARD_DETACHED" && event.destination === "base" && !event.swap && !event.sameBase) {
    actor = ([0, 1] as const).find(seat => state.players[seat].baseCards.includes(event.cardId));
  }
  if (actor !== undefined) return { type: "CARDS_PLACED_IN_BASE", actor, face: event.type === "BASE_DEPLOYED" ? "down" : "up", cardIds: [] };
}

function appendTriggers(
  state: GameStateV2,
  events: readonly GameEventV2[],
  candidates: QueuedEffectV2[],
  pending?: readonly QueuedEffectV2[],
  sources?: GameStateV2["cards"][string][],
): void {
  let cards = sources;
  let eventIndex = -1;
  for (const event of events) {
    // Display-only notices create neither trigger timings nor gaps in
    // deterministic trigger IDs used by saved decisions and replays.
    if (event.type === "CARDS_REVEALED" && event.presentationOnly) continue;
    eventIndex++;
    const increase = baseIncrease(state, event);
    if (increase) appendTriggers(state, [increase], candidates, pending, cards);
    // 301.51 / R-032. Re-selection, redirection and interception establish a
    // fresh target, not another attack. Adapt the context only for target
    // listeners; never publish or count a second declaration.
    const retarget = event.type === "ATTACK_TARGET_REDIRECTED" ? event
      : event.type === "KEYWORD_ACTIVATED" && event.keyword === "intercept" && state.battle?.attackerId
        ? { attackerId: state.battle.attackerId, target: { kind: "character" as const, cardId: event.sourceCardId } }
        : null;
    const triggerEvent: GameEventV2 = retarget
      ? { type: "ATTACK_DECLARED", actor: state.activePlayer, attackerId: retarget.attackerId, target: retarget.target }
      : event;
    if (event.type === "CARDS_PLACED_IN_BASE" && (event.swap || event.sameBase)) continue;
    const lookup = triggerLookupV2(state, triggerEvent.type);
    if (!lookup) continue;
    cards ??= Object.values(state.cards);
    const context = { triggerEvent };
    for (const controller of [state.activePlayer, otherPlayerV2(state.activePlayer)] as const) {
      for (const card of cards) {
        const definitions = lookup(card.instanceId);
        if (!definitions?.length || cardControllerV2(state, card.instanceId) !== controller) continue;
        if (isCardEffectSuppressedV2(state, card.instanceId)) continue;
        const zone = effectSourceZoneV2(state, controller, card.instanceId);
        if (!zone) continue;
        for (const definition of definitions) {
          if (retarget && !definition.onAttackTarget) continue;
          if (definition.sourceZones && !definition.sourceZones.includes(zone)) continue;
          const requiredHostId = definition.requiresBattleHost
            ? Object.values(state.players[controller].field).flat().find(id => state.attachments[id]?.includes(card.instanceId))
            : undefined;
          if (definition.requiresBattleHost && !requiredHostId) continue;
          if (definition.eventFilter && !definition.eventFilter(state, controller, card.instanceId, context)) continue;
          if (definition.condition && !definition.condition(state, controller, card.instanceId, context)) continue;
          if (definition.usage === "turn_once") {
            const sameEffect = (item: QueuedEffectV2) => item.sourceCardId === card.instanceId && item.effectId === definition.effectId;
            if (pending?.some(sameEffect) || candidates.some(sameEffect)) continue;
          }
          const requestedTargeting = definition.targeting?.(state, controller, card.instanceId, context);
          const normalized = requestedTargeting
            ? normalizeEffectTargetsV2(state, controller, card.instanceId, definition, requestedTargeting, context)
            : undefined;
          if (normalized === null) continue;
          const targeting = normalized && normalized.max > 0 ? normalized : undefined;
          // A nested timing is uniquely identified by the resolution that
          // produced it. No need to scan historical IDs or renumber siblings.
          const serial = pending
            ? `${state.effects.resolvedEffectIds.length}:${candidates.length}`
            : state.effects.resolvedEffectIds.length + candidates.length;
          candidates.push({
            id: `trigger:${state.revision}:${eventIndex}:${serial}`,
            ...(requiredHostId ? { requiredHostId } : {}),
            sourceCardId: card.instanceId,
            controller,
            effectId: definition.effectId,
            trigger: triggerEvent.type,
            optional: definition.optional ?? false,
            targetingActor: definition.targetingActor === "opponent" ? otherPlayerV2(controller) : controller,
            triggerEvent,
            ...(!targeting && definition.mandatoryHandCheck && !definition.optional ? { recheckHand: true as const } : {}),
            operations: targeting || definition.mandatoryHandCheck ? [] : definition.buildOperations(state, controller, card.instanceId, [], context),
            ...(targeting ? { targeting: {
              choices: targeting.choices,
              min: targeting.min,
              max: targeting.max,
              prompt: targeting.prompt,
              choiceKind: targeting.choiceKind ?? "card",
            } } : {}),
          });
        }
      }
    }
  }
}

type Resolution = { state: GameStateV2; events: GameEventV2[]; limitExceeded?: true };

function scheduleTiming(
  state: GameStateV2,
  candidates: readonly QueuedEffectV2[],
  afterOrder: readonly QueuedEffectV2[],
  orderedBefore: QueuedEffectV2[],
): Resolution | QueuedEffectV2[] {
  // A payment can itself trigger cards. Finish the printed effect (including
  // a resumed player choice) before ordering those derived triggers together.
  if (candidates.length > 1) {
    const next = candidates.find(item => getEffectForCardInstanceV2(state, item.sourceCardId, item.effectId)?.continuation);
    if (next) return [...orderedBefore, {
      ...next, deferredTriggers: [...(next.deferredTriggers ?? []), ...candidates.filter(item => item !== next)],
    }, ...afterOrder];
  }
  const controllers = [state.activePlayer, otherPlayerV2(state.activePlayer)] as const;
  const groups = controllers
    .map((actor) => ({ actor, effects: candidates.filter((effect) => effect.controller === actor) }))
    .filter((group) => group.effects.length > 0);
  for (let index = 0; index < groups.length; index += 1) {
    const group = groups[index];
    if (group.effects.length > 1) {
      const remainingEffects = groups.slice(index + 1).flatMap((item) => item.effects);
      const effectInstanceIds = group.effects.map((effect) => effect.id);
      return {
        state: {
          ...state,
          decision: {
            id: `trigger-order:${group.actor}:${state.revision}`,
            kind: "ORDER_TRIGGERS",
            actor: group.actor,
            choices: effectInstanceIds,
            min: effectInstanceIds.length,
            max: effectInstanceIds.length,
            prompt: "决定同时触发效果的处理顺序",
            continuation: {
              kind: "RESUME_TRIGGER_ORDER",
              orderedBefore,
              currentEffects: group.effects,
              remainingEffects,
              ...(afterOrder.length ? { afterOrder: [...afterOrder] } : {}),
            },
          },
        },
        events: [{ type: "TRIGGER_ORDER_REQUESTED", actor: group.actor, effectInstanceIds }],
      };
    }
    orderedBefore.push(...group.effects);
  }
  return orderedBefore.concat(afterOrder);
}

export function prepareTriggerResolutionV2(
  state: GameStateV2,
  candidates: readonly QueuedEffectV2[],
  afterOrder: readonly QueuedEffectV2[] = [],
  orderedBefore: readonly QueuedEffectV2[] = [],
): Resolution {
  const scheduled = scheduleTiming(state, candidates, afterOrder, [...orderedBefore]);
  return Array.isArray(scheduled) ? prepareEffectResolutionV2(state, scheduled) : scheduled;
}

// 304.1.h–k: each effect produces its own timing. Drain it before moving
// to an already ordered sibling. An interrupted effect stages only its own
// timing, so earlier siblings cannot fire again after a player answers.
export function prepareEffectResolutionV2(
  input: GameStateV2,
  effects: readonly QueuedEffectV2[],
  resume?: Resume,
): Resolution {
  let state = input;
  const events: GameEventV2[] = [];
  let pending = [...effects].reverse();
  let timings = 0;
  while (pending.length && state.status === "playing") {
    const effect = pending.pop()!;
    const before = state;
    const paused = resume;
    resume = undefined;
    const resolved = paused ? resolveEffectQueueV2(state, paused) : resolveOneTrigger(state, effect, pending);
    state = resolved.state;
    if (state.valueOrdering?.resume) {
      const trigger = paused?.trigger ?? {
        pending: [...pending].reverse(),
        hands: [before.players[0].hand, before.players[1].hand] as [string[], string[]],
      };
      state = { ...state, valueOrdering: { ...state.valueOrdering, resume: { ...state.valueOrdering.resume, trigger } } };
      events.push(...resolved.events);
      break;
    }
    if (!resolved.events.length && !effect.deferredTriggers?.length) continue;
    if (state.decision || state.status !== "playing") {
      events.push(...resolved.events);
      break;
    }
    if (state.flow.kind === "END_DISCARD" || state.flow.kind === "TURN_SWITCH") {
      const expired = expireTurnEffectsV2(state);
      state = expired.state;
      resolved.events.push(...expired.events);
    }
    events.push(...resolved.events);
    if (state.status !== "playing") break;

    const children: QueuedEffectV2[] = [...(effect.deferredTriggers ?? [])];
    appendTriggers(state, paused ? [...paused.events, ...resolved.events] : resolved.events, children, pending);
    if (effect.triggerEvent) {
      // Only recheck entrants. Scanning the whole hand would re-fire the
      // original trigger when a draw or a return to hand changes the hand.
      for (const seat of [0, 1] as const) {
        const old = paused?.trigger?.hands[seat] ?? before.players[seat].hand;
        const hand = state.players[seat].hand;
        if (old === hand) continue;
        const entrants = hand.filter(id => !old.includes(id)).map(id => state.cards[id]);
        if (entrants.length) appendTriggers(state, [effect.triggerEvent], children, pending, entrants);
      }
    }
    if (!children.length) continue;
    if (++timings >= 128) return { state: input, events: [], limitExceeded: true };
    if (children.length === 1) {
      pending.push(children[0]);
      continue;
    }
    const scheduled = scheduleTiming(state, children, pending.reverse(), []);
    if (!Array.isArray(scheduled)) return { state: scheduled.state, events: [...events, ...scheduled.events] };
    pending = scheduled.reverse();
  }
  return { state, events };
}

export function resumeValueEffectV2(state: GameStateV2, saved: ValueEffectResumeV2, events: GameEventV2[]): Resolution {
  const resume = { ...saved, events };
  return saved.trigger
    ? prepareEffectResolutionV2(state, [saved.effect, ...saved.trigger.pending], resume)
    : resolveEffectQueueV2(state, resume);
}

function resolveOneTrigger(
  state: GameStateV2,
  queuedEffect: QueuedEffectV2,
  pending: readonly QueuedEffectV2[],
): Resolution {
  // Keep the choice on this instance through other players' ordering and pauses.
  // Resolve it in sequence so any deferred triggers retain their timing.
  if (queuedEffect.declinedAtOrder && queuedEffect.optional) {
    return { state, events: [signalCardV2({ type: "OPTIONAL_EFFECT_CHOSEN", actor: queuedEffect.controller,
      effectInstanceId: queuedEffect.id, resolved: false }, { effect: queuedEffect, result: "skip" })] };
  }
  let effect = queuedEffect;
  const definition = getEffectForCardInstanceV2(state, queuedEffect.sourceCardId, queuedEffect.effectId);
  const { sourceCardId, controller, triggerEvent } = queuedEffect;
  // 301.25.k/o, 304.1: placement is tested at trigger time. When resolving,
  // never address a former host or silently substitute a newly attached one.
  if (queuedEffect.requiredHostId && !state.attachments[queuedEffect.requiredHostId]?.includes(sourceCardId)) {
    return { state, events: [] };
  }
  // A reveal trigger was earned in HAND at the reveal timing. Its source can
  // be placed by the revealing effect before this queued trigger resolves.
  const revealedInHand = triggerEvent?.type === "CARDS_REVEALED" && triggerEvent.fromHandCardIds?.includes(sourceCardId);
  if (!revealedInHand && definition?.sourceZones?.length === 1 && definition.sourceZones[0] === "hand"
    && !state.players[controller].hand.includes(sourceCardId)) return { state, events: [] };
  if (effect.optional && !effect.targeting && definition?.condition
    && !definition.condition(state, controller, sourceCardId, { triggerEvent })) return { state, events: [] };
  // A hand may change between scheduling and resolution (304.1.k/l).
  if (queuedEffect.targeting || queuedEffect.recheckHand) {
    if (cardControllerV2(state, sourceCardId) !== controller) return { state, events: [] };
    const context = { triggerEvent: queuedEffect.triggerEvent };
    // Earlier effects may remove a whole group of targets while leaving enough
    // individual choices to pass the min/max check (e.g. two allies, no enemy).
    const checkAvailability = definition?.mandatoryHandCheck || definition?.validateTargets || definition?.targetingActor === "opponent"
      || queuedEffect.targeting?.choiceKind === "mixed" || queuedEffect.targeting?.choiceKind === "field_location";
    if (!definition?.targeting || (checkAvailability && definition.condition
      && !definition.condition(state, queuedEffect.controller, queuedEffect.sourceCardId, context))) {
      return { state, events: [] };
    }
    const refreshed = normalizeEffectTargetsV2(state, controller, sourceCardId, definition,
      definition.targeting(state, controller, sourceCardId, context), context);
    if (!refreshed) return { state, events: [] };
    if (refreshed.max === 0) {
      const { targeting: _staleTargeting, ...withoutTargeting } = queuedEffect;
      effect = {
        ...withoutTargeting,
        operations: definition.buildOperations(state, queuedEffect.controller, queuedEffect.sourceCardId, [], { triggerEvent: queuedEffect.triggerEvent }),
      };
    } else {
      const { recheckHand: _rechecked, ...rest } = queuedEffect;
      effect = { ...rest, targeting: refreshed };
    }
  }
  if (effect.optional) {
    return {
      state: {
        ...state,
        decision: {
          id: `optional-effect:${effect.controller}:${state.revision}:${effect.id}`,
          kind: "OPTIONAL_EFFECT",
          actor: effect.controller,
          choices: ["resolve", "skip"],
          min: 1,
          max: 1,
          prompt: "是否处理该可选触发效果？",
          continuation: { kind: "RESUME_OPTIONAL_EFFECT", effect, remainingEffects: [...pending].reverse() },
        },
      },
      events: [{ type: "OPTIONAL_EFFECT_REQUESTED", actor: effect.controller, effectInstanceId: effect.id }],
    };
  }
  if (effect.targeting) {
    return {
      state: {
        ...state,
        decision: {
          id: `trigger-targets:${effect.controller}:${state.revision}:${effect.id}`,
          kind: "EFFECT_TARGETS",
          actor: effect.targetingActor ?? effect.controller,
          choices: effect.targeting.choices,
          min: effect.targeting.min,
          max: effect.targeting.max,
          prompt: effect.targeting.prompt,
          choiceKind: effect.targeting.choiceKind ?? "card",
          continuation: { kind: "RESUME_TRIGGER_EFFECT_TARGETS", effect, remainingEffects: [...pending].reverse() },
        },
      },
      events: [{
        type: "EFFECT_TARGETS_REQUESTED",
        actor: effect.targetingActor ?? effect.controller,
        sourceCardId: effect.sourceCardId,
        effectId: effect.effectId,
        min: effect.targeting.min,
        max: effect.targeting.max,
      }],
    };
  }
  // Untargeted effects may refer to the current deck top, bottom or other
  // mutable zones. Never move a card from a stale, pre-order snapshot.
  if (triggerEvent && definition && !definition.targeting) {
    effect = { ...effect, operations: definition.buildOperations(state, controller, sourceCardId, [], { triggerEvent }) };
  }
  return resolveEffectQueueV2({
    ...state,
    effects: { ...state.effects, queue: [...state.effects.queue, effect] },
  });
}
