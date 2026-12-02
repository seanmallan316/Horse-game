import type { Ctx } from '../core/context';
import { hasKind } from '../core/query';
import { isVenue } from '../structures/defs';
import { isWeekend } from '../sim/clock';
import { eligibility } from '../sim/competition';
import { S } from './strings';
import { JOBS, jobProgress } from '../core/jobs';
import { heartsOf } from '../core/bond';

/** Suggest the single most useful next action, so players never get stuck. */
export function nextStep(ctx: Ctx, warnings: string[]): { text: string; icon: string; horse?: number } {
  const st = ctx.state;
  const N = S.next;
  if (!hasKind(ctx, 'stable')) return { text: N.barn, icon: 'stable' };
  if (!st.structures.some((s) => isVenue(s.kind))) return { text: N.ring, icon: 'arena' };
  if (warnings.length) return { text: N.path, icon: 'path' };
  const own = st.horses.filter((h) => !h.boarder);
  if (!own.length) return { text: N.horse, icon: 'market' };
  if (st.funds < 2000) return { text: N.broke, icon: 'coin' };
  const hungry = own.find((h) => h.hunger > 70);
  if (hungry) return { text: N.hungry(hungry.name), icon: 'carrot', horse: hungry.id };
  const tired = own.find((h) => h.task === 'resting' && h.energy < 25);
  if (tired) return { text: N.tired(tired.name), icon: 'moon', horse: tired.id };
  if (isWeekend(st.minutes) && own.some((h) => !eligibility(ctx, h))) return { text: N.show, icon: 'trophy' };
  const untrained = own.find((h) => h.sessions === 0 && h.task === 'resting' && h.growDays === 0);
  if (untrained) return { text: N.train(untrained.name), icon: 'bolt', horse: untrained.id };
  if (!st.staff.some((s) => s.role === 'groom')) return { text: N.helper, icon: 'staff' };
  if (!hasKind(ctx, 'paddock')) return { text: N.field, icon: 'paddock' };
  if (own.length < 2) return { text: N.more, icon: 'market' };
  // something concrete to do right now: today's jobs first (each says where to tap), then making friends
  const job = st.jobs?.list.find((j) => !j.done);
  if (job && N.jobHow[job.id]) {
    const def = JOBS.find((d) => d.id === job.id);
    return { text: N.job(S.dailyJobs.text[job.id](jobProgress(ctx, job.id).need), N.jobHow[job.id]), icon: def?.icon ?? 'star' };
  }
  const friend = own.filter((h) => heartsOf(h) < 5 && (h.task === 'resting' || h.task === 'grazing')).sort((a, b) => (a.bond ?? 0) - (b.bond ?? 0))[0];
  if (friend && (friend.bondToday ?? 0) < 20) return { text: N.friend(friend.name), icon: 'heart', horse: friend.id };
  // still something concrete: dress the farm up, or go for a ride
  const decor = st.structures.filter((s) => ['bench', 'lamppost', 'flowerbed', 'bunting', 'pumpkins', 'trough'].includes(s.kind)).length;
  if (decor < 6 && st.funds > 1500) return { text: N.pretty, icon: 'flowerbed' };
  const rider = own.find((h) => h.task === 'resting' && h.growDays === 0 && h.energy > 40);
  if (rider) return { text: N.ride(rider.name), icon: 'horse', horse: rider.id };
  if (st.rating < 3) return { text: N.stars, icon: 'star' };
  return { text: N.good, icon: 'shows' };
}
