import { TROT_SPEED, WALK_SPEED, CANTER_SPEED, TRAINING_MINUTES, WASH_MINUTES } from '../core/constants';
import type { Ctx } from '../core/context';
import { clamp } from '../core/rng';
import { bestSkill, isPregnant, structureById, trainerAt } from '../core/query';
import type { Gait, Horse, HorseStats, Structure, Surface, Vec2, VenueKind } from '../core/types';
import { localToWorld, rotY, worldToGrid } from '../grid/grid';
import { pathRouteBetween } from '../grid/navigation';
import { DEFS, entranceLocal, isVenue, PADDOCK_CAPACITY, PADDOCK_ROAM, stallLayout, WASH_SPOTS } from '../structures/defs';
import { figureFor, figurePoint, jumpPhase, MODE_INFO, modesFor, nearestS } from './venues';
import { S } from '../ui/strings';
import { bump } from '../core/progress';
import { maybeShiny } from '../core/actions';
import { friendInField, traitOf } from './personality';

export { structureById };
export { lungeCenterLocal, LUNGE_RADIUS } from './venues';

export function stallPose(ctx: Ctx, h: Horse): { x: number; z: number; heading: number } {
  const s = structureById(ctx, h.stableId);
  const lay = s ? stallLayout(s.kind) : null;
  if (!s || !lay) return { x: h.x, z: h.z, heading: h.heading };
  const p = localToWorld(s, lay.x[h.stall] ?? 0, lay.z);
  return { x: p.x, z: p.z, heading: rotY(s.rot) };
}

/** Stall -> walkway points (start of every outing). */
function stallExit(s: Structure, h: Horse): Vec2[] {
  const lay = stallLayout(s.kind)!;
  const sx = lay.x[h.stall] ?? 0;
  return [localToWorld(s, sx, lay.z), localToWorld(s, sx, lay.walkZ)];
}

/** Why a horse can't train right now (null = can train). */
export function trainBlocker(ctx: Ctx, h: Horse): string | null {
  if (h.growDays > 0) return S.reasons.foal;
  if (h.retired) return S.reasons.retired;
  if (h.injuryDays > 0) return S.reasons.hurt(h.injuryDays);
  if (isPregnant(ctx, h)) return S.reasons.inFoal;
  return null;
}

export interface RoutePlan {
  route: Vec2[];
  arenaId: number;
}

/** Plan stall -> venue route over path tiles. Returns a reason string on failure. */
export function planOutbound(ctx: Ctx, h: Horse): RoutePlan | string {
  const home = structureById(ctx, h.stableId);
  if (!home) return S.toast.needBed;
  const venues = ctx.state.structures.filter((s) => isVenue(s.kind) && (h.venuePref === 'auto' || s.kind === h.venuePref));
  if (!venues.length) {
    return h.venuePref === 'auto' ? S.toast.noVenue('%n') : S.toast.noVenueKind('%n', DEFS[h.venuePref].name);
  }
  let best: { route: Vec2[]; venue: Structure } | null = null;
  for (const v of venues) {
    const r = pathRouteBetween(ctx, home, v);
    if (r && (!best || r.length < best.route.length)) best = { route: r, venue: v };
  }
  if (!best) return S.toast.noRoute('%n');
  return { route: [...stallExit(home, h), ...best.route], arenaId: best.venue.id };
}

