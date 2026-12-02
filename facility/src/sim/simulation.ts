import { GAME_MIN_PER_SEC, TRAINING_HOURS } from '../core/constants';
import type { Ctx } from '../core/context';
import { clamp, mulberry32 } from '../core/rng';
import { saveGame } from '../core/save';
import { startTraining, updateHorse } from '../horses/horseAI';
import { randomHorse } from '../horses/horseData';
import { dayOf, hourOf, weekOf, weekdayOf } from './clock';
import { runDailyEconomy } from './economy';

/**
 * Drives all logic systems with sim-time dt. Rendering never mutates state;
 * everything that changes the game happens here or in actions.ts.
 */
export class Simulation {
  private lastFeedSlot = -1;

  constructor(private ctx: Ctx) {}

  /** realDt in seconds; already clamped by the caller. */
  update(realDt: number): void {
    const st = this.ctx.state;
    if (st.gameOver || st.speed === 0) return;
    // sub-step so large frame times at 3x stay stable
    const total = realDt * st.speed;
    const steps = Math.max(1, Math.ceil(total / 0.1));
    const simSec = total / steps;
    for (let i = 0; i < steps; i++) this.step(simSec);
  }

  private step(simSec: number): void {
    const ctx = this.ctx;
    const st = ctx.state;
    const simMin = simSec * GAME_MIN_PER_SEC;
    const prevDay = dayOf(st.minutes);
    const prevHour = hourOf(st.minutes);
    st.minutes += simMin;
    const day = dayOf(st.minutes);
    const hour = hourOf(st.minutes);

    for (const h of st.horses) updateHorse(ctx, h, simSec, simMin);

    // grooms feed at 06:00 and 17:00
    const feedSlot = day * 10 + (hour >= 17 ? 2 : hour >= 6 ? 1 : 0);
    if (feedSlot !== this.lastFeedSlot) {
      if (this.lastFeedSlot !== -1 && feedSlot % 10 !== 0) {
        for (const h of st.horses) h.hunger = clamp(h.hunger - 38, 0, 100);
      }
      this.lastFeedSlot = feedSlot;
    }

    // scheduled training
    for (let k = 0; k < TRAINING_HOURS.length; k++) {
      const th = TRAINING_HOURS[k];
      if ((prevHour < th && hour >= th) || (prevDay !== day && hour >= th)) {
        const slot = day * 10 + k;
        let any = false;
        for (const h of st.horses) {
          if (!h.scheduled || h.lastTrainSlot === slot) continue;
          h.lastTrainSlot = slot;
          if (h.energy >= 35 && startTraining(ctx, h, false)) any = true;
        }
        if (any) ctx.bus.emit('toast', { text: 'Scheduled training is starting.', kind: 'info' });
      }
    }

    if (day !== prevDay) this.onNewDay(day);
  }

  private onNewDay(day: number): void {
    const ctx = this.ctx;
    runDailyEconomy(ctx);
    const wd = weekdayOf(ctx.state.minutes);
    if (wd === 5) ctx.bus.emit('toast', { text: 'Weekend show day! Enter your horses in the Shows panel.', kind: 'good' });
    const week = weekOf(ctx.state.minutes);
    if (week !== ctx.state.marketWeek) {
      ctx.state.marketWeek = week;
      const rand = mulberry32(ctx.state.seed + week * 7919);
      ctx.state.market = [0, 1, 2].map(() => randomHorse(rand, ctx.state.reputation));
      ctx.bus.emit('marketChanged', undefined);
      ctx.bus.emit('toast', { text: 'New horses are available at the sales yard.', kind: 'info' });
    }
    ctx.bus.emit('newDay', day);
    saveGame(ctx.state);
  }
}
