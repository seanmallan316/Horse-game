import { COMPETITION_ENTRY_FEE } from '../core/constants';
import type { Ctx } from '../core/context';
import type { CompetitionResult } from '../core/events';
import { changeFunds, setReputation } from '../core/actions';
import { clamp, gaussian } from '../core/rng';
import type { Horse } from '../core/types';
import { dayOf, isWeekend } from './clock';

const RIVALS = [
  'Silver Lining', 'Brigadier', 'Ruby Tuesday', 'Highland Fling', 'Pepperpot', 'Moonraker', 'Bluebell Lane',
  'Fennimore', 'Gingersnap', 'Admiral Rook', 'Clover Patch', 'Starlight Express', 'Mischief', 'Dorian Grey',
];

export const PRIZES = [3_200, 1_600, 800];
const REP_GAIN = [6, 3, 1.5];

export function eligibility(ctx: Ctx, h: Horse): string | null {
  if (!isWeekend(ctx.state.minutes)) return 'Shows run on weekends';
  if (h.lastCompDay === dayOf(ctx.state.minutes)) return 'Already competed today';
  if (h.task !== 'resting') return 'Busy';
  if (h.energy < 30) return 'Too tired';
  if (ctx.state.funds < COMPETITION_ENTRY_FEE) return 'Cannot afford entry';
  return null;
}

export function performanceScore(h: Horse): number {
  const s = h.stats;
  const base = s.speed * 0.34 + s.agility * 0.3 + s.stamina * 0.24 + s.temperament * 0.12;
  const care = 0.62 + (h.energy / 100) * 0.14 + ((100 - h.hunger) / 100) * 0.08 + (h.morale / 100) * 0.16;
  return base * care;
}

export function enterCompetition(ctx: Ctx, id: number): CompetitionResult | null {
  const h = ctx.state.horses.find((x) => x.id === id);
  if (!h) return null;
  const why = eligibility(ctx, h);
  if (why) {
    ctx.bus.emit('toast', { text: `${h.name}: ${why}.`, kind: 'bad' });
    return null;
  }
  changeFunds(ctx, -COMPETITION_ENTRY_FEE, `Show entry: ${h.name}`);
  const myScore = performanceScore(h) + gaussian(ctx.rand) * 5;
  const rep = ctx.state.reputation;
  const rivalBase = 34 + rep * 0.22;
  const names = RIVALS.slice().sort(() => ctx.rand() - 0.5).slice(0, 7);
  const field = names.map((name) => ({ name, score: rivalBase + gaussian(ctx.rand) * 7, mine: false }));
  field.push({ name: h.name, score: myScore, mine: true });
  field.sort((a, b) => b.score - a.score);
  const placing = field.findIndex((f) => f.mine) + 1;
  const prize = PRIZES[placing - 1] ?? 0;
  const repGain = REP_GAIN[placing - 1] ?? (placing <= 5 ? 0.5 : 0);
  h.lastCompDay = dayOf(ctx.state.minutes);
  h.energy = clamp(h.energy - 25, 0, 100);
  h.hunger = clamp(h.hunger + 10, 0, 100);
  h.morale = clamp(h.morale + (placing <= 3 ? 8 : -4), 0, 100);
  if (placing === 1) h.wins++;
  if (prize) changeFunds(ctx, prize, `Prize money: ${h.name} placed ${ordinal(placing)}`);
  setReputation(ctx, rep + repGain);
  const result: CompetitionResult = {
    horseName: h.name,
    placing,
    field: field.map((f) => ({ ...f, score: Math.round(f.score * 10) / 10 })),
    prize,
    repGain,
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
