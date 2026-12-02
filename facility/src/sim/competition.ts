import type { Ctx } from '../core/context';
import type { CompetitionResult } from '../core/events';
import { changeFunds, setReputation } from '../core/actions';
import { clamp, gaussian } from '../core/rng';
import { isPregnant } from '../core/query';
import type { Discipline, Horse, HorseStats, Tier } from '../core/types';
import { dayOf, isWeekend } from './clock';
import { S } from '../ui/strings';
import { bump, checkStickers } from '../core/progress';
import { wornCount } from '../horses/wardrobe';

const RIVALS = [
  'Silver Lining', 'Brigadier', 'Ruby Tuesday', 'Highland Fling', 'Pepperpot', 'Moonraker', 'Bluebell Lane',
  'Fennimore', 'Gingersnap', 'Admiral Rook', 'Clover Patch', 'Starlight Express', 'Mischief', 'Dorian Grey',
  'Valentino', 'Opal Fire', 'Kingsbridge', 'Tallulah', 'Ironbark', 'Juniper Blue',
];

export const DISCIPLINES: Record<Discipline, { name: string; weights: HorseStats; blurb: string }> = {
  dressage: {
    name: S.disciplines.dressage.name,
    weights: { temperament: 0.4, stamina: 0.25, agility: 0.2, speed: 0.15 },
    blurb: S.disciplines.dressage.blurb,
  },
  jumping: {
    name: S.disciplines.jumping.name,
    weights: { agility: 0.4, speed: 0.3, temperament: 0.15, stamina: 0.15 },
    blurb: S.disciplines.jumping.blurb,
  },
  xc: {
    name: S.disciplines.xc.name,
    weights: { stamina: 0.4, speed: 0.3, agility: 0.2, temperament: 0.1 },
    blurb: S.disciplines.xc.blurb,
  },
};

export const TIERS: Record<Tier, { name: string; fee: number; prizes: number[]; rival: number; rep: number[]; minRating: number }> = {
  local: { name: S.tiers.local, fee: 300, prizes: [3_200, 1_600, 800], rival: 38, rep: [6, 3, 1.5], minRating: 0 },
  regional: { name: S.tiers.regional, fee: 900, prizes: [9_000, 4_500, 2_200], rival: 52, rep: [10, 5, 2.5], minRating: 2 },
  national: { name: S.tiers.national, fee: 2_500, prizes: [26_000, 13_000, 6_500], rival: 64, rep: [16, 8, 4], minRating: 3.5 },
};

/** Kept for UI compatibility (local-tier prizes). */
export const PRIZES = TIERS.local.prizes;

export function eligibility(ctx: Ctx, h: Horse, tier: Tier = 'local'): string | null {
  const W = S.why;
  if (!isWeekend(ctx.state.minutes)) return W.weekend;
  if (h.boarder) return W.visitor;
  if (h.growDays > 0) return W.young;
  if (h.retired) return W.retired;
  if (h.injuryDays > 0) return W.hurt;
  if (isPregnant(ctx, h)) return W.baby;
  if (h.lastCompDay === dayOf(ctx.state.minutes)) return W.already;
  if (h.task !== 'resting' && h.task !== 'grazing') return W.busy;
  if (h.energy < 30) return W.tired;
  if (ctx.state.rating < TIERS[tier].minRating) return W.stars(TIERS[tier].minRating);
  if (ctx.state.funds < TIERS[tier].fee) return W.money;
  return null;
}

export function performanceScore(h: Horse, discipline: Discipline = 'jumping'): number {
  const w = DISCIPLINES[discipline].weights;
  const s = h.stats;
  const base = s.speed * w.speed + s.agility * w.agility + s.stamina * w.stamina + s.temperament * w.temperament;
  const care = 0.62 + (h.energy / 100) * 0.14 + ((100 - h.hunger) / 100) * 0.08 + (h.morale / 100) * 0.16 - (h.fatigue / 100) * 0.12;
  return base * care;
}

export function enterCompetition(ctx: Ctx, id: number, discipline: Discipline = 'jumping', tier: Tier = 'local'): CompetitionResult | null {
  const h = ctx.state.horses.find((x) => x.id === id);
  if (!h) return null;
  const why = eligibility(ctx, h, tier);
  if (why) {
    ctx.bus.emit('toast', { text: S.toast.showNo(h.name, why), kind: 'bad' });
    return null;
  }
  const T = TIERS[tier];
  const D = DISCIPLINES[discipline];
  changeFunds(ctx, -T.fee, `${T.name} ${D.name} entry: ${h.name}`);
  bump(ctx, 'shows');
  // pretty outfits give a tiny confidence boost and a chance at the Best Dressed rosette
  const worn = wornCount(h);
  const brave = h.trait === 'brave' && discipline !== 'dressage' ? 2.5 : 0;
  const myScore = performanceScore(h, discipline) + gaussian(ctx.rand) * 5 + worn * 0.6 + brave;
  const bestDressed = worn > 0 && ctx.rand() < Math.min(0.8, 0.3 + worn * 0.15);
  const bestDressedPrize = bestDressed ? Math.round(T.fee * 0.8 / 50) * 50 + 150 : 0;
  const rep = ctx.state.reputation;
  const rivalBase = T.rival + rep * 0.15;
  const names = RIVALS.slice().sort(() => ctx.rand() - 0.5).slice(0, 7);
  const field = names.map((name) => ({ name, score: rivalBase + gaussian(ctx.rand) * 7, mine: false }));
  field.push({ name: h.name, score: myScore, mine: true });
  field.sort((a, b) => b.score - a.score);
  const placing = field.findIndex((f) => f.mine) + 1;
  const prize = T.prizes[placing - 1] ?? 0;
  const repGain = T.rep[placing - 1] ?? (placing <= 5 ? 0.5 : 0);
  const day = dayOf(ctx.state.minutes);
  h.lastCompDay = day;
  h.energy = clamp(h.energy - 25, 0, 100);
  h.hunger = clamp(h.hunger + 10, 0, 100);
  h.fatigue = clamp(h.fatigue + (discipline === 'xc' ? 18 : 10), 0, 100);
  h.morale = clamp(h.morale + (placing <= 3 ? 8 : -4), 0, 100);
  if (placing === 1) h.wins++;
  if (prize) changeFunds(ctx, prize, `Prize: ${h.name} ${ordinal(placing)}, ${T.name} ${D.name}`);
  if (placing <= 3) {
    ctx.bus.emit('celebrate', { x: h.x, z: h.z, big: true });
    if (prize) setTimeout(() => ctx.bus.emit('sfx', { name: 'coin' }), 1200);
  }
  if (placing <= 3) bump(ctx, 'ribbons');
  if (bestDressed) {
    changeFunds(ctx, bestDressedPrize, `Best Dressed: ${h.name}`);
    h.morale = clamp(h.morale + 4, 0, 100);
    bump(ctx, 'bestDressed');
  }
  if (placing <= 3) ctx.state.trophies.unshift({ day, horse: h.name, discipline, tier, placing, prize });
  if (ctx.state.trophies.length > 80) ctx.state.trophies.length = 80;
  setReputation(ctx, rep + repGain);
  checkStickers(ctx);
  const result: CompetitionResult = {
    horseName: h.name,
    horseId: h.id,
    disciplineId: discipline,
    discipline: D.name,
    tier: T.name,
    placing,
    field: field.map((f) => ({ ...f, score: Math.round(f.score * 10) / 10 })),
    prize,
    repGain,
    bestDressed,
    bestDressedPrize,
  };
  ctx.bus.emit('competition', result);
  ctx.bus.emit('horseUpdated', h);
  return result;
}

export function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