export function startTraining(ctx: Ctx, h: Horse, manual: boolean): boolean {
  // still walking out to the field: turn round and go and train instead
  if (h.task === 'grazing' || (h.task === 'toPasture' && h.pastureId)) {
    // fetch the horse straight from the field
    const field = structureById(ctx, h.pastureId ?? 0);
    const plan = planOutbound(ctx, h);
    if (field && typeof plan !== 'string') {
      const venue = structureById(ctx, plan.arenaId)!;
      const r = pathRouteBetween(ctx, field, venue);
      if (r && !trainBlocker(ctx, h) && h.energy >= 20) {
        h.arenaId = plan.arenaId;
        h.lane = ctx.state.horses.filter((o) => o !== h && o.arenaId === plan.arenaId && o.task !== 'resting').length % 3;
        h.outRoute = plan.route;
        h.route = [{ x: h.x, z: h.z }, ...r];
        h.routeIdx = 0;
        h.task = 'toArena';
        h.trainMinutes = 0;
        h.rollT = 0;
        ctx.bus.emit('horseUpdated', h);
        return true;
      }
    }
  }
  if (h.task !== 'resting') {
    // walking home or being washed: never a dead button, train as soon as the horse is back
    if (manual && (h.task === 'toStall' || h.task === 'toWash' || h.task === 'washing')) {
      h.trainNext = true;
      ctx.bus.emit('toast', { text: S.toast.trainSoon(h.name), kind: 'info' });
      return false;
    }
    if (manual) ctx.bus.emit('toast', { text: S.toast.busy(h.name), kind: 'info' });
    return false;
  }
  const why = trainBlocker(ctx, h);
  if (why) {
    if (manual) ctx.bus.emit('toast', { text: S.toast.cantTrain(h.name, why), kind: 'bad' });
    return false;
  }
  if (h.energy < 20) {
    if (manual) ctx.bus.emit('toast', { text: S.toast.tooTired(h.name), kind: 'bad' });
    return false;
  }
  const plan = planOutbound(ctx, h);
  if (typeof plan === 'string') {
    ctx.bus.emit('toast', { text: plan.replace('%n', h.name), kind: 'bad' });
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
  h.jumpT = 0;
  ctx.bus.emit('horseUpdated', h);
  return true;
}

/** Route from a structure the horse is at back to its own stall. */
function routeHomeFrom(ctx: Ctx, h: Horse, from: Structure | undefined): Vec2[] {
  const home = structureById(ctx, h.stableId);
  if (home && from) {
    const r = pathRouteBetween(ctx, from, home);
    if (r) return [{ x: h.x, z: h.z }, ...r, ...stallExit(home, h).reverse()];
  }
  const back = h.outRoute.slice().reverse();
  return back.length ? [{ x: h.x, z: h.z }, ...back] : [stallPose(ctx, h)];
}

export function sendHome(ctx: Ctx, h: Horse): void {
  if (h.task === 'resting' || h.task === 'toStall' || h.task === 'toWash') return;
  let back: Vec2[];
  if (h.task === 'grazing' || h.task === 'toPasture') {
    back = routeHomeFrom(ctx, h, structureById(ctx, h.pastureId ?? 0));
    h.rollT = 0;
  } else if (h.task === 'toArena') {
    // retrace the part of the route already walked
    const walked = h.outRoute.slice(0, h.outRoute.length - (h.route.length - h.routeIdx));
    back = walked.reverse();
    if (!back.length) back = [stallPose(ctx, h)];
  } else if (h.task === 'washing') {
    back = routeHomeFrom(ctx, h, structureById(ctx, h.washId));
  } else {
    back = routeHomeFrom(ctx, h, structureById(ctx, h.arenaId));
  }
  h.route = back;
  h.routeIdx = 0;
  h.task = 'toStall';
  h.jumpT = 0;
  ctx.bus.emit('horseUpdated', h);
}

/** After training: visit a connected wash bay if there is one, else walk home. */
function finishSession(ctx: Ctx, h: Horse, venue: Structure | undefined): void {
  h.jumpT = 0;
  const home = structureById(ctx, h.stableId);
  if (venue && home) {
    const bays = ctx.state.structures.filter((s) => s.kind === 'washbay');
    let best: { r: Vec2[]; bay: Structure } | null = null;
    for (const bay of bays) {
      const r = pathRouteBetween(ctx, venue, bay);
      if (r && pathRouteBetween(ctx, bay, home) && (!best || r.length < best.r.length)) best = { r, bay };
    }
    if (best) {
      const used = ctx.state.horses.filter((o) => o !== h && o.washId === best!.bay.id && (o.task === 'toWash' || o.task === 'washing')).length;
      const spot = WASH_SPOTS[used % WASH_SPOTS.length];
      h.washId = best.bay.id;
      h.route = [{ x: h.x, z: h.z }, ...best.r, localToWorld(best.bay, spot.x, spot.z)];
      h.routeIdx = 0;
      h.task = 'toWash';
      ctx.bus.emit('horseUpdated', h);
      return;
    }
  }
  h.route = routeHomeFrom(ctx, h, venue);
  h.routeIdx = 0;
  h.task = 'toStall';
  ctx.bus.emit('horseUpdated', h);
}

function surfaceAt(ctx: Ctx, x: number, z: number): Surface {
  const c = worldToGrid(x, z);
  if (ctx.grid.isPath(c.gx, c.gz)) return 'path';
  const sid = ctx.grid.structureAt(c.gx, c.gz);
  if (sid) {
    const s = structureById(ctx, sid);
    if (s?.kind === 'arena' || s?.kind === 'dressage') return 'sand';
    if (s?.kind === 'jumping') return 'grass';
    if (s) return 'stall';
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

/** Weather multiplier on training at a venue (covered dressage arena is unaffected). */
export function weatherFactor(ctx: Ctx, kind: VenueKind): number {
  if (kind === 'dressage') return 1;
  const w = ctx.state.weather;
  return 1 - 0.45 * w.rain - 0.12 * w.cloud * (1 - w.rain);
}

function updateTraining(ctx: Ctx, h: Horse, simSec: number, simMin: number): void {
  const venue = structureById(ctx, h.arenaId);
  if (!venue || !isVenue(venue.kind)) {
    sendHome(ctx, h);
    return;
  }
  if (h.routeIdx < h.route.length) {
    followRoute(h, 'walk', simSec);
    h.jumpT = 0;
    return;
  }
  const kind = venue.kind;
  const trainer = trainerAt(ctx, venue.id);
  h.advanced = !!trainer && trainer.skill >= 3;
  h.trainMinutes += simMin;
  // a riding lesson is lunging in the ring: the trainer holds the line, a little rider on board
  const modes = h.lesson && kind === 'arena' ? (['lunge', 'lunge'] as const) : modesFor(kind, h.advanced);
  const mode = modes[Math.floor(h.trainMinutes / 25) % 2];
  if (mode !== h.trainMode || !figureFor(kind, h.trainMode, h.lane)) {
    h.trainMode = mode;
    const f = figureFor(kind, mode, h.lane);
    const a = venue.rot * (Math.PI / 2);
    // horse position in venue-local space
    const c = localToWorld(venue, 0, 0);
    const dx = h.x - c.x;
    const dz = h.z - c.z;
    const local = { x: dx * Math.cos(a) - dz * Math.sin(a), z: dx * Math.sin(a) + dz * Math.cos(a) };
    h.trainAngle = nearestS(f, local);
    const p = figurePoint(f, h.trainAngle);
    h.route = [localToWorld(venue, p.x, p.z)];
    h.routeIdx = 0;
    h.jumpT = 0;
    return;
  }
  const info = MODE_INFO[mode];
  const f = figureFor(kind, mode, h.lane);
  let gait: Gait = info.gait;
  let speed = info.speed;
  if (mode === 'lunge') {
    gait = h.trainMinutes % 25 < 11 ? 'trot' : 'canter';
    speed = gait === 'trot' ? 3.0 : 4.4;
  } else if (mode === 'transitions') {
    gait = h.trainMinutes % 8 < 3 ? 'trot' : 'canter';
    speed = gait === 'trot' ? 3.2 : 5.2;
  }
  const wf = weatherFactor(ctx, kind);
  if (kind !== 'dressage') speed *= 1 - 0.15 * ctx.state.weather.rain;
  h.gait = gait;
  const dir = h.lane === 1 && f.jumps.length === 0 ? -1 : 1;
  h.trainAngle += dir * speed * simSec;
  const p = figurePoint(f, h.trainAngle);
  const ahead = figurePoint(f, h.trainAngle + dir * 0.35);
  const wp = localToWorld(venue, p.x, p.z);
  const wa = localToWorld(venue, ahead.x, ahead.z);
  h.x = wp.x;
  h.z = wp.z;
  turnTowards(h, Math.atan2(wa.x - wp.x, wa.z - wp.z), 10 * simSec + 0.1);
  const prevJump = h.jumpT;
  h.jumpT = f.jumps.length ? jumpPhase(f, h.trainAngle, dir) : 0;
  if (prevJump > 0.5 && h.jumpT === 0) bump(ctx, 'jumps');

  // training effects
  const coach = trainer ? 1 + 0.12 * trainer.skill : 1;
  const gain =
    0.05 * simMin * (0.55 + h.morale / 220) * (h.energy < 30 ? 0.5 : 1) * wf * coach * (info.advanced ? 1.35 : 1) * (1 - h.fatigue / 260);
  for (const key of Object.keys(info.gains) as (keyof HorseStats)[]) {
    const cap = (h.potential?.[key] ?? 100) + 5;
    const v = h.stats[key];
    h.stats[key] = clamp(v + gain * (info.gains[key] ?? 0) * Math.max(0, 1 - v / cap), 0, 100);
  }
  h.energy = clamp(h.energy - 0.34 * simMin, 0, 100);
  h.hunger = clamp(h.hunger + 0.09 * simMin, 0, 100);
  h.fatigue = clamp(h.fatigue + (kind === 'dressage' ? 0.14 : 0.2) * simMin, 0, 100);
  const tempEffect = ((h.stats.temperament - 50) / 50) * 0.045;
  h.morale = clamp(h.morale + (tempEffect - (h.energy < 25 ? 0.05 : 0)) * simMin, 0, 100);

  // injury risk grows with fatigue; a vet on staff lowers it
  const vet = bestSkill(ctx, 'vet');
  const risk = 0.0016 * (h.fatigue / 100) ** 2 * simMin * (1 - 0.17 * vet) * (h.jumpT > 0 ? 2 : 1);
  if (ctx.rand() < risk) {
    h.injuryDays = 2 + Math.floor(ctx.rand() * 3);
    h.morale = clamp(h.morale - 10, 0, 100);
    ctx.bus.emit('toast', { text: S.toast.hurt(h.name, h.injuryDays), kind: 'bad' });
    finishSession(ctx, h, venue);
    return;
  }

  if (h.trainMinutes >= TRAINING_MINUTES || h.energy < 12) {
    if (h.energy < 12) ctx.bus.emit('toast', { text: S.toast.exhausted(h.name), kind: 'info' });
    else ctx.bus.emit('toast', { text: S.toast.trained(h.name), kind: 'good' });
    finishSession(ctx, h, venue);
  }
}

function fieldPoint(ctx: Ctx, field: Structure): Vec2 {
  const r = (): number => (ctx.rand() * 2 - 1) * PADDOCK_ROAM;
  return localToWorld(field, r(), r());
}

/** Turn a resting horse out into a connected paddock (manual = player asked). */
export function sendToPasture(ctx: Ctx, h: Horse, manual: boolean): boolean {
  if (h.task !== 'resting' || h.injuryDays > 0) {
    if (manual) ctx.bus.emit('toast', { text: S.toast.busy(h.name), kind: 'info' });
    return false;
  }
  const home = structureById(ctx, h.stableId);
  if (!home) return false;
  let best: { r: Vec2[]; f: Structure } | null = null;
  for (const f of ctx.state.structures) {
    if (f.kind !== 'paddock') continue;
    if (ctx.state.horses.filter((o) => o.pastureId === f.id && (o.task === 'grazing' || o.task === 'toPasture')).length >= PADDOCK_CAPACITY) continue;
    const r = pathRouteBetween(ctx, home, f);
    if (r && (!best || r.length < best.r.length)) best = { r, f };
  }
  if (!best) {
    if (manual) ctx.bus.emit('toast', { text: S.toast.noField, kind: 'bad' });
    return false;
  }
  h.pastureId = best.f.id;
  h.route = [...stallExit(home, h).slice(1), ...best.r, fieldPoint(ctx, best.f)];
  h.routeIdx = 0;
  h.task = 'toPasture';
  h.grazeMinutes = 120 + ctx.rand() * 150;
  h.rollT = 0;
  if (manual) ctx.bus.emit('toast', { text: S.toast.toField(h.name), kind: 'good' });
  ctx.bus.emit('horseUpdated', h);
  return true;
}

function updateGrazing(ctx: Ctx, h: Horse, simSec: number, simMin: number): void {
  const field = structureById(ctx, h.pastureId ?? 0);
  const hour = (ctx.state.minutes % 1440) / 60;
  h.grazeMinutes = (h.grazeMinutes ?? 0) - simMin;
  if (!field || (h.grazeMinutes ?? 0) <= 0 || hour >= 19 || hour < 6) {
    h.route = routeHomeFrom(ctx, h, field);
    h.routeIdx = 0;
    h.task = 'toStall';
    h.rollT = 0;
    ctx.bus.emit('horseUpdated', h);
    return;
  }
  // grass is good for horses
  h.morale = clamp(h.morale + 0.035 * simMin * (0.5 + ctx.state.pastureHealth / 100), 0, 100);
  h.hunger = clamp(h.hunger - 0.06 * simMin, 0, 100);
  h.energy = clamp(h.energy + 0.03 * simMin, 0, 100);
  h.fatigue = clamp(h.fatigue - 0.05 * simMin, 0, 100);
  if ((h.rollT ?? 0) > 0) {
    // a good roll in the grass
    h.gait = 'idle';
    h.rollT = (h.rollT ?? 0) + simSec / 4.5;
    if (h.rollT >= 1) h.rollT = 0;
    return;
  }
  // a friendly (3+ heart) horse walks over to the kid: to the gate, or along the fence after the pointer
  const lure = h.lure;
  if (lure && lure.until > ctx.state.minutes) {
    const c = localToWorld(field, 0, 0);
    const lim = PADDOCK_ROAM;
    const tx = clamp(lure.x, c.x - lim, c.x + lim);
    const tz = clamp(lure.z, c.z - lim, c.z + lim);
    const d = Math.hypot(tx - h.x, tz - h.z);
    if (d > 0.45) {
      const end = h.route[h.route.length - 1];
      if (h.routeIdx >= h.route.length || !end || Math.hypot(end.x - tx, end.z - tz) > 0.7) {
        h.route = [{ x: tx, z: tz }];
        h.routeIdx = 0;
      }
      followRoute(h, d > 5 ? 'trot' : 'walk', simSec);
    } else {
      h.gait = 'idle';
      h.route = [];
      h.routeIdx = 0;
      // look out over the rail at the kid
      if (Math.hypot(lure.x - h.x, lure.z - h.z) > 0.3) turnTowards(h, Math.atan2(lure.x - h.x, lure.z - h.z), 2.5 * simSec + 0.02);
    }
    h.nextWander = Math.max(h.nextWander ?? 0, 6);
    return;
  }
  if (lure) h.lure = undefined;
  if (h.routeIdx < h.route.length) {
    followRoute(h, h.gait === 'trot' || h.gait === 'canter' ? h.gait : 'walk', simSec);
    return;
  }
  h.gait = 'idle';
  h.nextWander = (h.nextWander ?? 0) - simMin;
  if ((h.nextWander ?? 0) <= 0) {
    const trait = traitOf(h);
    // personalities: cheeky horses never stand still for long, sleepy and shy ones potter about less
    const pause = trait === 'cheeky' ? 0.45 : trait === 'sleepy' ? 1.9 : trait === 'shy' ? 1.3 : 1;
    h.nextWander = (10 + ctx.rand() * 30) * pause;
    const r = ctx.rand();
    const friend = friendInField(ctx, h);
    if (r < 0.12) {
      h.rollT = 0.001;
      bump(ctx, 'rolls');
    } else if (friend && r < 0.75) {
      // best friends graze side by side
      const side = h.id < friend.id ? 1 : -1;
      const p = { x: friend.x + Math.cos(friend.heading) * 1.7 * side, z: friend.z - Math.sin(friend.heading) * 1.7 * side };
      const c = localToWorld(field, 0, 0);
      const lim = PADDOCK_ROAM;
      h.route = [{ x: Math.max(c.x - lim, Math.min(c.x + lim, p.x)), z: Math.max(c.z - lim, Math.min(c.z + lim, p.z)) }];
      h.routeIdx = 0;
      h.gait = 'walk';
    } else {
      h.route = [fieldPoint(ctx, field)];
      h.routeIdx = 0;
      // sometimes a happy trot or a little canter (cheeky horses love to show off)
      const zoom = trait === 'cheeky' ? 0.35 : 0;
      h.gait = r < 0.35 + zoom * 0.5 ? 'canter' : r < 0.6 + zoom ? 'trot' : 'walk';
    }
  }
}

/** Resting horses sometimes ask to go out to a paddock during the day. */
export function maybeTurnOut(ctx: Ctx, h: Horse, simMin: number): void {
  if (h.task !== 'resting' || h.injuryDays > 0 || h.energy < 45 || h.fatigue > 60) return;
  const hour = (ctx.state.minutes % 1440) / 60;
  if (hour < 7 || hour > 17) return;
  if (h.scheduled && TRAINING_SOON(hour)) return;
  if (!ctx.state.structures.some((s) => s.kind === 'paddock')) return;
  if (ctx.rand() < simMin / 90) sendToPasture(ctx, h, false);
}
const TRAINING_SOON = (hour: number): boolean => (hour > 7.3 && hour < 8) || (hour > 13.3 && hour < 14);

/** Advance one horse. simSec = scaled seconds, simMin = game minutes elapsed. */
export function updateHorse(ctx: Ctx, h: Horse, simSec: number, simMin: number): void {
  switch (h.task) {
    case 'resting': {
      const p = stallPose(ctx, h);
      h.x = p.x;
      h.z = p.z;
      turnTowards(h, p.heading, 3 * simSec + 0.01);
      h.gait = 'idle';
      h.jumpT = 0;
      const rate = h.restBoost > 0 ? 0.13 : 0.055;
      h.energy = clamp(h.energy + rate * simMin, 0, 100);
      h.fatigue = clamp(h.fatigue - (h.restBoost > 0 ? 0.05 : 0.03) * simMin, 0, 100);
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
        h.trainMode = 'loop'; // forces a figure pick on the first training tick
        h.route = [];
        h.routeIdx = 0;
        const venue = structureById(ctx, h.arenaId);
        if (venue && isVenue(venue.kind)) h.trainMode = modesFor(venue.kind, false)[1] === 'loop' ? 'course' : 'loop';
        h.sessions++;
        bump(ctx, 'sessions');
        const vk = structureById(ctx, h.arenaId)?.kind;
        if (ctx.state.weather.rain > 0.3 && vk !== 'dressage') bump(ctx, 'rainRides');
        ctx.bus.emit('horseUpdated', h);
      }
      break;
    }
    case 'training':
      updateTraining(ctx, h, simSec, simMin);
      break;
    case 'toPasture':
      if (followRoute(h, 'walk', simSec)) {
        h.task = 'grazing';
        h.nextWander = 5;
        ctx.bus.emit('horseUpdated', h);
      }
      break;
    case 'grazing':
      updateGrazing(ctx, h, simSec, simMin);
      break;
    case 'toWash': {
      h.energy = clamp(h.energy - 0.02 * simMin, 0, 100);
      if (followRoute(h, 'walk', simSec)) {
        h.task = 'washing';
        h.washMinutes = WASH_MINUTES;
        ctx.bus.emit('sfx', { name: 'wash', x: h.x, z: h.z });
        const bay = structureById(ctx, h.washId);
        if (bay) h.heading = rotY(bay.rot) + Math.PI;
        ctx.bus.emit('horseUpdated', h);
      }
      break;
    }
    case 'washing': {
      h.gait = 'idle';
      h.washMinutes -= simMin;
      h.energy = clamp(h.energy + 0.35 * simMin, 0, 100);
      h.morale = clamp(h.morale + 0.09 * simMin, 0, 100);
      h.fatigue = clamp(h.fatigue - 0.25 * simMin, 0, 100);
      if (h.washMinutes <= 0 || !structureById(ctx, h.washId)) {
        if (h.washMinutes <= 0) {
          h.lastWash = ctx.state.minutes;
          maybeShiny(ctx, h);
        }
        h.route = routeHomeFrom(ctx, h, structureById(ctx, h.washId));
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
        if (h.trainNext) {
          h.trainNext = false;
          if (startTraining(ctx, h, false)) ctx.bus.emit('toast', { text: S.toast.offToTrain(h.name), kind: 'info' });
        }
      }
      break;
    }
  }
  // passive needs
  h.hunger = clamp(h.hunger + 0.03 * simMin, 0, 100);
  if (h.hunger > 70) h.morale = clamp(h.morale - 0.03 * simMin, 0, 100);
  h.surface = h.task === 'resting' || h.task === 'washing' ? 'stall' : surfaceAt(ctx, h.x, h.z);
  if (h.task === 'grazing') h.surface = 'grass';
}

/** The paddock gate (just outside its entrance) for a grazing horse, or null. */
export function paddockGate(ctx: Ctx, h: Horse): Vec2 | null {
  if (h.task !== 'grazing') return null;
  const f = structureById(ctx, h.pastureId ?? 0);
  if (!f) return null;
  const e = entranceLocal('paddock');
  return localToWorld(f, e.x, e.z);
}

/** A friendly horse comes over (gate = to its paddock gate) for a little while. */
export function callHorse(ctx: Ctx, h: Horse, x: number, z: number, minutes: number, gate = false): void {
  if (h.task !== 'grazing' || (h.rollT ?? 0) > 0) return;
  h.lure = { x, z, until: ctx.state.minutes + minutes, gate };
}

/** Is a world point close to (within `pad` metres of) this horse's paddock? */
export function nearPaddock(ctx: Ctx, h: Horse, x: number, z: number, pad: number): boolean {
  const f = structureById(ctx, h.pastureId ?? 0);
  if (!f || h.task !== 'grazing') return false;
  const c = localToWorld(f, 0, 0);
  const half = 5.2 + pad;
  return Math.abs(x - c.x) < half && Math.abs(z - c.z) < half;
}
