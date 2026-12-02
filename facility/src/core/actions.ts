import { addBond, BOND_GAIN, giveTreat, type Treat } from './bond';
import { DEMOLISH_REFUND, EXTRA_FEED_COST, GAME_OVER_FUNDS, PATH_COST } from './constants';
import type { Ctx } from './context';
import { clamp } from './rng';
import type { Boarder, Horse, HorseSpec, Rot, StaffSpec, StructureKind, VenuePref } from './types';
import { entranceCell, gridToWorld, idx, inBounds } from '../grid/grid';
import { findPath } from '../grid/pathfinding';
import { DEFS, isHousing, isVenue, stallLayout, needsPath } from '../structures/defs';
import { createStaff } from '../staff/staffAI';
import { horseValue } from '../horses/horseData';
import { sendHome, sendToPasture, stallPose, startTraining, structureById } from '../horses/horseAI';
import { dayOf } from '../sim/clock';
import { S } from '../ui/strings';
import { bump, checkStickers } from './progress';

export { checkStickers };

export const fmtMoney = (n: number): string => `${n < 0 ? '-' : ''}$${Math.abs(Math.round(n)).toLocaleString('en-US')}`;

export function addLog(ctx: Ctx, text: string, amount: number): void {
  ctx.state.log.unshift({ day: dayOf(ctx.state.minutes), text, amount });
  if (ctx.state.log.length > 60) ctx.state.log.length = 60;
  ctx.bus.emit('log', undefined);
}

export function changeFunds(ctx: Ctx, delta: number, text?: string): void {
  ctx.state.funds += delta;
  if (delta > 0) {
    const t = (ctx.state.today ??= {});
    t.earned = (t.earned ?? 0) + delta;
  }
  if (text) addLog(ctx, text, delta);
  ctx.bus.emit('funds', ctx.state.funds);
  if (!ctx.state.gameOver && ctx.state.funds < GAME_OVER_FUNDS) {
    ctx.state.gameOver = true;
    ctx.state.speed = 0;
    ctx.bus.emit('gameOver', undefined);
  }
}

export function canAfford(ctx: Ctx, cost: number): boolean {
  return ctx.state.funds >= cost;
}

export function placeStructure(ctx: Ctx, kind: StructureKind, gx: number, gz: number, rot: Rot): boolean {
  const def = DEFS[kind];
  const blocker = ctx.grid.placementBlocker(kind, gx, gz, rot);
  if (blocker) {
    ctx.bus.emit('toast', { text: blocker, kind: 'bad' });
    return false;
  }
  if (def.minRating && ctx.state.rating < def.minRating) {
    ctx.bus.emit('toast', { text: S.toast.needStars(def.name, def.minRating), kind: 'bad' });
    return false;
  }
  // decorations from Grandma Rose's gifts are free
  const free = !!def.decor && (ctx.state.freeDecor ?? 0) > 0;
  if (!free && !canAfford(ctx, def.cost)) {
    ctx.bus.emit('toast', { text: S.toast.poor(def.name, fmtMoney(def.cost)), kind: 'bad' });
    return false;
  }
  const lay = stallLayout(kind);
  ctx.state.structures.push({ id: ctx.state.nextId++, kind, gx, gz, rot, ...(lay ? { clean: lay.x.map(() => 100) } : {}) });
  ctx.grid.rebuild(ctx.state);
  if (free) ctx.state.freeDecor = (ctx.state.freeDecor ?? 1) - 1;
  else changeFunds(ctx, -def.cost, def.name);
  ctx.bus.emit('toast', { text: def.decor ? S.toast.pretty(def.name) : S.toast.built(def.name), kind: 'money' });
  const c = gridToWorld(gx, gz);
  ctx.bus.emit('celebrate', { x: c.x, z: c.z, big: !def.decor });
  ctx.bus.emit('sfx', { name: 'build', x: c.x, z: c.z });
  bump(ctx, `built_${kind}`);
  ctx.bus.emit('structuresChanged', undefined);
  ctx.bus.emit('pathsChanged', undefined);
  checkConnectivity(ctx);
  return true;
}

