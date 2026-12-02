import type { Ctx } from '../core/context';
import { clamp } from '../core/rng';
import type { StructureKind } from '../core/types';
import { dayOf } from './clock';
import { DEFS } from '../structures/defs';

export interface RatingBreakdown {
  cleanliness: number;
  care: number;
  wins: number;
  staff: number;
  facilities: number;
  score: number;
  stars: number;
}

export const RATING_WEIGHTS = { cleanliness: 0.25, care: 0.2, wins: 0.25, staff: 0.2, facilities: 0.1 };
const TIER_POINTS = { local: 1, regional: 2.2, national: 4 };
const PLACE_POINTS = [3, 2, 1];

/** Live facility rating from cleanliness, care, competition record, staff coverage and amenities. */
export function computeRating(ctx: Ctx): RatingBreakdown {
  const st = ctx.state;
  let cleanSum = 0;
  let cleanN = 0;
  for (const s of st.structures) {
    if (!s.clean) continue;
    for (const c of s.clean) {
      cleanSum += c;
      cleanN++;
    }
  }
  const cleanliness = cleanN ? cleanSum / cleanN / 100 : 0;

  const horses = st.horses;
  const care = horses.length
    ? horses.reduce((a, h) => a + ((100 - h.hunger) * 0.35 + h.morale * 0.45 + (100 - h.fatigue) * 0.2) / 100, 0) / horses.length
    : 0.4;

  const today = dayOf(st.minutes);
  let pts = 0;
  for (const t of st.trophies) {
    if (today - t.day > 28) continue;
    pts += (PLACE_POINTS[t.placing - 1] ?? 0) * TIER_POINTS[t.tier];
  }
  const wins = clamp(st.reputation / 70 + pts / 30, 0, 1);

  const stalls = st.structures.reduce((a, s) => a + (s.clean?.length ?? 0), 0);
  const grooms = st.staff.filter((s) => s.role === 'groom');
  const groomCover = stalls ? clamp(grooms.reduce((a, g) => a + 3 + g.skill, 0) / stalls, 0, 1) : grooms.length ? 1 : 0;
  const trainer = st.staff.some((s) => s.role === 'trainer') ? 1 : 0;
  const vet = st.staff.some((s) => s.role === 'vet') ? 1 : 0;
  const staff = groomCover * 0.5 + trainer * 0.25 + vet * 0.25;

  const kinds: StructureKind[] = ['stable', 'arena', 'paddock', 'feedbarn', 'washbay', 'jumping', 'dressage', 'breeding'];
  const decorCount = st.structures.filter((s) => DEFS[s.kind].decor).length;
  const friendKinds = new Set(st.structures.filter((s) => DEFS[s.kind].friend).map((s) => s.kind)).size;
  const facilities = clamp(kinds.filter((k) => st.structures.some((s) => s.kind === k)).length / kinds.length + Math.min(0.3, decorCount * 0.03) + friendKinds * 0.04, 0, 1);

  const W = RATING_WEIGHTS;
  const score = cleanliness * W.cleanliness + care * W.care + wins * W.wins + staff * W.staff + facilities * W.facilities;
  return { cleanliness, care, wins, staff, facilities, score, stars: clamp(1 + score * 4.4, 1, 5) };
}

/** Smoothly move the stored rating towards the live value. */
export function updateRating(ctx: Ctx, simMin: number): void {
  const target = computeRating(ctx).stars;
  ctx.state.rating += (target - ctx.state.rating) * Math.min(1, simMin / 240);
}
