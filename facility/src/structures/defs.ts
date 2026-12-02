import { TILE } from '../core/constants';
import type { StructureKind, Vec2, VenueKind } from '../core/types';

export interface StructureDef {
  kind: StructureKind;
  name: string;
  short: string;
  /** footprint width (local X) in tiles */
  w: number;
  /** footprint depth (local Z) in tiles; the front faces +Z */
  d: number;
  cost: number;
  upkeep: number;
  /** entrance cell in local tile coordinates (just outside the front edge) */
  entrance: { lx: number; lz: number };
  description: string;
  /** minimum facility rating (stars) required to build */
  minRating?: number;
}

export const STABLE_STALLS = 4;
/** Local stall positions in metres (horse body centre when resting). */
export const STALL_X = [-3, -1, 1, 3];
export const STALL_Z = -0.75;
/** Local Z of the walkway under the stable overhang. */
export const STABLE_WALK_Z = 1.9;

/** Breeding barn: two large foaling boxes. */
export const FOAL_STALL_X = [-2.6, 2.6];
export const FOAL_STALL_Z = -1.6;
export const BREED_WALK_Z = 1.6;

/** Arena interior half extents in metres (inside the fence). */
export const ARENA_HALF_X = 9.4;
export const ARENA_HALF_Z = 5.4;

export const DEFS: Record<StructureKind, StructureDef> = {
  stable: {
    kind: 'stable',
    name: 'Stables',
    short: 'Stables',
    w: 4,
    d: 3,
    cost: 12_000,
    upkeep: 150,
    entrance: { lx: 1, lz: 3 },
    description: 'Shedrow barn with 4 box stalls. Houses up to 4 horses.',
  },
  arena: {
    kind: 'arena',
    name: 'Riding Arena',
    short: 'Arena',
    w: 10,
    d: 6,
    cost: 18_000,
    upkeep: 120,
    entrance: { lx: 4, lz: 6 },
    description: 'Outdoor sand arena for lunging and schooling. All-round training.',
  },
  feedbarn: {
    kind: 'feedbarn',
    name: 'Feed & Tack Barn',
    short: 'Feed Barn',
    w: 4,
    d: 3,
    cost: 9_000,
    upkeep: 60,
    entrance: { lx: 1, lz: 3 },
    description: 'Stores hay, feed and tack. Cuts daily feed costs by 15%; grooms fetch supplies here.',
  },
  washbay: {
    kind: 'washbay',
    name: 'Wash Stall & Grooming Bay',
    short: 'Wash Bay',
    w: 3,
    d: 3,
    cost: 7_500,
    upkeep: 50,
    entrance: { lx: 1, lz: 3 },
    description: 'Horses visit after training to be washed down: faster Energy and Morale recovery.',
  },
  jumping: {
    kind: 'jumping',
    name: 'Show Jumping Course',
    short: 'Jump Course',
    w: 12,
    d: 8,
    cost: 22_000,
    upkeep: 140,
    entrance: { lx: 5, lz: 8 },
    description: 'Grass course of oxers and verticals. Trains Agility and Speed. Outdoor.',
  },
  dressage: {
    kind: 'dressage',
    name: 'Covered Dressage Arena',
    short: 'Dressage',
    w: 12,
    d: 7,
    cost: 28_000,
    upkeep: 170,
    entrance: { lx: 5, lz: 7 },
    description: 'Roofed, open-sided arena. Trains Temperament and Stamina in any weather.',
  },
  breeding: {
    kind: 'breeding',
    name: 'Breeding Barn',
    short: 'Breeding',
    w: 5,
    d: 4,
    cost: 20_000,
    upkeep: 110,
    entrance: { lx: 2, lz: 4 },
    description: 'Two foaling boxes. Pair mares and stallions to breed foals.',
    minRating: 3,
  },
};

export const BUILD_ORDER: StructureKind[] = ['stable', 'arena', 'feedbarn', 'washbay', 'jumping', 'dressage', 'breeding'];

export const VENUES: VenueKind[] = ['arena', 'jumping', 'dressage'];
export const isVenue = (k: StructureKind): k is VenueKind => k === 'arena' || k === 'jumping' || k === 'dressage';
export const isHousing = (k: StructureKind): boolean => k === 'stable' || k === 'breeding';

/** Interior half extents of training venues. */
export const VENUE_HALF: Record<VenueKind, { x: number; z: number }> = {
  arena: { x: ARENA_HALF_X, z: ARENA_HALF_Z },
  jumping: { x: 11.4, z: 7.4 },
  dressage: { x: 11.0, z: 6.0 },
};

/** Entrance in local metres (centre of the entrance tile, outside the front edge). */
export function entranceLocal(kind: StructureKind): Vec2 {
  const d = DEFS[kind];
  return { x: (d.entrance.lx + 0.5 - d.w / 2) * TILE, z: (d.entrance.lz + 0.5 - d.d / 2) * TILE };
}

/** A point just inside the building/venue, in line with the entrance. */
export function insideLocal(kind: StructureKind): Vec2 {
  const e = entranceLocal(kind);
  if (kind === 'stable') return { x: e.x, z: STABLE_WALK_Z };
  if (kind === 'breeding') return { x: e.x, z: BREED_WALK_Z };
  if (isVenue(kind)) return { x: e.x, z: VENUE_HALF[kind].z - 1.6 };
  return { x: e.x, z: (DEFS[kind].d * TILE) / 2 - 1.3 };
}

/** Housing stall layout. */
export function stallLayout(kind: StructureKind): { x: number[]; z: number; walkZ: number } | null {
  if (kind === 'stable') return { x: STALL_X, z: STALL_Z, walkZ: STABLE_WALK_Z };
  if (kind === 'breeding') return { x: FOAL_STALL_X, z: FOAL_STALL_Z, walkZ: BREED_WALK_Z };
  return null;
}

export const WASH_SPOTS: Vec2[] = [
  { x: -1.3, z: -0.4 },
  { x: 1.3, z: -0.4 },
];