export function placePath(ctx: Ctx, gx: number, gz: number, silent = false): boolean {
  if (!inBounds(gx, gz)) return false;
  const i = idx(gx, gz);
  if (ctx.grid.path[i] || ctx.grid.occ[i]) return false;
  if (!canAfford(ctx, PATH_COST)) {
    if (!silent) ctx.bus.emit('toast', { text: S.toast.poorPath, kind: 'bad' });
    return false;
  }
  ctx.state.paths.push(i);
  ctx.grid.path[i] = 1;
  ctx.state.funds -= PATH_COST;
  ctx.bus.emit('funds', ctx.state.funds);
  ctx.bus.emit('pathsChanged', undefined);
  bump(ctx, 'paths');
  return true;
}

/** Called after a path drag finishes, to log the batch and re-check connections. */
export function commitPathBatch(ctx: Ctx, count: number): void {
  if (count > 0) addLog(ctx, `Laid ${count} path tile${count > 1 ? 's' : ''}`, -count * PATH_COST);
  checkConnectivity(ctx);
}

export function demolishAt(ctx: Ctx, gx: number, gz: number, silent = false): boolean {
  if (!inBounds(gx, gz)) return false;
  const i = idx(gx, gz);
  if (ctx.grid.path[i]) {
    ctx.state.paths = ctx.state.paths.filter((p) => p !== i);
    ctx.grid.path[i] = 0;
    changeFunds(ctx, Math.round(PATH_COST * DEMOLISH_REFUND));
    ctx.bus.emit('pathsChanged', undefined);
    if (!silent) checkConnectivity(ctx);
    return true;
  }
  const sid = ctx.grid.occ[i];
  if (!sid) return false;
  const s = structureById(ctx, sid);
  if (!s) return false;
  if (isHousing(s.kind) && ctx.state.horses.some((h) => h.stableId === s.id)) {
    ctx.bus.emit('toast', { text: S.toast.emptyFirst(DEFS[s.kind].name), kind: 'bad' });
    return false;
  }
  if (isVenue(s.kind)) for (const h of ctx.state.horses) if (h.arenaId === s.id && h.task !== 'resting') sendHome(ctx, h);
  if (s.kind === 'paddock') for (const h of ctx.state.horses) if (h.pastureId === s.id && (h.task === 'grazing' || h.task === 'toPasture')) sendHome(ctx, h);
  if (s.kind === 'washbay') for (const h of ctx.state.horses) if (h.washId === s.id && h.task === 'washing') sendHome(ctx, h);
  ctx.state.structures = ctx.state.structures.filter((x) => x.id !== s.id);
  ctx.grid.rebuild(ctx.state);
  const refund = Math.round(DEFS[s.kind].cost * DEMOLISH_REFUND);
  changeFunds(ctx, refund, `Demolished ${DEFS[s.kind].name} (refund)`);
  ctx.bus.emit('toast', { text: S.toast.removed(DEFS[s.kind].name, fmtMoney(refund)), kind: 'money' });
  ctx.bus.emit('structuresChanged', undefined);
  ctx.bus.emit('pathsChanged', undefined);
  checkConnectivity(ctx);
  return true;
}

export function freeStall(ctx: Ctx, kinds: StructureKind[] = ['stable']): { stableId: number; stall: number } | null {
  for (const kind of kinds) {
    for (const s of ctx.state.structures) {
      if (s.kind !== kind) continue;
      const lay = stallLayout(kind);
      if (!lay) continue;
      for (let k = 0; k < lay.x.length; k++) {
        if (!ctx.state.horses.some((h) => h.stableId === s.id && h.stall === k)) return { stableId: s.id, stall: k };
      }
    }
  }
  return null;
}

