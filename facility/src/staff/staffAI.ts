import { HALF, STAFF_SPEED } from '../core/constants';
import type { Ctx } from '../core/context';
import { clamp } from '../core/rng';
import { horseInStall, structureById, structuresOf } from '../core/query';
import type { Staff, StaffJob, StaffSpec, Structure, Vec2 } from '../core/types';
import { localToWorld } from '../grid/grid';
import { navigate } from '../grid/navigation';
import { DEFS, insideLocal, isHousing, isVenue, stallLayout, VENUE_HALF } from '../structures/defs';
import { effectiveness } from './staffData';

export const SPAWN: Vec2 = { x: 0, z: HALF - 1.5 };

export function createStaff(ctx: Ctx, spec: StaffSpec): Staff {
  return {
    ...spec,
    id: ctx.state.nextId++,
    x: SPAWN.x + (ctx.rand() - 0.5) * 3,
    z: SPAWN.z,
    heading: Math.PI,
    task: 'idle',
    route: [],
    routeIdx: 0,
    atId: 0,
    job: null,
    timer: 0,
    supplies: 0,
    thinkCooldown: 0,
  };
}

/** Where a staff member stands for a job, in the target's local metres. */
function jobSpot(s: Structure, job: StaffJob, staff: Staff): Vec2 {
  const lay = stallLayout(s.kind);
  if (lay && (job.kind === 'groom' || job.kind === 'treat')) return { x: lay.x[job.stall] ?? 0, z: lay.walkZ + 0.4 };
  if (job.kind === 'coach' && isVenue(s.kind)) {
    if (s.kind === 'dressage') return { x: 0, z: -VENUE_HALF.dressage.z + 0.7 };
    return { x: 0.2, z: 0.1 };
  }
  if (job.kind === 'fetch') return { x: 1.4, z: 1.2 };
  // resting: loiter near the entrance with a little spread per person
  const ins = insideLocal(s.kind);
  return { x: ins.x + ((staff.id % 3) - 1) * 0.9, z: ins.z + 0.4 };
}

function assign(ctx: Ctx, st: Staff, job: StaffJob, workMinutes: number): void {
  const target = structureById(ctx, job.targetId);
  if (!target) return;
  const from = st.atId ? structureById(ctx, st.atId) : undefined;
  st.job = job;
  st.route = navigate(ctx, { x: st.x, z: st.z }, from, target, jobSpot(target, job, st));
  st.routeIdx = 0;
  st.task = 'walking';
  st.timer = workMinutes;
  st.atId = 0;
}

function restSpot(ctx: Ctx): Structure | undefined {
  return structuresOf(ctx, 'feedbarn')[0] ?? structuresOf(ctx, 'stable')[0] ?? ctx.state.structures[0];
}

function chooseGroomJob(ctx: Ctx, st: Staff): boolean {
  const eff = effectiveness(st.skill);
  const taken = new Set(
    ctx.state.staff.filter((o) => o !== st && o.job && o.job.kind === 'groom').map((o) => `${o.job!.targetId}:${o.job!.stall}`),
  );
  let best: { s: Structure; k: number; need: number } | null = null;
  for (const s of ctx.state.structures) {
    if (!isHousing(s.kind) || !s.clean) continue;
    s.clean.forEach((c, k) => {
      if (taken.has(`${s.id}:${k}`)) return;
      const h = horseInStall(ctx, s.id, k);
      let need = (100 - c) * 0.8;
      if (h && h.task === 'resting') need += h.hunger * 1.1 + (100 - h.morale) * 0.25;
      if (!best || need > best.need) best = { s, k, need };
    });
  }
  const pick = best as { s: Structure; k: number; need: number } | null;
  if (!pick || pick.need < 28) return false;
  const barn = structuresOf(ctx, 'feedbarn')[0];
  if (barn && st.supplies <= 0) {
    assign(ctx, st, { kind: 'fetch', targetId: barn.id, stall: 0, horseId: 0 }, 8 / eff);
    return true;
  }
  assign(ctx, st, { kind: 'groom', targetId: pick.s.id, stall: pick.k, horseId: 0 }, 16 / eff);
  return true;
}

