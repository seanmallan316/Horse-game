import { DEMOLISH_REFUND, EXTRA_FEED_COST, GAME_OVER_FUNDS, PATH_COST } from './constants';
import type { Ctx } from './context';
import { clamp } from './rng';
import type { Boarder, Horse, HorseSpec, Rot, StaffSpec, StructureKind, VenuePref } from './types';
import { entranceCell, idx, inBounds } from '../grid/grid';
import { findPath } from '../grid/pathfinding';
import { DEFS, isHousing, isVenue, stallLayout } from '../structures/defs';
import { createStaff } from '../staff/staffAI';
import { horseValue } from '../horses/horseData';
import { sendHome, stallPose, startTraining, structureById } from '../horses/horseAI';
import { dayOf } from '../sim/clock';

export const fmtMoney = (n: number): string => `${n < 0 ? '-' : ''}$${Math.abs(Math.round(n)).toLocaleString('en-US')}`;

export function addLog(ctx: Ctx, text: string, amount: number): void {
  ctx.state.log.unshift({ day: dayOf(ctx.state.minutes), text, amount });
  if (ctx.state.log.length > 60) ctx.state.log.length = 60;
  ctx.bus.emit('log', undefined);
}

export function changeFunds(ctx: Ctx, delta: number, text?: string): void {
  ctx.state.funds += delta;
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
    ctx.bus.emit('toast', { text: `${def.name} unlocks at a ${def.minRating}-star facility rating.`, kind: 'bad' });
    return false;
  }
  if (!canAfford(ctx, def.cost)) {
    ctx.bus.emit('toast', { text: `Not enough funds for ${def.name} (${fmtMoney(def.cost)}).`, kind: 'bad' });
    return false;
  }
  const lay = stallLayout(kind);
  ctx.state.structures.push({ id: ctx.state.nextId++, kind, gx, gz, rot, ...(lay ? { clean: lay.x.map(() => 100) } : {}) });
  ctx.grid.rebuild(ctx.state);
  changeFunds(ctx, -def.cost, `Built ${def.name}`);
  ctx.bus.emit('toast', { text: `${def.name} built. Connect its entrance to a dirt path.`, kind: 'money' });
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
    if (!silent) ctx.bus.emit('toast', { text: 'Not enough funds for more path.', kind: 'bad' });
    return false;
  }
  ctx.state.paths.push(i);
  ctx.grid.path[i] = 1;
  ctx.state.funds -= PATH_COST;
  ctx.bus.emit('funds', ctx.state.funds);
  ctx.bus.emit('pathsChanged', undefined);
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
    ctx.bus.emit('toast', { text: `Move out or sell the horses housed here before demolishing the ${DEFS[s.kind].name}.`, kind: 'bad' });
    return false;
  }
  if (isVenue(s.kind)) for (const h of ctx.state.horses) if (h.arenaId === s.id && h.task !== 'resting') sendHome(ctx, h);
  if (s.kind === 'washbay') for (const h of ctx.state.horses) if (h.washId === s.id && h.task === 'washing') sendHome(ctx, h);
  ctx.state.structures = ctx.state.structures.filter((x) => x.id !== s.id);
  ctx.grid.rebuild(ctx.state);
  const refund = Math.round(DEFS[s.kind].cost * DEMOLISH_REFUND);
  changeFunds(ctx, refund, `Demolished ${DEFS[s.kind].name} (refund)`);
  ctx.bus.emit('toast', { text: `${DEFS[s.kind].name} demolished. Refund ${fmtMoney(refund)}.`, kind: 'money' });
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
    ctx.bus.emit('toast', { text: 'You need a stable with a free stall first.', kind: 'bad' });
    return false;
  }
  if (!canAfford(ctx, spec.price)) {
    ctx.bus.emit('toast', { text: `Not enough funds to buy ${spec.name}.`, kind: 'bad' });
    return false;
  }
  const nh = addHorse(ctx, spec, slot, null);
  ctx.bus.emit('celebrate', { x: nh.x, z: nh.z, big: true });
  ctx.state.market.splice(marketIndex, 1);
  changeFunds(ctx, -spec.price, `Bought ${spec.name}`);
  ctx.bus.emit('toast', { text: `${spec.name} has arrived at the stables!`, kind: 'good' });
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
  ctx.bus.emit('toast', { text: `${h.name} sold for ${fmtMoney(value)}.`, kind: 'money' });
  ctx.bus.emit('horsesChanged', undefined);
}

