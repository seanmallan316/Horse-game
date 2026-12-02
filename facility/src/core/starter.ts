import type { Ctx } from './context';
import { addLog, buyHorse, commitPathBatch, placePath, placeStructure } from './actions';
import { createStaff } from '../staff/staffAI';
import { wageFor } from '../staff/staffData';
import { S } from '../ui/strings';

/**
 * "Little farm" start: a ready-made yard for young players. A barn, a riding ring and a grassy
 * field joined by paths, a friendly first horse and a stable helper.
 */
export function buildLittleFarm(ctx: Ctx): void {
  const st = ctx.state;
  // build quietly: no toasts, sounds or sparkles for the ready-made farm
  const emit = ctx.bus.emit.bind(ctx.bus);
  const QUIET = new Set(['toast', 'sfx', 'celebrate']);
  ctx.bus.emit = ((type: string, payload: unknown) => {
    if (!QUIET.has(type)) (emit as (t: string, p: unknown) => void)(type, payload);
  }) as typeof ctx.bus.emit;
  st.funds = 1_000_000; // temporary, so everything can be placed
  placeStructure(ctx, 'stable', 19, 13, 0);
  placeStructure(ctx, 'arena', 16, 22, 2);
  placeStructure(ctx, 'paddock', 25, 13, 0);
  const cells: [number, number][] = [
    [20, 16], [20, 17], [20, 18], [20, 19], [21, 19], [21, 20], [21, 21],
    [22, 19], [23, 19], [24, 19], [25, 19], [26, 19], [27, 19],
  ];
  for (const [x, z] of cells) placePath(ctx, x, z, true);
  commitPathBatch(ctx, cells.length);
  placeStructure(ctx, 'flowerbed', 18, 16, 0);
  placeStructure(ctx, 'bench', 23, 16, 0);
  placeStructure(ctx, 'lamppost', 19, 18, 0);
  // the friendliest starter horse (high Calm)
  let best = 0;
  st.market.forEach((h, i) => {
    if (h.stats.temperament > st.market[best].stats.temperament) best = i;
  });
  buyHorse(ctx, best);
  st.staff.push(createStaff(ctx, { name: 'Rosa Price', role: 'groom', skill: 3, wage: wageFor('groom', 3) }));
  ctx.bus.emit('staffChanged', undefined);
  st.funds = 40_000;
  st.log.length = 0;
  addLog(ctx, S.start.littleLog, 0);
  st.mode = 'little';
  // fresh album: first stickers (first horse, first helper) pop up shortly after play starts
  st.stickers = {};
  st.counters = {};
  st.today = {};
  ctx.bus.emit = emit;
  ctx.bus.emit('funds', st.funds);
}