/** Create a horse from a spec in a stall (used for purchases, boarders and foals). */
export function addHorse(ctx: Ctx, spec: HorseSpec, slot: { stableId: number; stall: number }, boarder: Boarder | null): Horse {
  const h: Horse = {
    ...spec,
    stats: { ...spec.stats },
    id: ctx.state.nextId++,
    energy: 85,
    hunger: 20,
    morale: 70,
    fatigue: 0,
    injuryDays: 0,
    retired: false,
    boarder,
    growDays: 0,
    potential: null,
    venuePref: 'auto',
    stableId: slot.stableId,
    stall: slot.stall,
    scheduled: false,
    task: 'resting',
    x: 0,
    z: 0,
    heading: 0,
    gait: 'idle',
    surface: 'stall',
    route: [],
    routeIdx: 0,
    outRoute: [],
    lane: 0,
    arenaId: 0,
    washId: 0,
    washMinutes: 0,
    trainMode: 'lunge',
    trainAngle: 0,
    trainMinutes: 0,
    advanced: false,
    jumpT: 0,
    restBoost: 0,
    lastTrainSlot: -1,
    lastCompDay: -1,
    wins: 0,
    sessions: 0,
  };
  const p = stallPose(ctx, h);
  h.x = p.x;
  h.z = p.z;
  h.heading = p.heading;
  ctx.state.horses.push(h);
  ctx.bus.emit('horsesChanged', undefined);
  return h;
}

export function buyHorse(ctx: Ctx, marketIndex: number): boolean {
  const spec = ctx.state.market[marketIndex];
  if (!spec) return false;
  const slot = freeStall(ctx);
  if (!slot) {
    ctx.bus.emit('toast', { text: S.toast.needBed, kind: 'bad' });
    return false;
  }
  if (!canAfford(ctx, spec.price)) {
    ctx.bus.emit('toast', { text: S.toast.poorHorse(spec.name), kind: 'bad' });
    return false;
  }
  const nh = addHorse(ctx, spec, slot, null);
  ctx.bus.emit('celebrate', { x: nh.x, z: nh.z, big: true });
  ctx.bus.emit('sfx', { name: 'trailer' });
  bump(ctx, 'bought');
  ctx.bus.emit('sfx', { name: 'neigh', x: nh.x, z: nh.z });
  ctx.state.market.splice(marketIndex, 1);
  changeFunds(ctx, -spec.price, `Bought ${spec.name}`);
  ctx.bus.emit('toast', { text: spec.unicorn ? S.unicorn.arrived(spec.name) : S.toast.arrived(spec.name), kind: 'good' });
  ctx.bus.emit('marketChanged', undefined);
  return true;
}

export function sellHorse(ctx: Ctx, id: number): void {
  const h = ctx.state.horses.find((x) => x.id === id);
  if (!h || h.boarder) return;
  const value = Math.round(horseValue(h) * (h.growDays > 0 ? 0.5 : 0.75));
  ctx.state.pregnancies = ctx.state.pregnancies.filter((p) => p.mareId !== h.id);
  ctx.state.horses = ctx.state.horses.filter((x) => x !== h);
  changeFunds(ctx, value, `Sold ${h.name}`);
  ctx.bus.emit('sfx', { name: 'coin' });
  ctx.bus.emit('toast', { text: S.toast.sold(h.name, fmtMoney(value)), kind: 'money' });
  ctx.bus.emit('horsesChanged', undefined);
}

export function feedHorse(ctx: Ctx, id: number): void {
  const h = ctx.state.horses.find((x) => x.id === id);
  if (!h) return;
  if (h.hunger < 5) {
    ctx.bus.emit('toast', { text: S.toast.notHungry(h.name), kind: 'info' });
    return;
  }
  h.hunger = 0;
  h.morale = clamp(h.morale + 4, 0, 100);
  bump(ctx, 'fed');
  ctx.bus.emit('celebrate', { x: h.x, z: h.z });
  ctx.bus.emit('sfx', { name: 'chew', x: h.x, z: h.z });
  setTimeout(() => ctx.bus.emit('sfx', { name: 'snort', x: h.x, z: h.z }), 900);
  ctx.bus.emit('toast', { text: S.toast.fed(h.name), kind: 'good' });
  changeFunds(ctx, -EXTRA_FEED_COST, `Extra feed for ${h.name}`);
  ctx.bus.emit('horseUpdated', h);
}

