import type { Ctx } from '../core/context';
import { hasKind } from '../core/query';
import { isVenue } from '../structures/defs';
import { isWeekend } from '../sim/clock';
import { eligibility } from '../sim/competition';
import { S } from './strings';

/** Suggest the single most useful next action, so players never get stuck. */
export function nextStep(ctx: Ctx, warnings: string[]): { text: string; icon: string } {
  const st = ctx.state;
  const N = S.next;
  if (!hasKind(ctx, 'stable')) return { text: N.barn, icon: 'stable' };
  if (!st.structures.some((s) => isVenue(s.kind))) return { text: N.ring, icon: 'arena' };
  if (warnings.length) return { text: N.path, icon: 'path' };
  const own = st.horses.filter((h) => !h.boarder);
  if (!own.length) return { text: N.horse, icon: 'market' };
  if (st.funds < 2000) return { text: N.broke, icon: 'coin' };
  const hungry = own.find((h) => h.hunger > 70);
  if (hungry) return { text: N.hungry(hungry.name), icon: 'carrot' };
  const tired = own.find((h) => h.task === 'resting' && h.energy < 25);
  if (tired) return { text: N.tired(tired.name), icon: 'moon' };
  if (isWeekend(st.minutes) && own.some((h) => !eligibility(ctx, h))) return { text: N.show, icon: 'trophy' };
  const untrained = own.find((h) => h.sessions === 0 && h.task === 'resting' && h.growDays === 0);
  if (untrained) return { text: N.train(untrained.name), icon: 'bolt' };
  if (!st.staff.some((s) => s.role === 'groom')) return { text: N.helper, icon: 'staff' };
  if (!hasKind(ctx, 'paddock')) return { text: N.field, icon: 'paddock' };
  if (own.length < 2) return { text: N.more, icon: 'market' };
  if (st.rating < 3) return { text: N.stars, icon: 'star' };
  return { text: N.good, icon: 'shows' };
}
