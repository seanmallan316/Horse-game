import type { Ctx } from './context';
import { changeFunds } from './actions';
import { bump, today } from './progress';
import { mulberry32 } from './rng';
import { S } from '../ui/strings';

/** Three little jobs a day: one care job, one building job, one fun job. */
export interface JobDef {
  id: string;
  icon: string;
  /** counter in today's log that measures it */
  key: string;
  group: 'care' | 'build' | 'fun';
  target(ctx: Ctx): number;
  possible(ctx: Ctx): boolean;
}

const own = (ctx: Ctx): number => ctx.state.horses.filter((h) => !h.boarder).length;
const has = (ctx: Ctx, kind: string): boolean => ctx.state.structures.some((s) => s.kind === kind);

export const JOBS: JobDef[] = [
  { id: 'brush', icon: 'sparkle', key: 'brushes', group: 'care', target: (c) => Math.min(2, own(c)), possible: (c) => own(c) >= 1 },
  { id: 'feed', icon: 'carrot', key: 'fed', group: 'care', target: (c) => Math.min(3, own(c)), possible: (c) => own(c) >= 1 },
  { id: 'pet', icon: 'heart', key: 'pets', group: 'care', target: () => 1, possible: (c) => own(c) >= 1 },
  { id: 'treats', icon: 'carrot', key: 'treats', group: 'care', target: () => 3, possible: (c) => own(c) >= 1 },
  { id: 'flowerbed', icon: 'flowerbed', key: 'built_flowerbed', group: 'build', target: () => 1, possible: (c) => c.state.funds >= 300 },
  { id: 'bench', icon: 'bench', key: 'built_bench', group: 'build', target: () => 1, possible: (c) => c.state.funds >= 400 },
  { id: 'paths', icon: 'path', key: 'paths', group: 'build', target: () => 3, possible: (c) => c.state.funds >= 200 },
  { id: 'train', icon: 'bolt', key: 'sessions', group: 'fun', target: () => 1, possible: (c) => own(c) >= 1 && (has(c, 'arena') || has(c, 'jumping') || has(c, 'dressage')) },
  { id: 'field', icon: 'paddock', key: 'fielded', group: 'fun', target: () => 1, possible: (c) => own(c) >= 1 && has(c, 'paddock') },
  { id: 'dress', icon: 'hanger', key: 'dressups', group: 'fun', target: () => 1, possible: (c) => own(c) >= 1 },
  { id: 'photo', icon: 'camera', key: 'photos', group: 'fun', target: () => 1, possible: () => true },
  { id: 'jumps', icon: 'hurdle', key: 'jumps', group: 'fun', target: () => 3, possible: (c) => own(c) >= 1 && has(c, 'jumping') },
];

export const JOB_REWARD = 250;
export const ALL_JOBS_BONUS = 500;

function dayOf(ctx: Ctx): number {
  return Math.floor(ctx.state.minutes / 1440) + 1;
}

/** Make sure today's three jobs exist (picked from what is possible on this farm). */
export function ensureJobs(ctx: Ctx): void {
  const st = ctx.state;
  const day = dayOf(ctx);
  if (st.jobs && st.jobs.day === day && st.jobs.list.length >= 3) return;
  const rand = mulberry32(st.seed + day * 7717);
  // keep jobs already given today; fill any missing kind that has become possible (e.g. first horse)
  const list = st.jobs && st.jobs.day === day ? st.jobs.list : [];
  const before = list.length;
  for (const g of ['care', 'build', 'fun'] as const) {
    if (list.some((j) => JOBS.find((d) => d.id === j.id)?.group === g)) continue;
    const opts = JOBS.filter((j) => j.group === g && j.possible(ctx));
    if (opts.length) list.push({ id: opts[Math.floor(rand() * opts.length)].id, done: false });
  }
  const order = ['care', 'build', 'fun'];
  list.sort((a, b) => order.indexOf(JOBS.find((d) => d.id === a.id)!.group) - order.indexOf(JOBS.find((d) => d.id === b.id)!.group));
  if (st.jobs && st.jobs.day === day && list.length === before) return;
  st.jobs = { day, list };
  ctx.bus.emit('jobsChanged', undefined);
}

export function jobProgress(ctx: Ctx, id: string): { have: number; need: number } {
  const def = JOBS.find((j) => j.id === id)!;
  const need = Math.max(1, def.target(ctx));
  return { have: Math.min(need, today(ctx)[def.key] ?? 0), need };
}

/** Tick off finished jobs and pay the little rewards. Cheap: call a couple of times a second. */
export function checkJobs(ctx: Ctx): string[] {
  ensureJobs(ctx);
  const st = ctx.state;
  const finished: string[] = [];
  for (const j of st.jobs!.list) {
    if (j.done) continue;
    const p = jobProgress(ctx, j.id);
    if (p.have < p.need) continue;
    j.done = true;
    finished.push(j.id);
    changeFunds(ctx, JOB_REWARD, `Job done: ${S.dailyJobs.text[j.id](p.need)}`);
  }
  if (finished.length) {
    if (st.jobs!.list.every((j) => j.done)) {
      changeFunds(ctx, ALL_JOBS_BONUS, 'All jobs done!');
      bump(ctx, 'allJobs');
      ctx.bus.emit('toast', { text: S.dailyJobs.allDone(ALL_JOBS_BONUS), kind: 'money' });
    }
    ctx.bus.emit('sfx', { name: 'coin' });
    ctx.bus.emit('jobsChanged', undefined);
  }
  return finished;
}
