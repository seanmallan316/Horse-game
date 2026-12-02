import type { Ctx } from './context';
import { isWeekend } from '../sim/clock';

/** Sticker album definitions: id, kid-friendly name and how to earn it. */
export interface StickerDef {
  id: string;
  name: string;
  how: string;
  icon: string;
  bg: string;
}

export const STICKERS: StickerDef[] = [
  { id: 'first_horse', name: 'My First Horse', how: 'Buy your first horse', icon: 'horse', bg: '#ffd8a8' },
  { id: 'two_horses', name: 'Horse Friends', how: 'Have 2 horses', icon: 'heart', bg: '#ffc9dc' },
  { id: 'four_horses', name: 'Big Family', how: 'Have 4 horses', icon: 'stable', bg: '#ffe08a' },
  { id: 'first_train', name: 'First Lesson', how: 'Finish a training lesson', icon: 'bolt', bg: '#d9f1ff' },
  { id: 'first_jump', name: 'Hop!', how: 'Jump a fence', icon: 'hurdle', bg: '#c8f0b8' },
  { id: 'jump_10', name: 'Super Jumper', how: 'Jump 10 fences', icon: 'jumping', bg: '#b8e8ff' },
  { id: 'first_ribbon', name: 'First Ribbon', how: 'Come top 3 at a show', icon: 'medal', bg: '#e3d5ff' },
  { id: 'first_win', name: 'Champion!', how: 'Win a show', icon: 'trophy', bg: '#fff1a8' },
  { id: 'town_star', name: 'Town Star', how: 'Get a ribbon at a Town Show', icon: 'star', bg: '#ffd8a8' },
  { id: 'first_foal', name: 'Baby Horse!', how: 'A foal is born', icon: 'breeding', bg: '#ffd1e6' },
  { id: 'stars_2', name: 'Two Stars', how: 'Get a 2-star farm', icon: 'star', bg: '#fff1a8' },
  { id: 'stars_3', name: 'Three Stars', how: 'Get a 3-star farm', icon: 'star', bg: '#ffe08a' },
  { id: 'stars_4', name: 'Four Stars', how: 'Get a 4-star farm', icon: 'star', bg: '#ffc53d' },
  { id: 'rain_ride', name: 'Rainy Day Rider', how: 'Train in the rain', icon: 'rain', bg: '#cfe3f2' },
  { id: 'helper_1', name: 'First Helper', how: 'Hire a helper', icon: 'staff', bg: '#d8f5c8' },
  { id: 'helper_5', name: 'Dream Team', how: 'Have 5 helpers', icon: 'staff', bg: '#b6ec9c' },
  { id: 'clean_week', name: 'Sparkly Barn', how: 'Keep every bed clean for 7 days', icon: 'broom', bg: '#fff6cc' },
  { id: 'pet_10', name: 'Cuddle Buddy', how: 'Pet your horses 10 times', icon: 'heart', bg: '#ffd1dc' },
  { id: 'brush_5', name: 'Shiny Coat', how: 'Brush your horses 5 times', icon: 'sparkle', bg: '#e8f6ff' },
  { id: 'treats_10', name: 'Snack Time', how: 'Give 10 treats', icon: 'carrot', bg: '#ffe2c2' },
  { id: 'decor_10', name: 'Pretty Farm', how: 'Place 10 decorations', icon: 'flowerbed', bg: '#f1e2ff' },
  { id: 'night_owl', name: 'Night Owl', how: 'Watch the fireflies at night', icon: 'moon', bg: '#c9cff2' },
  { id: 'roly_poly', name: 'Roly Poly', how: 'See a horse roll in the field', icon: 'paddock', bg: '#d8f5c8' },
  { id: 'piggy_full', name: 'Full Piggy Bank', how: 'Have $100,000', icon: 'ledger', bg: '#ffd1e6' },
  { id: 'dress_up', name: 'Fashion Star', how: 'Dress up a horse', icon: 'hanger', bg: '#efe2ff' },
  { id: 'best_dressed', name: 'Best Dressed', how: 'Win Best Dressed at a show', icon: 'bow', bg: '#ffd8ec' },
  { id: 'photo_1', name: 'Say Cheese!', how: 'Take a photo of your farm', icon: 'camera', bg: '#d9f1ff' },
  { id: 'jobs_3', name: 'Busy Bee', how: 'Finish all 3 jobs in one day', icon: 'star', bg: '#fff1a8' },
  { id: 'friends', name: 'Best Friends', how: 'Two horses become best friends in the field', icon: 'heart', bg: '#ffd1e6' },
  { id: 'ride', name: 'Off We Go!', how: 'Go for a ride', icon: 'horse', bg: '#d9f1ff' },
  { id: 'lesson', name: 'Little Riders', how: 'Teach a riding lesson', icon: 'staff', bg: '#d8f5c8' },
  { id: 'grandma', name: 'Grandma\'s Star', how: 'Make Grandma Rose proud with a 3-star farm', icon: 'letter', bg: '#ffe3ee' },
  { id: 'trick', name: 'Clever Horse', how: 'Teach a horse a trick', icon: 'sparkle', bg: '#e8f6ff' },
  { id: 'talent', name: 'Star of the Show', how: 'Take part in a Talent show', icon: 'trophy', bg: '#fff1a8' },
  { id: 'chickens', name: 'Cluck Cluck', how: 'Build a chicken coop', icon: 'coop', bg: '#fff1a8' },
  { id: 'goats', name: 'Silly Goats', how: 'Build a goat pen', icon: 'goatpen', bg: '#e8f6ff' },
  { id: 'bunnies', name: 'Bunny Hop', how: 'Build a bunny hutch', icon: 'hutch', bg: '#ffe3ee' },
  { id: 'ducks', name: 'Quack Quack', how: 'Build a duck pond', icon: 'duckpond', bg: '#d9f1ff' },
  { id: 'rainbow', name: 'Over the Rainbow', how: 'See a rainbow after the rain', icon: 'rain', bg: '#e3d5ff' },
  { id: 'eggs_10', name: 'Egg Basket', how: 'Collect 10 eggs', icon: 'egg', bg: '#fff6cc' },
  { id: 'hearts_3', name: 'Good Friends', how: 'Give a horse 3 hearts', icon: 'heart', bg: '#ffd1dc' },
  { id: 'hearts_5', name: 'Best Buddy', how: 'Give a horse all 5 hearts', icon: 'heart', bg: '#ffb3c7' },
  { id: 'postcard_5', name: 'Postcard Fan', how: 'Make 5 postcards', icon: 'camera', bg: '#e8f6ff' },
  { id: 'unicorn', name: 'Magic Friend', how: 'A unicorn lives at your farm', icon: 'unicorn', bg: '#e6dcff' },
];

