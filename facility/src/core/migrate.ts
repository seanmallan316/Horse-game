import type { GameState, Horse, HorseSpec } from './types';
import { STATE_VERSION } from './state';
import { mulberry32 } from './rng';
import { colorFromHex, genotypeFor, phenotype } from '../breeding/genetics';
import { staffCandidates } from '../staff/staffData';
import { isHousing, stallLayout } from '../structures/defs';

/** Fill genetics/sex for specs created before v3. */
export function upgradeSpec(h: HorseSpec, rand: () => number, i: number): void {
  if (!h.genes) {
    h.genes = genotypeFor(colorFromHex(h.coat), rand);
    if (phenotype(h.genes).pattern === 'dapple') h.pattern = 'dapple';
  }
  h.pattern ??= 'solid';
  h.star ??= false;
  h.sex ??= i % 2 === 0 ? 'mare' : 'stallion';
}

/**
 * Upgrade older saves in place. v2 -> v3 adds staff, weather, rating, trophies, breeding
 * and per-horse care fields. Unknown/corrupt saves return null.
 */
export function migrate(raw: unknown): GameState | null {
  const s = raw as GameState & { version: number };
  if (!s || typeof s !== 'object' || !Array.isArray(s.structures) || !Array.isArray(s.horses)) return null;
  if (s.version > STATE_VERSION || s.version < 2) return null;
  const rand = mulberry32((s.seed ?? 1) ^ 0x1234567);
  if (s.version < 3) {
    s.rating ??= 1;
    s.staff ??= [];
    s.staffMarket ??= staffCandidates(rand, 0);
    s.staffWeek ??= Math.floor(s.minutes / 1440 / 7);
    s.trophies ??= [];
    s.pregnancies ??= [];
    s.weather ??= { kind: 'clear', auto: false, until: 0, cloud: 0, rain: 0, wetness: 0 };
    s.pastureHealth ??= 70;
    s.market.forEach((m, i) => upgradeSpec(m, rand, i));
    s.horses.forEach((h: Horse, i) => {
      upgradeSpec(h, rand, i);
      h.fatigue ??= 0;
      h.injuryDays ??= 0;
      h.retired ??= false;
      h.boarder ??= null;
      h.growDays ??= 0;
      h.potential ??= null;
      h.venuePref ??= 'auto';
      h.washId ??= 0;
      h.washMinutes ??= 0;
      h.advanced ??= false;
      h.jumpT ??= 0;
      // horses mid-journey: v2 routes remain valid, keep them
    });
    s.version = 3;
  }
  for (const st of s.structures) {
    const lay = isHousing(st.kind) ? stallLayout(st.kind) : null;
    if (lay && (!st.clean || st.clean.length !== lay.x.length)) st.clean = lay.x.map(() => 100);
  }
  return s;
}
