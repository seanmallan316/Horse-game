import { TILE } from '../core/constants';
import type { DecorKind, StructureKind, Vec2, VenueKind } from '../core/types';
import { S } from '../ui/strings';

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
  /** small decoration: 1 tile, no entrance or path needed */
  decor?: boolean;
  /** GLB prop used for decorations */
  model?: string;
  /** farm friends' homes: no path needed */
  friend?: boolean;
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

export const DEFS = {
  stable: {
    kind: 'stable',
    name: S.build.stable.name,
    short: S.build.stable.name,
    w: 4,
    d: 3,
    cost: 12_000,
    upkeep: 150,
    entrance: { lx: 1, lz: 3 },
    description: S.build.stable.desc,
  },
  arena: {
    kind: 'arena',
    name: S.build.arena.name,
    short: S.build.arena.name,
    w: 10,
    d: 6,
    cost: 18_000,
    upkeep: 120,
    entrance: { lx: 4, lz: 6 },
    description: S.build.arena.desc,
  },
  feedbarn: {
    kind: 'feedbarn',
    name: S.build.feedbarn.name,
    short: S.build.feedbarn.name,
    w: 4,
    d: 3,
    cost: 9_000,
    upkeep: 60,
    entrance: { lx: 1, lz: 3 },
    description: S.build.feedbarn.desc,
  },
  washbay: {
    kind: 'washbay',
    name: S.build.washbay.name,
    short: S.build.washbay.name,
    w: 3,
    d: 3,
    cost: 7_500,
    upkeep: 50,
    entrance: { lx: 1, lz: 3 },
    description: S.build.washbay.desc,
  },
  jumping: {
    kind: 'jumping',
    name: S.build.jumping.name,
    short: S.build.jumping.name,
    w: 12,
    d: 8,
    cost: 22_000,
    upkeep: 140,
    entrance: { lx: 5, lz: 8 },
    description: S.build.jumping.desc,
  },
  dressage: {
    kind: 'dressage',
    name: S.build.dressage.name,
    short: S.build.dressage.name,
    w: 12,
    d: 7,
    cost: 28_000,
    upkeep: 170,
    entrance: { lx: 5, lz: 7 },
    description: S.build.dressage.desc,
  },
  breeding: {
    kind: 'breeding',
    name: S.build.breeding.name,
    short: S.build.breeding.name,
    w: 5,
    d: 4,
    cost: 20_000,
    upkeep: 110,
    entrance: { lx: 2, lz: 4 },
    description: S.build.breeding.desc,
    minRating: 3,
  },
} as Record<StructureKind, StructureDef>;

const decor = (kind: DecorKind, cost: number, model: string): StructureDef => ({
  kind,
  name: S.build[kind].name,
  short: S.build[kind].name,
  w: 1,
  d: 1,
  cost,
  upkeep: 0,
  entrance: { lx: 0, lz: 1 },
  description: S.build[kind].desc,
  decor: true,
  model,
});
DEFS.paddock = {
  kind: 'paddock',
  name: S.build.paddock.name,
  short: S.build.paddock.name,
  w: 6,
  d: 6,
  cost: 2_500,
  upkeep: 20,
  entrance: { lx: 2, lz: 6 },
  description: S.build.paddock.desc,
};
const friend = (kind: 'coop' | 'goatpen' | 'hutch' | 'duckpond', w: number, d: number, cost: number): StructureDef => ({
  kind,
  name: S.build[kind].name,
  short: S.build[kind].name,
  w,
  d,
  cost,
  upkeep: 10,
  entrance: { lx: 0, lz: d },
  description: S.build[kind].desc,
  friend: true,
});
DEFS.coop = friend('coop', 2, 2, 1_500);
DEFS.goatpen = friend('goatpen', 3, 3, 2_200);
DEFS.hutch = friend('hutch', 2, 2, 1_200);
DEFS.duckpond = friend('duckpond', 3, 3, 1_800);
DEFS.bench = decor('bench', 200, 'bench');
DEFS.lamppost = decor('lamppost', 300, 'lamp_post');
DEFS.flowerbed = decor('flowerbed', 120, 'flowers');
DEFS.bunting = decor('bunting', 150, 'bunting');
DEFS.pumpkins = decor('pumpkins', 180, 'pumpkin_patch');
DEFS.trough = decor('trough', 250, 'water_trough');

export const BUILD_ORDER: StructureKind[] = ['stable', 'arena', 'paddock', 'feedbarn', 'washbay', 'jumping', 'dressage', 'breeding'];
export const DECOR_ORDER: DecorKind[] = ['flowerbed', 'bench', 'lamppost', 'bunting', 'pumpkins', 'trough'];
export const FRIEND_ORDER: StructureKind[] = ['coop', 'goatpen', 'hutch', 'duckpond'];
export const isDecor = (k: StructureKind): boolean => !!DEFS[k].decor;
/** Decorations and farm-friend homes need no door or path. */
export const needsPath = (k: StructureKind): boolean => !DEFS[k].decor && !DEFS[k].friend;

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
  if (kind === 'paddock') return { x: e.x, z: 4.3 };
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

/** Paddock interior half extent (metres). */
export const PADDOCK_HALF = 5.2;
/** where grazing horses may roam: keeps their heads ~1.3 m inside the rails */
export const PADDOCK_ROAM = 4.2;
export const PADDOCK_CAPACITY = 6;