export function counters(ctx: Ctx): Record<string, number> {
  return (ctx.state.counters ??= {});
}

export function today(ctx: Ctx): Record<string, number> {
  return (ctx.state.today ??= {});
}

/** Count something that happened (lifetime and today) and check for new stickers. */
export function bump(ctx: Ctx, key: string, n = 1): void {
  const c = counters(ctx);
  c[key] = (c[key] ?? 0) + n;
  const t = today(ctx);
  t[key] = (t[key] ?? 0) + n;
  checkStickers(ctx);
}

export function award(ctx: Ctx, id: string): void {
  const st = (ctx.state.stickers ??= {});
  if (st[id] !== undefined) return;
  st[id] = Math.floor(ctx.state.minutes / 1440) + 1;
  ctx.bus.emit('sticker', id);
}

/** Check all sticker conditions (cheap; call on events and every few game minutes). */
export function checkStickers(ctx: Ctx): void {
  const s = ctx.state;
  const c = counters(ctx);
  const own = s.horses.filter((h) => !h.boarder).length;
  const has = (id: string, cond: boolean): void => {
    if (cond) award(ctx, id);
  };
  has('first_horse', own >= 1);
  has('two_horses', own >= 2);
  has('four_horses', own >= 4);
  has('first_train', (c.sessions ?? 0) >= 1);
  has('first_jump', (c.jumps ?? 0) >= 1);
  has('jump_10', (c.jumps ?? 0) >= 10);
  has('first_ribbon', s.trophies.length >= 1);
  has('first_win', s.trophies.some((t) => t.placing === 1));
  has('town_star', s.trophies.some((t) => t.tier !== 'local'));
  has('first_foal', (c.foals ?? 0) >= 1);
  has('stars_2', s.rating >= 2);
  has('stars_3', s.rating >= 3);
  has('stars_4', s.rating >= 4);
  has('rain_ride', (c.rainRides ?? 0) >= 1);
  has('helper_1', s.staff.length >= 1);
  has('helper_5', s.staff.length >= 5);
  has('clean_week', (c.cleanStreak ?? 0) >= 7);
  has('pet_10', (c.pets ?? 0) >= 10);
  has('brush_5', (c.brushes ?? 0) >= 5);
  has('treats_10', (c.treats ?? 0) >= 10);
  has('decor_10', s.structures.filter((x) => ['bench', 'lamppost', 'flowerbed', 'bunting', 'pumpkins', 'trough'].includes(x.kind)).length >= 10);
  has('night_owl', (c.nightOwl ?? 0) >= 1);
  has('roly_poly', (c.rolls ?? 0) >= 1);
  has('piggy_full', s.funds >= 100_000);
  has('dress_up', (c.dressups ?? 0) >= 1);
  has('photo_1', (c.photos ?? 0) >= 1);
  has('friends', (c.friends ?? 0) >= 1);
  has('trick', (c.tricks ?? 0) >= 1);
  has('chickens', s.structures.some((x) => x.kind === 'coop'));
  has('goats', s.structures.some((x) => x.kind === 'goatpen'));
  has('bunnies', s.structures.some((x) => x.kind === 'hutch'));
  has('ducks', s.structures.some((x) => x.kind === 'duckpond'));
  has('eggs_10', (c.eggs ?? 0) >= 10);
  has('rainbow', (c.rainbows ?? 0) >= 1);
  has('hearts_3', (c.hearts3 ?? 0) + (c.hearts5 ?? 0) >= 1);
  has('hearts_5', (c.hearts5 ?? 0) >= 1);
  has('postcard_5', (c.photos ?? 0) >= 5);
  has('talent', (c.talent ?? 0) >= 1);
  has('ride', (c.rides ?? 0) >= 1);
  has('lesson', (c.lessons ?? 0) >= 1);
  has('jobs_3', (c.allJobs ?? 0) >= 1);
  has('best_dressed', (c.bestDressed ?? 0) >= 1);
  has('unicorn', s.horses.some((h) => h.unicorn && !h.boarder));
  void isWeekend;
}

/** Midnight: update the clean-barn streak and start a fresh day log. */
export function newDayProgress(ctx: Ctx): void {
  const c = counters(ctx);
  const stalls = ctx.state.structures.flatMap((s) => s.clean ?? []);
  c.cleanStreak = stalls.length && stalls.every((v) => v >= 70) ? (c.cleanStreak ?? 0) + 1 : 0;
  ctx.state.today = {};
  checkStickers(ctx);
}