export function restHorse(ctx: Ctx, id: number): void {
  const h = ctx.state.horses.find((x) => x.id === id);
  if (!h) return;
  sendHome(ctx, h);
  h.restBoost = 240;
  ctx.bus.emit('toast', { text: S.toast.nap(h.name), kind: 'info' });
  ctx.bus.emit('sfx', { name: 'snort', x: h.x, z: h.z });
  ctx.bus.emit('horseUpdated', h);
}

export function trainHorse(ctx: Ctx, id: number): void {
  const h = ctx.state.horses.find((x) => x.id === id);
  if (h && startTraining(ctx, h, true)) {
    ctx.bus.emit('toast', { text: S.toast.offToTrain(h.name), kind: 'info' });
    ctx.bus.emit('sfx', { name: 'neigh', x: h.x, z: h.z });
  }
}

export function pastureHorse(ctx: Ctx, id: number): void {
  const h = ctx.state.horses.find((x) => x.id === id);
  if (h && sendToPasture(ctx, h, true)) {
    ctx.bus.emit('sfx', { name: 'nicker', x: h.x, z: h.z });
    bump(ctx, 'fielded');
  }
}

export function toggleSchedule(ctx: Ctx, id: number): void {
  const h = ctx.state.horses.find((x) => x.id === id);
  if (!h) return;
  h.scheduled = !h.scheduled;
  ctx.bus.emit('horseUpdated', h);
}

export function setReputation(ctx: Ctx, value: number): void {
  ctx.state.reputation = clamp(value, 0, 100);
  ctx.bus.emit('reputation', ctx.state.reputation);
}

/** Emits a list of warnings about buildings not connected by path. */
export function checkConnectivity(ctx: Ctx): string[] {
  const warnings: string[] = [];
  const stables = ctx.state.structures.filter((s) => s.kind === 'stable');
  const arenas = ctx.state.structures.filter((s) => isVenue(s.kind));
  const counters: Record<string, number> = {};
  const label = new Map<number, string>();
  for (const s of ctx.state.structures) {
    counters[s.kind] = (counters[s.kind] ?? 0) + 1;
    label.set(s.id, `${DEFS[s.kind].short} ${counters[s.kind]}`);
  }
  for (const s of ctx.state.structures) {
    if (!needsPath(s.kind)) continue;
    const e = entranceCell(s);
    if (!ctx.grid.isPath(e.gx, e.gz)) warnings.push(S.banners.noPath(label.get(s.id) ?? ''));
  }
  if (stables.length && arenas.length) {
    for (const st of stables) {
      const e1 = entranceCell(st);
      if (!ctx.grid.isPath(e1.gx, e1.gz)) continue;
      const ok = arenas.some((a) => findPath(ctx.grid.path, e1, entranceCell(a)) !== null);
      if (!ok) warnings.push(S.banners.noRoute(label.get(st.id) ?? ''));
    }
  }
  ctx.bus.emit('connectivity', warnings);
  return warnings;
}

export function retireHorse(ctx: Ctx, id: number): void {
  const h = ctx.state.horses.find((x) => x.id === id);
  if (!h || h.boarder || h.retired) return;
  sendHome(ctx, h);
  h.retired = true;
  h.scheduled = false;
  ctx.bus.emit('toast', { text: S.toast.retired(h.name), kind: 'info' });
  ctx.bus.emit('sfx', { name: 'nicker', x: h.x, z: h.z });
  ctx.bus.emit('horsesChanged', undefined);
}

export function returnBoarder(ctx: Ctx, id: number): void {
  const h = ctx.state.horses.find((x) => x.id === id);
  if (!h?.boarder) return;
  ctx.state.horses = ctx.state.horses.filter((x) => x !== h);
  ctx.bus.emit('toast', { text: S.toast.wentHome(h.name, h.boarder.owner), kind: 'info' });
  ctx.bus.emit('sfx', { name: 'neigh', x: h.x, z: h.z });
  ctx.bus.emit('horsesChanged', undefined);
}

export function setVenuePref(ctx: Ctx, id: number, pref: VenuePref): void {
  const h = ctx.state.horses.find((x) => x.id === id);
  if (!h) return;
  h.venuePref = pref;
  ctx.bus.emit('horseUpdated', h);
}

