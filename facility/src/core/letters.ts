import type { Ctx } from './context';
import { changeFunds } from './actions';
import { award, counters } from './progress';

/**
 * "Letters from Grandma Rose", who gave the player the farm: a cosy letter every couple of days
 * for the first three weeks, each with one small goal and a gift when it is done, and a last
 * letter that celebrates a 3-star farm.
 */
export interface Letter {
  id: string;
  day: number;
  /** goal reached? (lifetime counters, so nothing is ever lost) */
  done(ctx: Ctx): boolean;
  gift: { money?: number; decor?: number };
}

const own = (ctx: Ctx): number => ctx.state.horses.filter((h) => !h.boarder).length;
const c = (ctx: Ctx, k: string): number => counters(ctx)[k] ?? 0;

export const LETTERS: Letter[] = [
  { id: 'hello', day: 1, done: (x) => c(x, 'pets') >= 1, gift: { money: 500 } },
  { id: 'flowers', day: 3, done: (x) => c(x, 'built_flowerbed') >= 1, gift: { decor: 2 } },
  { id: 'train', day: 5, done: (x) => c(x, 'sessions') >= 3, gift: { money: 800 } },
  { id: 'show', day: 7, done: (x) => c(x, 'shows') >= 1, gift: { money: 1000 } },
  { id: 'friend', day: 10, done: (x) => own(x) >= 2, gift: { decor: 2 } },
  { id: 'field', day: 13, done: (x) => c(x, 'fielded') >= 1, gift: { money: 800 } },
  { id: 'ride', day: 16, done: (x) => c(x, 'rides') >= 1, gift: { money: 1000 } },
  { id: 'photo', day: 19, done: (x) => c(x, 'photos') >= 1, gift: { decor: 3 } },
];
/** the last letter: a 3-star farm */
export const FINAL: Letter = { id: 'stars', day: 1, done: (x) => x.state.rating >= 3, gift: { money: 3000 } };

export interface LetterState {
  /** letters shown (ids) */
  shown: string[];
  /** gifts already given (ids) */
  gifts: string[];
  /** day the last letter arrived */
  lastDay: number;
}

export function letterState(ctx: Ctx): LetterState {
  return (ctx.state.letters ??= { shown: [], gifts: [], lastDay: -99 });
}

/** The next letter that should arrive now (at most one every 2 days), if any. */
export function dueLetter(ctx: Ctx): Letter | null {
  const L = letterState(ctx);
  const day = Math.floor(ctx.state.minutes / 1440) + 1;
  const hour = (ctx.state.minutes % 1440) / 60;
  if (hour < 7.5 || hour > 19) return null;
  if (FINAL.done(ctx) && !L.shown.includes(FINAL.id) && L.shown.length > 0) return FINAL;
  if (day - L.lastDay < 2 && L.shown.length) return null;
  return LETTERS.find((l) => !L.shown.includes(l.id) && day >= l.day) ?? null;
}

export function markShown(ctx: Ctx, l: Letter): void {
  const L = letterState(ctx);
  L.shown.push(l.id);
  L.lastDay = Math.floor(ctx.state.minutes / 1440) + 1;
}

/** Hand over gifts for letters whose goal is now done; returns the letters just rewarded. */
export function checkLetterGoals(ctx: Ctx): Letter[] {
  const L = letterState(ctx);
  const out: Letter[] = [];
  for (const l of [...LETTERS, FINAL]) {
    if (!L.shown.includes(l.id) || L.gifts.includes(l.id) || !l.done(ctx)) continue;
    L.gifts.push(l.id);
    if (l.gift.money) changeFunds(ctx, l.gift.money, `Gift from Grandma Rose`);
    if (l.gift.decor) ctx.state.freeDecor = (ctx.state.freeDecor ?? 0) + l.gift.decor;
    if (l.id === FINAL.id) award(ctx, 'grandma');
    out.push(l);
  }
  return out;
}
