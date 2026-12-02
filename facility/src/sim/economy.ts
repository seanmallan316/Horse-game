import { FEED_BARN_DISCOUNT, FEED_COST_PER_HORSE, PATH_UPKEEP } from '../core/constants';
import type { Ctx } from '../core/context';
import { addLog, changeFunds, fmtMoney } from '../core/actions';
import { hasKind } from '../core/query';
import { DEFS } from '../structures/defs';
import { boardingIncome } from './boarding';
import { S } from '../ui/strings';

export interface DailyBill {
  feed: number;
  upkeep: number;
  wages: number;
  lessons: number;
  boarding: number;
  net: number;
}

export function estimateDaily(ctx: Ctx): DailyBill {
  const s = ctx.state;
  const discount = hasKind(ctx, 'feedbarn') ? 1 - FEED_BARN_DISCOUNT : 1;
  const feedable = s.horses.filter((h) => !h.boarder).length + s.horses.filter((h) => h.boarder).length * 0.5;
  const feed = Math.round(feedable * FEED_COST_PER_HORSE * discount);
  let upkeep = s.paths.length * PATH_UPKEEP;
  let lessons = 0;
  for (const st of s.structures) {
    upkeep += DEFS[st.kind].upkeep;
    if (st.kind === 'arena') lessons += Math.round(140 + s.reputation * 5);
    if (st.kind === 'dressage') lessons += Math.round(110 + s.rating * 30);
  }
  let wages = s.staff.reduce((a, x) => a + x.wage, 0);
  const boarding = boardingIncome(ctx);
  // starter week: bills are half price for the first 7 days
  let f = feed;
  if (starterWeek(ctx)) {
    f = Math.round(feed / 2);
    upkeep = Math.round(upkeep / 2);
    wages = Math.round(wages / 2);
  }
  return { feed: f, upkeep, wages, lessons, boarding, net: lessons + boarding - f - upkeep - wages };
}

export function starterWeek(ctx: Ctx): boolean {
  return ctx.state.minutes < 7 * 1440;
}

/** Runs at midnight: feed, wages, upkeep; lesson and boarding income. */
export function runDailyEconomy(ctx: Ctx): void {
  const b = estimateDaily(ctx);
  const n = ctx.state.horses.length;
  if (b.feed) changeFunds(ctx, -b.feed, `${S.ledger.food} (${S.plural(n, 'horse')})`);
  if (b.upkeep) changeFunds(ctx, -b.upkeep, S.ledger.bills);
  if (b.wages) changeFunds(ctx, -b.wages, S.ledger.pay);
  if (b.lessons) changeFunds(ctx, b.lessons, S.ledger.lessons);
  if (b.boarding) changeFunds(ctx, b.boarding, S.ledger.visitors);
  if (b.net > 0) ctx.bus.emit('sfx', { name: 'coin' });
  if (b.feed || b.upkeep || b.lessons || b.wages || b.boarding) {
    ctx.bus.emit('toast', {
      text: S.toast.daily(fmtMoney(Math.abs(b.net)), b.net >= 0),
      kind: b.net >= 0 ? 'money' : 'bad',
    });
  }
  if (ctx.state.funds < 0) addLog(ctx, S.banners.broke, 0);
}