export function hireStaff(ctx: Ctx, index: number): boolean {
  const spec: StaffSpec | undefined = ctx.state.staffMarket[index];
  if (!spec) return false;
  const fee = spec.wage * 2;
  if (!canAfford(ctx, fee)) {
    ctx.bus.emit('toast', { text: S.toast.poorHire(spec.name, fmtMoney(fee)), kind: 'bad' });
    return false;
  }
  ctx.state.staff.push(createStaff(ctx, spec));
  ctx.state.staffMarket.splice(index, 1);
  changeFunds(ctx, -fee, `Hired ${spec.name} (signing fee)`);
  ctx.bus.emit('toast', { text: S.toast.hired(spec.name), kind: 'good' });
  ctx.bus.emit('celebrate', { x: ctx.state.staff[ctx.state.staff.length - 1].x, z: ctx.state.staff[ctx.state.staff.length - 1].z });
  ctx.bus.emit('staffChanged', undefined);
  return true;
}

export function fireStaff(ctx: Ctx, id: number): void {
  const s = ctx.state.staff.find((x) => x.id === id);
  if (!s) return;
  ctx.state.staff = ctx.state.staff.filter((x) => x !== s);
  ctx.bus.emit('toast', { text: S.toast.bye(s.name), kind: 'info' });
  ctx.bus.emit('staffChanged', undefined);
}

export function renameHorse(ctx: Ctx, id: number, name: string): void {
  const h = ctx.state.horses.find((x) => x.id === id);
  const clean = name.replace(/[<>]/g, '').trim().slice(0, 22);
  if (!h || !clean) return;
  h.name = clean;
  ctx.bus.emit('horsesChanged', undefined);
}

/** Care mini-game results (petting, brushing, treats). */
/** Brushed and washed within a day: the coat shines for the next day. */
export function maybeShiny(ctx: Ctx, h: Horse): void {
  const now = ctx.state.minutes;
  if (h.lastBrush === undefined || h.lastWash === undefined) return;
  if (now - h.lastBrush > 1440 || now - h.lastWash > 1440) return;
  const was = (h.shinyUntil ?? 0) > now;
  h.shinyUntil = now + 1440;
  if (!was) {
    ctx.bus.emit('toast', { text: S.toast.shiny(h.name), kind: 'good' });
    ctx.bus.emit('celebrate', { x: h.x, z: h.z, big: true });
    bump(ctx, 'shiny');
  }
}

export function careHorse(ctx: Ctx, id: number, kind: 'pet' | 'brush' | 'treat', treat: Treat = 'carrot'): { loved: boolean; discovered: boolean } {
  const h = ctx.state.horses.find((x) => x.id === id);
  let res = { loved: false, discovered: false };
  if (!h) return res;
  // the very first bit of care fills the first heart straight away: a quick, happy reward
  if (!h.bond) addBond(ctx, h, 20);
  if (kind === 'treat') res = giveTreat(ctx, h, treat);
  else addBond(ctx, h, kind === 'pet' ? BOND_GAIN.pet : BOND_GAIN.brush);
  if (kind === 'pet') {
    // cuddly and shy horses love a cuddle even more
    h.morale = clamp(h.morale + (h.trait === 'cuddly' || h.trait === 'shy' ? 18 : 12), 0, 100);
    bump(ctx, 'pets');
  } else if (kind === 'brush') {
    h.morale = clamp(h.morale + 8, 0, 100);
    h.lastBrush = ctx.state.minutes;
    maybeShiny(ctx, h);
    const s = structureById(ctx, h.stableId);
    if (s?.clean) s.clean[h.stall] = clamp(s.clean[h.stall] + 40, 0, 100);
    bump(ctx, 'brushes');
  } else {
    h.hunger = clamp(h.hunger - 12, 0, 100);
    h.morale = clamp(h.morale + 2, 0, 100);
    bump(ctx, 'treats');
    bump(ctx, 'fed');
  }
  ctx.bus.emit('horseUpdated', h);
  return res;
}
