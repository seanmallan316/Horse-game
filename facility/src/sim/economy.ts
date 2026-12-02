import { FEED_COST_PER_HORSE, PATH_UPKEEP } from '../core/constants';
import type { Ctx } from '../core/context';
import { addLog, changeFunds, fmtMoney } from '../core/actions';
import { DEFS } from '../structures/defs';

export interface DailyBill {
  feed: number;
  staff: number;
  lessons: number;
  net: number;
}

export function estimateDaily(ctx: Ctx): DailyBill {
  const s = ctx.state;
  const feed = s.horses.length * FEED_COST_PER_HORSE;
  let staff = s.paths.length * PATH_UPKEEP;
  let lessons = 0;
  for (const st of s.structures) {
    staff += DEFS[st.kind].upkeep;
    if (st.kind === 'arena') lessons += Math.round(140 + s.reputation * 5);
  }
  return { feed, staff, lessons, net: lessons - feed - staff };
}

/** Runs at midnight: feed + staff upkeep deductions, riding-lesson income. */
export function runDailyEconomy(ctx: Ctx): void {
  const bill = estimateDaily(ctx);
  if (bill.feed) changeFunds(ctx, -bill.feed, `Feed & bedding (${ctx.state.horses.length} horse${ctx.state.horses.length === 1 ? '' : 's'})`);
  if (bill.staff) changeFunds(ctx, -bill.staff, 'Staff wages & upkeep');
  if (bill.lessons) changeFunds(ctx, bill.lessons, 'Riding lesson income');
  if (bill.feed || bill.staff || bill.lessons) {
    ctx.bus.emit('toast', {
      text: `Daily ledger: ${bill.net >= 0 ? '+' : ''}${fmtMoney(bill.net)} (feed ${fmtMoney(bill.feed)}, staff ${fmtMoney(bill.staff)}, lessons ${fmtMoney(bill.lessons)})`,
      kind: bill.net >= 0 ? 'money' : 'bad',
    });
  }
  if (ctx.state.funds < 0) addLog(ctx, 'Account overdrawn!', 0);
}
