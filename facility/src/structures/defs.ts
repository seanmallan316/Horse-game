import type { StructureKind } from '../core/types';

export interface StructureDef {
  kind: StructureKind;
  name: string;
  /** footprint width (local X) in tiles */
  w: number;
  /** footprint depth (local Z) in tiles; the front faces +Z */
  d: number;
  cost: number;
  upkeep: number;
  /** entrance cell in local tile coordinates (just outside the front edge) */
  entrance: { lx: number; lz: number };
  description: string;
}

export const STABLE_STALLS = 4;
/** Local stall positions in metres (horse body centre when resting). */
export const STALL_X = [-3, -1, 1, 3];
export const STALL_Z = -0.75;
/** Local Z of the walkway under the stable overhang. */
export const STABLE_WALK_Z = 1.9;

/** Arena interior half extents in metres (inside the fence). */
export const ARENA_HALF_X = 9.4;
export const ARENA_HALF_Z = 5.4;

export const DEFS: Record<StructureKind, StructureDef> = {
  stable: {
    kind: 'stable',
    name: 'Stables',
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
    w: 10,
    d: 6,
    cost: 18_000,
    upkeep: 120,
    entrance: { lx: 4, lz: 6 },
    description: 'Outdoor sand arena with post-and-rail fence for lunging and schooling.',
  },
};
