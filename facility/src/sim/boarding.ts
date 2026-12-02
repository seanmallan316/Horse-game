import type { Ctx } from '../core/context';
import { addHorse, freeStall } from '../core/actions';
import { clamp } from '../core/rng';
import { structureById } from '../core/query';
import { randomHorse, randomOwner } from '../horses/horseData';

export function boardingIncome(ctx: Ctx): number {
  return ctx.state.horses.reduce((a, h) => a + (h.boarder?.fee ?? 0), 0);
}

/** Daily fee an owner pays at a given rating: wealthier owners come to higher-rated yards. */
export function feeForRating(r: number): number {
  return Math.round((40 + Math.pow(r, 1.6) * 26) / 5) * 5;
}

/** Morning: boarder satisfaction, departures and new arrivals. */
export function dailyBoarding(ctx: Ctx): void {
  const st = ctx.state;
  for (const h of st.horses.slice()) {
    const b = h.boarder;
    if (!b) continue;
    const stall = structureById(ctx, h.stableId)?.clean?.[h.stall] ?? 60;
    const q = ((100 - h.hunger) + h.morale + h.energy * 0.5 + stall + (100 - h.fatigue) * 0.5) / 4;
    // owners paying more expect more
    const expect = 52 + (b.fee - 80) * 0.06;
    b.satisfaction = clamp(b.satisfaction + (q - expect) * 0.45 + (h.injuryDays > 0 ? -12 : 0), 0, 100);
    if (b.satisfaction < 25) {
      st.horses = st.horses.filter((x) => x !== h);
      ctx.bus.emit('toast', { text: `${b.owner} has moved ${h.name} to another yard (unhappy with care).`, kind: 'bad' });
      ctx.bus.emit('horsesChanged', undefined);
    }
  }

  if (st.rating < 1.5) return;
  const stalls = st.structures.filter((s) => s.kind === 'stable').length * 4;
  const boarders = st.horses.filter((h) => h.boarder).length;
  if (boarders >= Math.ceil(stalls * 0.6)) return;
  const slot = freeStall(ctx, ['stable']);
  if (!slot) return;
  const chance = 0.18 + 0.14 * (st.rating - 1.5);
  if (ctx.rand() > chance) return;
  const spec = randomHorse(ctx.rand, st.reputation, (st.rating - 2) * 4);
  const owner = randomOwner(ctx.rand);
  const fee = feeForRating(st.rating);
  const h = addHorse(ctx, spec, slot, { owner, fee, satisfaction: 65 });
  ctx.bus.emit('toast', { text: `${owner} is boarding ${h.name} with you for $${fee}/day.`, kind: 'money' });
}
