import { CANTER_SPEED, TILE, TRAINING_MINUTES, TROT_SPEED, WALK_SPEED } from '../core/constants';
import type { Ctx } from '../core/context';
import { clamp } from '../core/rng';
import type { Gait, Horse, Structure, Surface, Vec2 } from '../core/types';
import { entranceCell, gridToWorld, localToWorld, rotY, worldToGrid } from '../grid/grid';
import { findPath } from '../grid/pathfinding';
import { ARENA_HALF_X, ARENA_HALF_Z, DEFS, STABLE_WALK_Z, STALL_X, STALL_Z } from '../structures/defs';

export function structureById(ctx: Ctx, id: number): Structure | undefined {
  return ctx.state.structures.find((s) => s.id === id);
}

function entranceLocal(s: Structure): Vec2 {
  const d = DEFS[s.kind];
  return { x: (d.entrance.lx + 0.5 - d.w / 2) * TILE, z: (d.entrance.lz + 0.5 - d.d / 2) * TILE };
}

export function stallPose(ctx: Ctx, h: Horse): { x: number; z: number; heading: number } {
  const s = structureById(ctx, h.stableId);
  if (!s) return { x: h.x, z: h.z, heading: h.heading };
  const p = localToWorld(s, STALL_X[h.stall] ?? 0, STALL_Z);
  return { x: p.x, z: p.z, heading: rotY(s.rot) };
}

/** Single Chaikin pass to round the right-angle corners of tile routes. */
function smoothRoute(pts: Vec2[]): Vec2[] {
  if (pts.length < 3) return pts;
  const out: Vec2[] = [pts[0]];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (i > 0) out.push({ x: a.x * 0.75 + b.x * 0.25, z: a.z * 0.75 + b.z * 0.25 });
    if (i < pts.length - 2) out.push({ x: a.x * 0.25 + b.x * 0.75, z: a.z * 0.25 + b.z * 0.75 });
  }
  out.push(pts[pts.length - 1]);
  return out;
}

export interface RoutePlan {
  route: Vec2[];
  arenaId: number;
}

/** Plan stall -> arena route over path tiles. Returns a reason string on failure. */
export function planOutbound(ctx: Ctx, h: Horse): RoutePlan | string {
  const stable = structureById(ctx, h.stableId);
  if (!stable) return 'has no stable';
  const arenas = ctx.state.structures.filter((s) => s.kind === 'arena');
  if (!arenas.length) return 'needs a riding arena to train';
  const e1 = entranceCell(stable);
  if (!ctx.grid.isPath(e1.gx, e1.gz)) return "can't leave: the stable entrance isn't connected to a path";
  let best: { cells: { gx: number; gz: number }[]; arena: Structure } | null = null;
  for (const a of arenas) {
    const e2 = entranceCell(a);
    if (!ctx.grid.isPath(e2.gx, e2.gz)) continue;
    const cells = findPath(ctx.grid.path, e1, e2);
    if (cells && (!best || cells.length < best.cells.length)) best = { cells, arena: a };
  }
  if (!best) return 'has no path route from the stable to an arena';

  const sx = STALL_X[h.stall] ?? 0;
  const el = entranceLocal(stable);
  const pts: Vec2[] = [
    localToWorld(stable, sx, STALL_Z),
    localToWorld(stable, sx, STABLE_WALK_Z),
    localToWorld(stable, el.x, STABLE_WALK_Z),
  ];
  for (const c of best.cells) pts.push(gridToWorld(c.gx, c.gz));
  const al = entranceLocal(best.arena);
  pts.push(localToWorld(best.arena, al.x, ARENA_HALF_Z + 0.4));
  pts.push(localToWorld(best.arena, al.x, ARENA_HALF_Z - 1.6));
  // keep the stall exit square, smooth only the path portion
  const head = pts.slice(0, 3);
  const tail = smoothRoute(pts.slice(2));
  return { route: head.concat(tail.slice(1)), arenaId: best.arena.id };
}

export function startTraining(ctx: Ctx, h: Horse, manual: boolean): boolean {
  if (h.task !== 'resting') {
    if (manual) ctx.bus.emit('toast', { text: `${h.name} is already busy.`, kind: 'info' });
    return false;
  }
  if (h.energy < 20) {
    if (manual) ctx.bus.emit('toast', { text: `${h.name} is too tired to train. Let them rest.`, kind: 'bad' });
    return false;
  }
  const plan = planOutbound(ctx, h);
  if (typeof plan === 'string') {
    ctx.bus.emit('toast', { text: `${h.name} ${plan}.`, kind: 'bad' });
    return false;
  }
  const busyLanes = new Set(
    ctx.state.horses.filter((o) => o !== h && o.arenaId === plan.arenaId && o.task !== 'resting').map((o) => o.lane),
  );
  let lane = 0;
  while (busyLanes.has(lane) && lane < 3) lane++;
  h.lane = lane % 3;
  h.arenaId = plan.arenaId;
  h.outRoute = plan.route;
  h.route = plan.route.slice(1);
  h.routeIdx = 0;
  h.task = 'toArena';
  h.trainMinutes = 0;
  ctx.bus.emit('horseUpdated', h);
  return true;
}