function chooseTrainerJob(ctx: Ctx, st: Staff): boolean {
  const counts = new Map<number, number>();
  for (const h of ctx.state.horses) if (h.task === 'training' || h.task === 'toArena') counts.set(h.arenaId, (counts.get(h.arenaId) ?? 0) + 1);
  // skip venues already covered by another trainer
  for (const o of ctx.state.staff) if (o !== st && o.role === 'trainer' && o.job?.kind === 'coach') counts.delete(o.job.targetId);
  let bestId = 0;
  let bestN = 0;
  for (const [id, n] of counts) if (n > bestN && structureById(ctx, id)) [bestId, bestN] = [id, n];
  if (!bestId) return false;
  if (st.job?.kind === 'coach' && st.job.targetId === bestId) return true;
  assign(ctx, st, { kind: 'coach', targetId: bestId, stall: 0, horseId: 0 }, 30);
  return true;
}

function chooseVetJob(ctx: Ctx, st: Staff): boolean {
  const day = Math.floor(ctx.state.minutes / 1440);
  const taken = new Set(ctx.state.staff.filter((o) => o !== st && o.job?.kind === 'treat').map((o) => o.job!.horseId));
  const patients = ctx.state.horses
    .filter((h) => h.task === 'resting' && !taken.has(h.id) && (h.injuryDays > 0 || h.fatigue > 38) && h.lastVetDay !== day)
    .sort((a, b) => b.injuryDays * 40 + b.fatigue - (a.injuryDays * 40 + a.fatigue));
  const h = patients[0];
  if (!h) return false;
  assign(ctx, st, { kind: 'treat', targetId: h.stableId, stall: h.stall, horseId: h.id }, 22 / effectiveness(st.skill));
  return true;
}

function finishJob(ctx: Ctx, st: Staff): void {
  const job = st.job;
  if (!job) return;
  const eff = effectiveness(st.skill);
  const s = structureById(ctx, job.targetId);
  if (job.kind === 'fetch') {
    st.supplies = 3 + st.skill;
  } else if (job.kind === 'groom' && s?.clean) {
    s.clean[job.stall] = clamp(s.clean[job.stall] + 75 * eff, 0, 100);
    const h = horseInStall(ctx, s.id, job.stall);
    if (h && h.task === 'resting') {
      const fed = structuresOf(ctx, 'feedbarn').length ? 1 : 0.6;
      h.hunger = clamp(h.hunger - 48 * eff * fed, 0, 100);
      h.morale = clamp(h.morale + 6 * eff, 0, 100);
      h.energy = clamp(h.energy + 3, 0, 100);
    }
    st.supplies = Math.max(0, st.supplies - 1);
  } else if (job.kind === 'treat') {
    const h = ctx.state.horses.find((x) => x.id === job.horseId);
    if (h) {
      h.fatigue = clamp(h.fatigue - 35 * eff, 0, 100);
      if (h.injuryDays > 0) {
        h.injuryDays = Math.max(0, h.injuryDays - (eff > 1 ? 2 : 1));
        if (h.injuryDays === 0) ctx.bus.emit('toast', { text: `${st.name} (vet) has cleared ${h.name} to work again.`, kind: 'good' });
      }
      h.morale = clamp(h.morale + 3, 0, 100);
      h.lastVetDay = Math.floor(ctx.state.minutes / 1440);
    }
  }
  st.job = null;
  st.task = 'idle';
}

function followRoute(st: Staff, simSec: number): boolean {
  let dist = STAFF_SPEED * simSec;
  while (st.routeIdx < st.route.length && dist > 0) {
    const t = st.route[st.routeIdx];
    const dx = t.x - st.x;
    const dz = t.z - st.z;
    const len = Math.hypot(dx, dz);
    if (len > 1e-4) {
      const target = Math.atan2(dx, dz);
      let d = target - st.heading;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      st.heading += clamp(d, -8 * simSec - 0.05, 8 * simSec + 0.05);
    }
    if (len <= dist) {
      st.x = t.x;
      st.z = t.z;
      dist -= len;
      st.routeIdx++;
    } else {
      st.x += (dx / len) * dist;
      st.z += (dz / len) * dist;
      dist = 0;
    }
  }
  return st.routeIdx >= st.route.length;
}

