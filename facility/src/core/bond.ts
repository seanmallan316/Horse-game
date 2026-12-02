import type { Ctx } from './context';
import type { Horse } from './types';
import { bump } from './progress';

/**
 * Horse friendship: a heart meter (0..5 hearts) that grows when the kid cares for a horse herself
 * (petting, brushing, treats, rides). Helpers' work does not count. Growth is capped per in-game day so
 * hearts take a few play sessions: about 2-3 days to 3 hearts, 4-5 days to 5 hearts.
 */
export type Treat = 'carrot' | 'apple' | 'sugar';
export const TREATS: Treat[] = ['carrot', 'apple', 'sugar'];

const PER_HEART = 20;
const DAILY_CAP = 26;

export const BOND_GAIN = { pet: 6, brush: 6, treat: 3, favourite: 7, ride: 9, worldPet: 1.5 } as const;

export function heartsOf(h: Horse): number {
  return Math.min(5, Math.floor((h.bond ?? 0) / PER_HEART));
}

/** 0..1 progress toward the next heart (1 when full) */
export function heartProgress(h: Horse): number {
  if (heartsOf(h) >= 5) return 1;
  return ((h.bond ?? 0) % PER_HEART) / PER_HEART;
}

/** Each horse has a favourite treat (found out the first time it gets one). */
export function favouriteTreat(h: Horse): Treat {
  if (!h.favTreat) {
    let k = h.id * 31;
    for (const ch of h.name) k = (k * 7 + ch.charCodeAt(0)) >>> 0;
    h.favTreat = TREATS[k % TREATS.length];
  }
  return h.favTreat;
}

/** Add friendship points; returns the new heart count if a heart was gained, else 0. */
export function addBond(ctx: Ctx, h: Horse, pts: number): number {
  if (h.boarder) pts *= 0.6; // visitors are friendly too, just a bit shy
  const day = Math.floor(ctx.state.minutes / 1440);
  if (h.bondDay !== day) {
    h.bondDay = day;
    h.bondToday = 0;
  }
  const room = Math.max(0, DAILY_CAP - (h.bondToday ?? 0));
  const gain = Math.min(room, pts);
  if (gain <= 0) return 0;
  const before = heartsOf(h);
  h.bondToday = (h.bondToday ?? 0) + gain;
  h.bond = Math.min(100, (h.bond ?? 0) + gain);
  const after = heartsOf(h);
  if (after > before) {
    bump(ctx, after >= 5 ? 'hearts5' : after >= 3 ? 'hearts3' : 'heartsUp');
    ctx.bus.emit('bondUp', { id: h.id, hearts: after });
    return after;
  }
  return 0;
}

/** Feeding a treat: favourite treats count extra; the first one tells you it is the favourite. */
export function giveTreat(ctx: Ctx, h: Horse, treat: Treat): { loved: boolean; discovered: boolean } {
  const loved = favouriteTreat(h) === treat;
  const discovered = loved && !h.favKnown;
  if (discovered) h.favKnown = true;
  addBond(ctx, h, loved ? BOND_GAIN.favourite : BOND_GAIN.treat);
  return { loved, discovered };
}