export function sendHome(ctx: Ctx, h: Horse): void {
  if (h.task === 'resting' || h.task === 'toStall') return;
  let back: Vec2[];
  if (h.task === 'toArena') {
    // retrace the part of the route already walked
    const walked = h.outRoute.slice(0, h.outRoute.length - (h.route.length - h.routeIdx));
    back = walked.reverse();
  } else {
    back = h.outRoute.slice().reverse();
  }
  if (!back.length) back = [stallPose(ctx, h)];
  h.route = back;
  h.routeIdx = 0;
  h.task = 'toStall';
  ctx.bus.emit('horseUpdated', h);
}

export function lungeCenterLocal(lane: number): Vec2 {
  return lane === 1 ? { x: 4.8, z: 0.2 } : lane === 2 ? { x: 0, z: 0 } : { x: -4.8, z: 0.2 };
}
export const LUNGE_RADIUS = 3.3;

function loopRadii(lane: number): { a: number; b: number } {
  return { a: ARENA_HALF_X - 1.4 - lane * 1.3, b: ARENA_HALF_Z - 1.3 - lane * 0.9 };
}

function trainingPoint(arena: Structure, h: Horse, angle: number): Vec2 {
  if (h.trainMode === 'lunge') {
    const c = lungeCenterLocal(h.lane);
    const r = h.lane === 2 ? 2.6 : LUNGE_RADIUS;
    return localToWorld(arena, c.x + Math.cos(angle) * r, c.z + Math.sin(angle) * r);
  }
  const { a, b } = loopRadii(h.lane);
  return localToWorld(arena, Math.cos(angle) * a, Math.sin(angle) * b);
}

function surfaceAt(ctx: Ctx, x: number, z: number): Surface {
  const c = worldToGrid(x, z);
  if (ctx.grid.isPath(c.gx, c.gz)) return 'path';
  const sid = ctx.grid.structureAt(c.gx, c.gz);
  if (sid) {
    const s = structureById(ctx, sid);
    if (s?.kind === 'arena') return 'sand';
    if (s?.kind === 'stable') return 'stall';
  }
  return 'grass';
}

function turnTowards(h: Horse, target: number, maxStep: number): void {
  let d = target - h.heading;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  h.heading += clamp(d, -maxStep, maxStep);
}

const GAIT_SPEED: Record<Gait, number> = { idle: 0, walk: WALK_SPEED, trot: TROT_SPEED, canter: CANTER_SPEED };

/** Move along h.route; returns true when the route has been completed. */
function followRoute(h: Horse, gait: Gait, simSec: number): boolean {
  let dist = GAIT_SPEED[gait] * simSec;
  h.gait = gait;
  while (h.routeIdx < h.route.length && dist > 0) {
    const t = h.route[h.routeIdx];
    const dx = t.x - h.x;
    const dz = t.z - h.z;
    const len = Math.hypot(dx, dz);
    if (len > 1e-4) turnTowards(h, Math.atan2(dx, dz), 6 * simSec + 0.05);
    if (len <= dist) {
      h.x = t.x;
      h.z = t.z;
      dist -= len;
      h.routeIdx++;
    } else {
      h.x += (dx / len) * dist;
      h.z += (dz / len) * dist;
      dist = 0;
    }
  }
  return h.routeIdx >= h.route.length;
}