/** Advance one staff member by sim time. */
export function updateStaff(ctx: Ctx, st: Staff, simSec: number, simMin: number): void {
  switch (st.task) {
    case 'idle': {
      st.thinkCooldown -= simMin;
      if (st.thinkCooldown > 0) break;
      st.thinkCooldown = 4;
      let busy = false;
      if (st.role === 'groom') busy = chooseGroomJob(ctx, st);
      else if (st.role === 'trainer') busy = chooseTrainerJob(ctx, st);
      else busy = chooseVetJob(ctx, st);
      if (!busy) {
        const home = restSpot(ctx);
        if (home && st.atId !== home.id) assign(ctx, st, { kind: 'rest', targetId: home.id, stall: 0, horseId: 0 }, 20);
        else st.thinkCooldown = 10;
      }
      break;
    }
    case 'walking': {
      if (st.job && !structureById(ctx, st.job.targetId)) {
        st.job = null;
        st.task = 'idle';
        break;
      }
      if (followRoute(st, simSec)) {
        st.task = 'working';
        st.atId = st.job?.targetId ?? 0;
      }
      break;
    }
    case 'working': {
      const job = st.job;
      if (!job || !structureById(ctx, job.targetId)) {
        st.job = null;
        st.task = 'idle';
        break;
      }
      // face the stall / horses while working
      const s = structureById(ctx, job.targetId)!;
      if (job.kind === 'groom' || job.kind === 'treat') {
        const lay = stallLayout(s.kind);
        if (lay) {
          const p = localToWorld(s, lay.x[job.stall] ?? 0, lay.z);
          st.heading = Math.atan2(p.x - st.x, p.z - st.z);
        }
      } else if (job.kind === 'coach') {
        const horses = ctx.state.horses.filter((h) => h.arenaId === s.id && h.task === 'training');
        if (horses[0]) st.heading = Math.atan2(horses[0].x - st.x, horses[0].z - st.z);
      }
      st.timer -= simMin;
      if (job.kind === 'coach') {
        if (st.timer <= 0) {
          st.timer = 15;
          const still = ctx.state.horses.some((h) => h.arenaId === s.id && (h.task === 'training' || h.task === 'toArena'));
          if (!still) {
            st.job = null;
            st.task = 'idle';
          }
        }
        break;
      }
      if (job.kind === 'rest') {
        // interrupt a break as soon as something needs doing
        st.thinkCooldown -= simMin;
        if (st.thinkCooldown <= 0) {
          st.thinkCooldown = 6;
          st.task = 'idle';
          st.job = null;
          const busy =
            st.role === 'groom' ? chooseGroomJob(ctx, st) : st.role === 'trainer' ? chooseTrainerJob(ctx, st) : chooseVetJob(ctx, st);
          if (!busy) {
            st.task = 'working';
            st.job = job;
            st.atId = job.targetId;
          }
        }
        break;
      }
      if (st.timer <= 0) finishJob(ctx, st);
      break;
    }
  }
}

export function describeStaff(ctx: Ctx, st: Staff): string {
  const job = st.job;
  if (!job || st.task === 'idle') return 'Looking for work';
  const s = structureById(ctx, job.targetId);
  const where = s ? DEFS[s.kind].short : '';
  const verb = st.task === 'walking' ? 'Heading to' : '';
  switch (job.kind) {
    case 'fetch':
      return st.task === 'walking' ? 'Fetching supplies' : 'Loading feed & hay';
    case 'groom':
      return st.task === 'walking' ? `${verb} stall ${job.stall + 1}` : `Mucking out stall ${job.stall + 1}`;
    case 'coach':
      return st.task === 'walking' ? `${verb} ${where}` : `Coaching at ${where}`;
    case 'treat': {
      const h = ctx.state.horses.find((x) => x.id === job.horseId);
      return st.task === 'walking' ? `Visiting ${h?.name ?? 'a horse'}` : `Treating ${h?.name ?? 'a horse'}`;
    }
    case 'rest':
      return 'On a tea break';
  }
}
