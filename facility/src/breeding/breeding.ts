import { foalType, typeOf } from '../horses/breeds';
import { BREEDING_FEE, FOAL_GROW_DAYS, GESTATION_DAYS } from '../core/constants';
import type { Ctx } from '../core/context';
import { addHorse, changeFunds, freeStall } from '../core/actions';
import { clamp, gaussian } from '../core/rng';
import { hasKind, isPregnant } from '../core/query';
import type { Horse, HorseSpec, HorseStats } from '../core/types';
import { priceFor } from '../horses/horseData';
import { dayOf } from '../sim/clock';
import { inherit, phenotype } from './genetics';
import { S } from '../ui/strings';
import { bump } from '../core/progress';

const SUFFIX = ['Promise', 'Legacy', 'Dream', 'Spark', 'Echo', 'Gift', 'Hope', 'Star', 'Comet', 'Melody', 'Rising', 'Charm'];

export const avgStat = (h: { stats: HorseStats }): number => (h.stats.stamina + h.stats.speed + h.stats.agility + h.stats.temperament) / 4;

/** Reason a horse can't be bred (null = eligible). */
export function breedBlocker(ctx: Ctx, h: Horse): string | null {
  if (h.boarder) return S.reasons.visitor;
  if (h.growDays > 0) return S.reasons.young;
  if (h.injuryDays > 0) return S.reasons.hurt(h.injuryDays);
  if (isPregnant(ctx, h)) return S.reasons.pregnant;
  if (!h.retired && avgStat(h) < 60) return S.reasons.weak;
  return null;
}

export function breedingUnlocked(ctx: Ctx): boolean {
  return ctx.state.rating >= 3 || hasKind(ctx, 'breeding');
}

export function startBreeding(ctx: Ctx, mareId: number, sireId: number): boolean {
  const st = ctx.state;
  const mare = st.horses.find((h) => h.id === mareId);
  const sire = st.horses.find((h) => h.id === sireId);
  const fail = (text: string): boolean => {
    ctx.bus.emit('toast', { text, kind: 'bad' });
    return false;
  };
  if (!hasKind(ctx, 'breeding')) return fail(S.toast.needBabyBarn);
  if (!mare || !sire || mare.sex !== 'mare' || sire.sex !== 'stallion') return fail(S.toast.chooseParents);
  const why = breedBlocker(ctx, mare) ?? breedBlocker(ctx, sire);
  if (why) return fail(S.toast.breedNo(why));
  if (st.funds < BREEDING_FEE) return fail(S.toast.poorBreed);
  changeFunds(ctx, -BREEDING_FEE, `Breeding: ${mare.name} x ${sire.name}`);
  st.pregnancies.push({ mareId, sire: { ...sire, stats: { ...sire.stats } }, dueDay: dayOf(st.minutes) + GESTATION_DAYS });
  ctx.bus.emit('toast', { text: S.toast.babyComing(mare.name, sire.name, GESTATION_DAYS), kind: 'good' });
  ctx.bus.emit('horsesChanged', undefined);
  return true;
}