export function feedHorse(ctx: Ctx, id: number): void {
  const h = ctx.state.horses.find((x) => x.id === id);
  if (!h) return;
  if (h.hunger < 5) {
    ctx.bus.emit('toast', { text: `${h.name} isn't hungry.`, kind: 'info' });
    return;
  }
  h.hunger = 0;
  h.morale = clamp(h.morale + 4, 0, 100);
  ctx.bus.emit('celebrate', { x: h.x, z: h.z });
  changeFunds(ctx, -EXTRA_FEED_COST, `Extra feed for ${h.name}`);
  ctx.bus.emit('horseUpdated', h);
}

export function restHorse(ctx: Ctx, id: number): void {
  const h = ctx.state.horses.find((x) => x.id === id);
  if (!h) return;
  sendHome(ctx, h);
  h.restBoost = 240;
  ctx.bus.emit('toast', { text: `${h.name} will rest in the stall (faster recovery).`, kind: 'info' });
  ctx.bus.emit('horseUpdated', h);
}

export function trainHorse(ctx: Ctx, id: number): void {
  const h = ctx.state.horses.find((x) => x.id === id);
  if (h && startTraining(ctx, h, true)) ctx.bus.emit('toast', { text: `${h.name} heads to the arena.`, kind: 'info' });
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
    const e = entranceCell(s);
    if (!ctx.grid.isPath(e.gx, e.gz)) warnings.push(`${label.get(s.id)}: entrance not connected to a path`);
  }
  if (stables.length && arenas.length) {
    for (const st of stables) {
      const e1 = entranceCell(st);
      if (!ctx.grid.isPath(e1.gx, e1.gz)) continue;
      const ok = arenas.some((a) => findPath(ctx.grid.path, e1, entranceCell(a)) !== null);
      if (!ok) warnings.push(`${label.get(st.id)}: no path route to a training venue`);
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
  ctx.bus.emit('toast', { text: `${h.name} has retired from competition. Retired horses can be used for breeding.`, kind: 'info' });
  ctx.bus.emit('horsesChanged', undefined);
}

export function returnBoarder(ctx: Ctx, id: number): void {
  const h = ctx.state.horses.find((x) => x.id === id);
  if (!h?.boarder) return;
  ctx.state.horses = ctx.state.horses.filter((x) => x !== h);
  ctx.bus.emit('toast', { text: `${h.name} has gone home to ${h.boarder.owner}.`, kind: 'info' });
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
    ctx.bus.emit('toast', { text: `Hiring ${spec.name} needs a ${fmtMoney(fee)} signing fee.`, kind: 'bad' });
    return false;
  }
  ctx.state.staff.push(createStaff(ctx, spec));
  ctx.state.staffMarket.splice(index, 1);
  changeFunds(ctx, -fee, `Hired ${spec.name} (signing fee)`);
  ctx.bus.emit('toast', { text: `${spec.name} has joined the team.`, kind: 'good' });
  ctx.bus.emit('staffChanged', undefined);
  return true;
}

export function fireStaff(ctx: Ctx, id: number): void {
  const s = ctx.state.staff.find((x) => x.id === id);
  if (!s) return;
  ctx.state.staff = ctx.state.staff.filter((x) => x !== s);
  ctx.bus.emit('toast', { text: `${s.name} has left the yard.`, kind: 'info' });
  ctx.bus.emit('staffChanged', undefined);
}
