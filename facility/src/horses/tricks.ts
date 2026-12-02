import type { Ctx } from '../core/context';
import type { Horse } from '../core/types';
import { bump } from '../core/progress';
import { clamp } from '../core/rng';
import { S } from '../ui/strings';

export type Trick = 'bow' | 'spin' | 'wave' | 'nod';
export const TRICKS: Trick[] = ['bow', 'nod', 'wave', 'spin'];
/** progress per practice session (three sessions learn a trick) */
const STEP = 34;
/** game minutes between practice sessions for one horse */
const REST_MINUTES = 90;

export function trickProgress(h: Horse, t: Trick): number {
  return h.tricks?.[t] ?? 0;
}

export function knows(h: Horse, t: Trick): boolean {
  return trickProgress(h, t) >= 100;
}

export function knownTricks(h: Horse): Trick[] {
  return TRICKS.filter((t) => knows(h, t));
}

/** Why this horse can't practise right now (or null). */
export function practiceBlocker(ctx: Ctx, h: Horse): string | null {
  if (h.growDays > 0) return S.tricks.tooYoung;
  if (h.energy < 15) return S.tricks.tired;
  const last = h.trickAt ?? -1e9;
  if (ctx.state.minutes - last < REST_MINUTES) return S.tricks.rest;
  return null;
}

/** One practice session: a bit tiring, lots of fun. Returns true when the trick was just learned. */
export function practiseTrick(ctx: Ctx, h: Horse, t: Trick): boolean {
  const why = practiceBlocker(ctx, h);
  if (why) {
    ctx.bus.emit('toast', { text: why, kind: 'info' });
    return false;
  }
  const tr = (h.tricks ??= {});
  const before = tr[t] ?? 0;
  if (before >= 100) return false;
  // clever (cheeky / brave) horses pick tricks up a little faster
  const step = STEP + (h.trait === 'cheeky' || h.trait === 'brave' ? 8 : 0);
  tr[t] = Math.min(100, before + step);
  h.trickAt = ctx.state.minutes;
  bump(ctx, 'trickPractice');
  h.energy = clamp(h.energy - 8, 0, 100);
  h.morale = clamp(h.morale + 3, 0, 100);
  ctx.bus.emit('trick', { id: h.id, trick: t });
  if (tr[t] >= 100) {
    bump(ctx, 'tricks');
    ctx.bus.emit('toast', { text: S.tricks.learned(h.name, S.tricks.name[t]), kind: 'good' });
    ctx.bus.emit('celebrate', { x: h.x, z: h.z, big: true });
    ctx.bus.emit('sfx', { name: 'star' });
    return true;
  }
  ctx.bus.emit('toast', { text: S.tricks.practised(h.name, S.tricks.name[t]), kind: 'info' });
  ctx.bus.emit('horseUpdated', h);
  return false;
}
