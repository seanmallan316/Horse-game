import { GAME_MIN_PER_SEC, TRAINING_HOURS } from '../core/constants';
import type { Ctx } from '../core/context';
import { clamp, mulberry32 } from '../core/rng';
import { saveGame } from '../core/save';
import { maybeTurnOut, startTraining, updateHorse } from '../horses/horseAI';
import { isFullMoon, randomHorse, unicornSpec } from '../horses/horseData';
import { announceUnlocks } from '../horses/wardrobe';
import { traitOf, updateFriendships } from '../horses/personality';
import { updateLessons } from './lessons';
import { seasonOf } from '../world/seasons';
import { dailyBreeding } from '../breeding/breeding';
import { updateStaff } from '../staff/staffAI';
import { staffCandidates } from '../staff/staffData';
import { updateWeather } from '../weather/weather';
import { dailyBoarding } from './boarding';
import { dayOf, hourOf, weekOf, weekdayOf } from './clock';
import { runDailyEconomy } from './economy';
import { updateRating } from './rating';
import { separate } from './separation';
import { changeFunds } from '../core/actions';
import { S } from '../ui/strings';
import { bump, checkStickers, newDayProgress } from '../core/progress';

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

    updateWeather(ctx, simMin);
    const pasture = (st.pastureHealth - 50) / 50;
    for (const h of st.horses) {
      const happyBefore = h.morale;
      updateHorse(ctx, h, simSec, simMin);
      const trait = traitOf(h);
      if (trait === 'greedy') h.hunger = clamp(h.hunger + 0.012 * simMin, 0, 100);
      if (trait === 'sleepy' && h.task === 'resting') h.energy = clamp(h.energy + 0.02 * simMin, 0, 100);
      maybeTurnOut(ctx, h, simMin);
      // good pasture turnout lifts spirits, parched paddocks wear them down
      h.morale = clamp(h.morale + pasture * 0.004 * simMin, 0, 100);
      // a happy little nicker when a horse gets really happy
      if (happyBefore < 80 && h.morale >= 80 && (h.nickerAt ?? -1e9) < st.minutes - 240) {
        h.nickerAt = st.minutes;
        ctx.bus.emit('sfx', { name: 'nicker', x: h.x, z: h.z });
        ctx.bus.emit('hearts', h.id);
      }
    }
    for (const s of st.staff) updateStaff(ctx, s, simSec, simMin);
    updateFriendships(ctx, simMin);
    updateLessons(ctx, prevHour, hour);
    separate(ctx, simSec);

    // stall cleanliness decays (faster with a horse in it) and dirty stalls hurt morale
    for (const s of st.structures) {
      if (!s.clean) continue;
      for (let k = 0; k < s.clean.length; k++) {
        const h = st.horses.find((x) => x.stableId === s.id && x.stall === k);
        const occupied = h && h.task === 'resting';
        s.clean[k] = clamp(s.clean[k] - (occupied ? 0.045 : h ? 0.012 : 0.004) * simMin, 0, 100);
        if (occupied && s.clean[k] < 40) h.morale = clamp(h.morale - 0.025 * simMin, 0, 100);
      }
    }

    // owner's basic feeding round at 06:00 and 17:00 (grooms do much more)
    const feedSlot = day * 10 + (hour >= 17 ? 2 : hour >= 6 ? 1 : 0);
    if (feedSlot !== this.lastFeedSlot) {
      if (this.lastFeedSlot !== -1 && feedSlot % 10 !== 0) {
        for (const h of st.horses) h.hunger = clamp(h.hunger - 25, 0, 100);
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
          if (h.energy >= 35 && h.fatigue < 75 && startTraining(ctx, h, false)) any = true;
        }
        if (any) ctx.bus.emit('toast', { text: S.toast.trainTime, kind: 'info' });
      }
    }
    // morning business: boarders, births, healing
    // the hens lay their eggs in the morning; farm friends cheer everyone up a little
    if (prevHour < 7 && hour >= 7) {
      let laid = 0;
      for (const s of st.structures) {
        if (s.kind !== 'coop') continue;
        const before = s.eggs ?? 0;
        s.eggs = Math.min(8, before + 3);
        laid += s.eggs - before;
      }
      if (laid) ctx.bus.emit('toast', { text: S.friends.eggs(laid), kind: 'good' });
      const kinds = new Set(st.structures.filter((s) => s.kind === 'coop' || s.kind === 'goatpen' || s.kind === 'hutch' || s.kind === 'duckpond').map((s) => s.kind)).size;
      if (kinds) for (const h of st.horses) h.morale = clamp(h.morale + kinds, 0, 100);
    }
    if (prevHour < 9 && hour >= 9) {
      dailyBoarding(ctx);
      dailyBreeding(ctx);
    }

    updateRating(ctx, simMin);
    if (Math.floor(st.minutes / 30) !== Math.floor((st.minutes - simMin) / 30)) {
      checkStickers(ctx);
      announceUnlocks(ctx);
    }
    // full moon: a sparkly visitor comes to the Horse Shop in the evening
    if (isFullMoon(day)) {
      if (prevHour < 19 && hour >= 19) ctx.bus.emit('toast', { text: S.unicorn.fullMoon, kind: 'good' });
      if (prevHour < 20.5 && hour >= 20.5) this.offerUnicorn(day);
    }
    if (hour >= 21.5 && st.weather.rain < 0.3 && !(st.counters?.nightOwl)) bump(ctx, 'nightOwl');
    // one-time helping hand if money gets low early on
    if (!st.giftGiven && st.funds < 3000 && day <= 30 && !st.gameOver) {
      st.giftGiven = true;
      changeFunds(ctx, 10_000, S.toast.gift);
      ctx.bus.emit('toast', { text: S.toast.gift, kind: 'money' });
      ctx.bus.emit('sfx', { name: 'coin' });
    }
    if (day !== prevDay) this.onNewDay(day);
  }

  private offerUnicorn(day: number): void {
    const st = this.ctx.state;
    this.ctx.bus.emit('fullMoon', undefined);
    if (st.market.some((h) => h.unicorn)) return;
    st.market.push(unicornSpec(mulberry32(st.seed + day * 31337)));
    this.ctx.bus.emit('marketChanged', undefined);
    this.ctx.bus.emit('toast', { text: S.unicorn.visit, kind: 'good' });
    this.ctx.bus.emit('sfx', { name: 'star' });
  }

  private onNewDay(day: number): void {
    const ctx = this.ctx;
    const st = ctx.state;
    runDailyEconomy(ctx);
    for (const h of st.horses) if (h.injuryDays > 0) h.injuryDays = Math.max(0, h.injuryDays - 1);
    const wd = weekdayOf(st.minutes);
    if (wd === 5) ctx.bus.emit('toast', { text: S.toast.weekend, kind: 'good' });
    const week = weekOf(st.minutes);
    if (week !== st.marketWeek) {
      st.marketWeek = week;
      const rand = mulberry32(st.seed + week * 7919);
      st.market = [0, 1, 2].map(() => randomHorse(rand, st.reputation));
      // a 3-star farm sometimes gets a unicorn in the shop
      if (st.rating >= 3 && rand() < 0.5) st.market.push(unicornSpec(rand));
      ctx.bus.emit('marketChanged', undefined);
      ctx.bus.emit('toast', { text: S.toast.newHorses, kind: 'info' });
    }
    if (week !== st.staffWeek) {
      st.staffWeek = week;
      st.staffMarket = staffCandidates(mulberry32(st.seed + week * 104729), week);
      ctx.bus.emit('staffChanged', undefined);
    }
    const season = seasonOf(st.minutes);
    if (season !== seasonOf(st.minutes - 1440)) ctx.bus.emit('toast', { text: S.seasons.arrived[season], kind: 'good' });
    newDayProgress(ctx);
    ctx.bus.emit('newDay', day);
    saveGame(st);
  }
}
