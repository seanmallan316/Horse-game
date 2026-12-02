import type { HorseStats, HorseType } from '../core/types';

export const HORSE_TYPES: HorseType[] = ['riding', 'pony', 'draft', 'arabian'];

/** Body proportions applied to the shared horse rig at runtime. */
export interface Proportions {
  /** overall size */
  size: number;
  /** leg length (upper leg bones) */
  legs: number;
  /** body / chest width */
  width: number;
  /** tail lifted (radians) */
  tail: number;
  /** feathery hoof tufts */
  feathers: boolean;
  /** extra fluffy mane */
  fluffy: boolean;
}

export const PROPORTIONS: Record<HorseType, Proportions> = {
  riding: { size: 1, legs: 1, width: 1, tail: 0, feathers: false, fluffy: false },
  pony: { size: 0.8, legs: 0.86, width: 1.1, tail: 0, feathers: false, fluffy: true },
  draft: { size: 1.1, legs: 0.97, width: 1.3, tail: 0, feathers: true, fluffy: false },
  arabian: { size: 0.98, legs: 1.06, width: 0.86, tail: 0.55, feathers: false, fluffy: false },
};

/** Breed names that belong to each body type. */
export const TYPE_BREEDS: Record<HorseType, string[]> = {
  riding: ['Hanoverian', 'Thoroughbred', 'Quarter Horse', 'Irish Sport Horse', 'Morgan', 'Warmblood', 'Trakehner', 'Oldenburg'],
  pony: ['Welsh Pony', 'Shetland Pony', 'Connemara Pony', 'New Forest Pony'],
  draft: ['Shire', 'Clydesdale', 'Percheron'],
  arabian: ['Arabian'],
};

/** Body type of a horse; older saves work it out from the breed name. */
export function typeOf(h: { type?: HorseType; breed?: string }): HorseType {
  if (h.type) return h.type;
  const b = (h.breed ?? '').toLowerCase();
  if (/pony|shetland|connemara|welsh/.test(b)) return 'pony';
  if (/shire|clydesdale|percheron|draft|draught/.test(b)) return 'draft';
  if (/arab/.test(b)) return 'arabian';
  return 'riding';
}

/** Stat nudges per type (added to the rolled stats, then clamped by the caller). */
export const TYPE_STATS: Record<HorseType, HorseStats> = {
  riding: { stamina: 0, speed: 0, agility: 0, temperament: 0 },
  pony: { stamina: 2, speed: -10, agility: 2, temperament: 14 },
  draft: { stamina: 12, speed: -12, agility: -10, temperament: 10 },
  arabian: { stamina: 8, speed: 12, agility: 4, temperament: -10 },
};

/** Price multiplier: ponies are cheaper, Arabians cost a bit more. */
export const TYPE_PRICE: Record<HorseType, number> = { riding: 1, pony: 0.7, draft: 0.9, arabian: 1.2 };

/** Foal's body type: like a parent (pony x draft, which would be odd, makes a riding horse). */
export function foalType(a: HorseType, b: HorseType, r: number): HorseType {
  if (a === b) return a;
  if ((a === 'pony' && b === 'draft') || (a === 'draft' && b === 'pony')) return 'riding';
  return r < 0.5 ? a : b;
}
