import { FEED_BARN_DISCOUNT, FEED_COST_PER_HORSE, PATH_UPKEEP } from '../core/constants';
import type { Ctx } from '../core/context';
import { addLog, changeFunds, fmtMoney } from '../core/actions';
import { hasKind } from '../core/query';
import { DEFS } from '../structures/defs';
import { boardingIncome } from './boarding';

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
  const wages = s.staff.reduce((a, x) => a + x.wage, 0);
  const boarding = boardingIncome(ctx);
  return { feed, upkeep, wages, lessons, boarding, net: lessons + boarding - feed - upkeep - wages };
}

/** Runs at midnight: feed, wages, upkeep; lesson and boarding income. */
export function runDailyEconomy(ctx: Ctx): void {
  const b = estimateDaily(ctx);
  const n = ctx.state.horses.length;
  if (b.feed) changeFunds(ctx, -b.feed, `Feed & bedding (${n} horse${n === 1 ? '' : 's'})`);
  if (b.upkeep) changeFunds(ctx, -b.upkeep, 'Facility upkeep');
  if (b.wages) changeFunds(ctx, -b.wages, `Staff wages (${ctx.state.staff.length})`);
  if (b.lessons) changeFunds(ctx, b.lessons, 'Riding lesson income');
  if (b.boarding) changeFunds(ctx, b.boarding, 'Boarding fees');
  if (b.feed || b.upkeep || b.lessons || b.wages || b.boarding) {
    ctx.bus.emit('toast', {
      text: `Daily ledger: ${b.net >= 0 ? '+' : ''}${fmtMoney(b.net)} (feed ${fmtMoney(b.feed)}, wages ${fmtMoney(b.wages)}, upkeep ${fmtMoney(b.upkeep)}, income ${fmtMoney(b.lessons + b.boarding)})`,
      kind: b.net >= 0 ? 'money' : 'bad',
    });
  }
  if (ctx.state.funds < 0) addLog(ctx, 'Account overdrawn!', 0);
}