/** Advance one horse. simSec = scaled seconds, simMin = game minutes elapsed. */
export function updateHorse(ctx: Ctx, h: Horse, simSec: number, simMin: number): void {
  switch (h.task) {
    case 'resting': {
      const p = stallPose(ctx, h);
      h.x = p.x;
      h.z = p.z;
      turnTowards(h, p.heading, 3 * simSec + 0.01);
      h.gait = 'idle';
      const rate = h.restBoost > 0 ? 0.13 : 0.055;
      h.energy = clamp(h.energy + rate * simMin, 0, 100);
      if (h.restBoost > 0) h.restBoost = Math.max(0, h.restBoost - simMin);
      if (h.hunger < 60 && h.energy > 40) h.morale = clamp(h.morale + 0.006 * simMin, 0, 100);
      break;
    }
    case 'toArena': {
      const onPath = surfaceAt(ctx, h.x, h.z) === 'path';
      const gait: Gait = onPath && h.energy > 50 && h.routeIdx > 3 && h.routeIdx < h.route.length - 3 ? 'trot' : 'walk';
      h.energy = clamp(h.energy - 0.04 * simMin, 0, 100);
      if (followRoute(h, gait, simSec)) {
        h.task = 'training';
        h.trainMinutes = 0;
        h.trainMode = 'lunge';
        const arena = structureById(ctx, h.arenaId);
        if (arena) {
          const c = localToWorld(arena, lungeCenterLocal(h.lane).x, lungeCenterLocal(h.lane).z);
          // world-space angle from lunge centre to the horse, converted back to local
          const wa = Math.atan2(h.z - c.z, h.x - c.x);
          h.trainAngle = wa + rotY(arena.rot) * 1;
          h.route = [trainingPoint(arena, h, h.trainAngle)];
          h.routeIdx = 0;
        }
        h.sessions++;
        ctx.bus.emit('horseUpdated', h);
      }
      break;
    }
    case 'training': {
      const arena = structureById(ctx, h.arenaId);
      if (!arena) {
        sendHome(ctx, h);
        break;
      }
      if (h.routeIdx < h.route.length) {
        followRoute(h, 'walk', simSec);
        break;
      }
      h.trainMinutes += simMin;
      const seg = Math.floor(h.trainMinutes / 25) % 2;
      const mode = seg === 0 ? 'lunge' : 'loop';
      if (mode !== h.trainMode) {
        h.trainMode = mode;
        // pick the nearest point on the new figure
        let bestA = 0;
        let bestD = Infinity;
        for (let i = 0; i < 24; i++) {
          const ang = (i / 24) * Math.PI * 2;
          const p = trainingPoint(arena, h, ang);
          const d = Math.hypot(p.x - h.x, p.z - h.z);
          if (d < bestD) {
            bestD = d;
            bestA = ang;
          }
        }
        h.trainAngle = bestA;
        h.route = [trainingPoint(arena, h, bestA)];
        h.routeIdx = 0;
        break;
      }
      let gait: Gait;
      let speed: number;
      let radius: number;
      if (h.trainMode === 'lunge') {
        gait = h.trainMinutes % 25 < 11 ? 'trot' : 'canter';
        speed = gait === 'trot' ? 3.0 : 4.4;
        radius = h.lane === 2 ? 2.6 : LUNGE_RADIUS;
      } else {
        gait = 'canter';
        speed = CANTER_SPEED;
        const r = loopRadii(h.lane);
        radius = (r.a + r.b) / 2;
      }
      h.gait = gait;
      const dir = h.lane === 1 ? -1 : 1;
      h.trainAngle += (dir * speed * simSec) / radius;
      const p = trainingPoint(arena, h, h.trainAngle);
      const ahead = trainingPoint(arena, h, h.trainAngle + dir * 0.05);
      h.x = p.x;
      h.z = p.z;
      turnTowards(h, Math.atan2(ahead.x - p.x, ahead.z - p.z), 10 * simSec + 0.1);

      // training effects
      const gain = 0.05 * simMin * (0.55 + h.morale / 220) * (1 - Math.max(0, h.energy < 30 ? 0.5 : 0));
      const grow = (v: number, k: number): number => clamp(v + gain * k * (1 - v / 105), 0, 100);
      if (h.trainMode === 'loop') {
        h.stats.speed = grow(h.stats.speed, 1);
        h.stats.stamina = grow(h.stats.stamina, 1.1);
      } else {
        h.stats.agility = grow(h.stats.agility, 1.1);
        h.stats.temperament = grow(h.stats.temperament, 0.25);
        h.stats.stamina = grow(h.stats.stamina, 0.3);
      }
      h.energy = clamp(h.energy - 0.34 * simMin, 0, 100);
      h.hunger = clamp(h.hunger + 0.09 * simMin, 0, 100);
      const tempEffect = ((h.stats.temperament - 50) / 50) * 0.045;
      h.morale = clamp(h.morale + (tempEffect - (h.energy < 25 ? 0.05 : 0)) * simMin, 0, 100);

      if (h.trainMinutes >= TRAINING_MINUTES || h.energy < 12) {
        if (h.energy < 12) ctx.bus.emit('toast', { text: `${h.name} is exhausted and heads home.`, kind: 'info' });
        else ctx.bus.emit('toast', { text: `${h.name} finished a training session.`, kind: 'good' });
        h.route = [{ x: h.x, z: h.z }, ...h.outRoute.slice().reverse()];
        h.routeIdx = 0;
        h.task = 'toStall';
        ctx.bus.emit('horseUpdated', h);
      }
      break;
    }
    case 'toStall': {
      h.energy = clamp(h.energy - 0.02 * simMin, 0, 100);
      if (followRoute(h, 'walk', simSec)) {
        h.task = 'resting';
        h.gait = 'idle';
        h.route = [];
        h.routeIdx = 0;
        ctx.bus.emit('horseUpdated', h);
      }
      break;
    }
  }
  // passive needs
  h.hunger = clamp(h.hunger + 0.03 * simMin, 0, 100);
  if (h.hunger > 70) h.morale = clamp(h.morale - 0.03 * simMin, 0, 100);
  h.surface = h.task === 'resting' ? 'stall' : surfaceAt(ctx, h.x, h.z);
}