/** Build the foal's spec from both parents: weighted stat potential, coat genetics, markings. */
export function makeFoal(ctx: Ctx, mare: HorseSpec, sire: HorseSpec): { spec: HorseSpec; potential: HorseStats } {
  const r = ctx.rand;
  const genes = inherit(mare.genes ?? 'Ee Aa gg nn', sire.genes ?? 'Ee Aa gg nn', r);
  const ph = phenotype(genes);
  const potential = {} as HorseStats;
  for (const k of ['stamina', 'speed', 'agility', 'temperament'] as (keyof HorseStats)[]) {
    const w = 0.35 + r() * 0.3; // weighted towards one parent
    const base = mare.stats[k] * w + sire.stats[k] * (1 - w);
    potential[k] = Math.round(clamp(base * (1.02 + r() * 0.12) + gaussian(r) * 4, 25, 98));
  }
  const both = (a?: boolean, b?: boolean): number => 0.15 + 0.3 * (Number(!!a) + Number(!!b));
  const blaze = r() < both(mare.blaze, sire.blaze);
  const spec: HorseSpec = {
    name: `${mare.name.split(' ')[0]}'s ${SUFFIX[Math.floor(r() * SUFFIX.length)]}`,
    breed: mare.breed === sire.breed ? mare.breed : 'Sport Horse Cross',
    type: foalType(typeOf(mare), typeOf(sire), r()),
    coat: ph.coat,
    mane: ph.mane,
    pattern: ph.pattern,
    genes,
    blaze,
    star: !blaze && r() < both(mare.star, sire.star) + 0.1,
    socks: r() < both(mare.socks, sire.socks),
    sex: r() < 0.5 ? 'mare' : 'stallion',
    // a unicorn parent gives a small chance of a baby unicorn
    unicorn: (mare.unicorn || sire.unicorn) && r() < (mare.unicorn && sire.unicorn ? 0.3 : 0.12),
    age: 0,
    price: priceFor(potential),
    stats: {
      stamina: potential.stamina * 0.5,
      speed: potential.speed * 0.5,
      agility: potential.agility * 0.5,
      temperament: potential.temperament * 0.6,
    },
  };
  // a mixed foal gets a breed name that matches its body type
  if (spec.breed === 'Sport Horse Cross' && spec.type !== 'riding') spec.breed = typeOf(mare) === spec.type ? mare.breed : sire.breed;
  return { spec, potential };
}

/** Morning tick: births and foal growth. */
export function dailyBreeding(ctx: Ctx): void {
  const st = ctx.state;
  const today = dayOf(st.minutes);
  for (const h of st.horses) {
    if (h.growDays <= 0 || !h.potential) continue;
    h.growDays--;
    for (const k of Object.keys(h.potential) as (keyof HorseStats)[]) {
      h.stats[k] = Math.min(h.potential[k], h.stats[k] + (h.potential[k] * 0.33) / FOAL_GROW_DAYS);
    }
    if (h.growDays === 0) {
      h.age = 2;
      ctx.bus.emit('toast', { text: S.toast.grownUp(h.name), kind: 'good' });
    }
  }
  for (const p of st.pregnancies.slice()) {
    if (today < p.dueDay) continue;
    const mare = st.horses.find((h) => h.id === p.mareId);
    if (!mare) {
      st.pregnancies = st.pregnancies.filter((x) => x !== p);
      continue;
    }
    const slot = freeStall(ctx, ['breeding', 'stable']);
    if (!slot) {
      p.dueDay = today + 1;
      ctx.bus.emit('toast', { text: S.toast.noBed(mare.name), kind: 'bad' });
      continue;
    }
    const { spec, potential } = makeFoal(ctx, mare, p.sire);
    const foal = addHorse(ctx, spec, slot, null);
    foal.growDays = FOAL_GROW_DAYS;
    foal.potential = potential;
    foal.energy = 100;
    foal.morale = 85;
    st.pregnancies = st.pregnancies.filter((x) => x !== p);
    ctx.bus.emit('celebrate', { x: foal.x, z: foal.z, big: true });
    ctx.bus.emit('sfx', { name: 'foal', x: foal.x, z: foal.z });
    bump(ctx, 'foals');
    ctx.bus.emit('foalBorn', foal.id);
    if (foal.unicorn) ctx.bus.emit('toast', { text: S.unicorn.foal(foal.name), kind: 'good' });
    ctx.bus.emit('toast', { text: S.toast.born(mare.name, foal.name, phenotype(spec.genes!).color.toLowerCase(), spec.sex === 'mare' ? S.sex.filly : S.sex.colt), kind: 'good' });
  }
}

export function isFoalingSoon(ctx: Ctx, h: Horse): number | null {
  const p = ctx.state.pregnancies.find((x) => x.mareId === h.id);
  return p ? Math.max(0, p.dueDay - dayOf(ctx.state.minutes)) : null;
}
