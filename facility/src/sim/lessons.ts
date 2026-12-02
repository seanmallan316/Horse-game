import type { Ctx } from '../core/context';
import { changeFunds, fmtMoney, setReputation } from '../core/actions';
import { bump } from '../core/progress';
import { clamp } from '../core/rng';
import type { Horse, VenuePref } from '../core/types';
import { startTraining } from '../horses/horseAI';
import { typeOf } from '../horses/breeds';
import { S } from '../ui/strings';
import { dayOf, isWeekend } from './clock';

export const LESSON_FEE = 180;
/** game minutes the little riders take to walk in (and out again) */
export const WALK_MINUTES = 45;

function calmHorse(ctx: Ctx): Horse | undefined {
  return ctx.state.horses
    .filter((h) => !h.boarder && h.growDays <= 0 && h.injuryDays <= 0 && h.task === 'resting' && h.energy >= 50 && h.stats.temperament >= 50 && !h.retired)
    // ponies are the best lesson horses
    .sort((a, b) => b.stats.temperament + (typeOf(b) === 'pony' ? 25 : 0) - (a.stats.temperament + (typeOf(a) === 'pony' ? 25 : 0)))[0];
}

/**
 * Riding lessons: on weekday mornings little visitors walk in from the road, a calm horse goes to
 * the riding ring and is lunged with a child on board (the trainer holds the line), then the
 * children pay, wave goodbye and walk home. Runs from the simulation with sim time.
 */
export function updateLessons(ctx: Ctx, prevHour: number, hour: number): void {
  const st = ctx.state;
  const day = dayOf(st.minutes);
  const L = st.lesson;
  if (!L) {
    if (prevHour < 9.5 && hour >= 9.5 && !isWeekend(st.minutes) && st.lessonDay !== day && st.structures.some((s) => s.kind === 'arena')) {
      st.lessonDay = day;
      const h = calmHorse(ctx);
      if (!h) {
        if (st.horses.length) ctx.bus.emit('toast', { text: S.lessons.sorry, kind: 'info' });
        return;
      }
      st.lesson = { day, horseId: h.id, kids: st.rating >= 2 ? 2 : 1, phase: 'arrive', since: st.minutes, prevPref: h.venuePref };
      ctx.bus.emit('toast', { text: S.lessons.arrive, kind: 'good' });
      ctx.bus.emit('sfx', { name: 'kids_laugh' });
    }
    return;
  }
  const h = st.horses.find((x) => x.id === L.horseId);
  const elapsed = st.minutes - L.since;
  if (L.phase === 'arrive' && elapsed >= WALK_MINUTES) {
    L.phase = 'ride';
    L.since = st.minutes;
    if (h && h.task === 'resting') {
      h.venuePref = 'arena';
      h.lesson = true;
      if (!startTraining(ctx, h, false)) {
        h.lesson = false;
        h.venuePref = L.prevPref as VenuePref;
        L.phase = 'leave';
      }
    } else L.phase = 'leave';
  } else if (L.phase === 'ride' && (!h || elapsed > 200 || (h.task !== 'toArena' && h.task !== 'training'))) {
    // lesson over: pay up, a happier farm
    const fee = LESSON_FEE * L.kids;
    changeFunds(ctx, fee, `Riding lesson (${L.kids === 1 ? '1 child' : `${L.kids} children`})`);
    setReputation(ctx, st.reputation + 1);
    if (h) {
      h.lesson = false;
      h.venuePref = L.prevPref as VenuePref;
      h.morale = clamp(h.morale + 6, 0, 100);
    }
    bump(ctx, 'lessons');
    ctx.bus.emit('toast', { text: S.lessons.done(fmtMoney(fee)), kind: 'money' });
    ctx.bus.emit('sfx', { name: 'coin' });
    ctx.bus.emit('sfx', { name: 'kids_laugh' });
    L.phase = 'leave';
    L.since = st.minutes;
  } else if (L.phase === 'leave' && elapsed >= WALK_MINUTES) {
    st.lesson = null;
  }
}
