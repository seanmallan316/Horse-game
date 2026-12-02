import { GRID, TILE } from '../core/constants';
import type { GameState, Rot, Structure, StructureKind, Vec2 } from '../core/types';
import { DEFS, needsPath } from '../structures/defs';
import { S } from '../ui/strings';

export interface Cell {
  gx: number;
  gz: number;
}

export const idx = (gx: number, gz: number): number => gz * GRID + gx;
export const cellOf = (i: number): Cell => ({ gx: i % GRID, gz: Math.floor(i / GRID) });
export const inBounds = (gx: number, gz: number): boolean => gx >= 0 && gz >= 0 && gx < GRID && gz < GRID;

export function worldToGrid(x: number, z: number): Cell {
  return { gx: Math.floor(x / TILE + GRID / 2), gz: Math.floor(z / TILE + GRID / 2) };
}

/** World position of the centre of a tile. */
export function gridToWorld(gx: number, gz: number): Vec2 {
  return { x: (gx + 0.5 - GRID / 2) * TILE, z: (gz + 0.5 - GRID / 2) * TILE };
}

export function footprintSize(kind: StructureKind, rot: Rot): { W: number; D: number } {
  const d = DEFS[kind];
  return rot % 2 === 1 ? { W: d.d, D: d.w } : { W: d.w, D: d.d };
}

/** Rotate a local cell into rotated-footprint cell coordinates (relative to the min corner). */
export function rotateCell(lx: number, lz: number, w: number, d: number, rot: Rot): Cell {
  let x = lx + 0.5 - w / 2;
  let z = lz + 0.5 - d / 2;
  for (let i = 0; i < rot; i++) {
    const nx = z;
    const nz = -x;
    x = nx;
    z = nz;
  }
  const W = rot % 2 === 1 ? d : w;
  const D = rot % 2 === 1 ? w : d;
  return { gx: Math.round(x + W / 2 - 0.5), gz: Math.round(z + D / 2 - 0.5) };
}

export function footprintCells(kind: StructureKind, gx: number, gz: number, rot: Rot): Cell[] {
  const { W, D } = footprintSize(kind, rot);
  const out: Cell[] = [];
  for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) out.push({ gx: gx + x, gz: gz + z });
  return out;
}

export function entranceCellFor(kind: StructureKind, gx: number, gz: number, rot: Rot): Cell {
  const def = DEFS[kind];
  const c = rotateCell(def.entrance.lx, def.entrance.lz, def.w, def.d, rot);
  return { gx: gx + c.gx, gz: gz + c.gz };
}

export function entranceCell(s: Structure): Cell {
  return entranceCellFor(s.kind, s.gx, s.gz, s.rot);
}

/** World-space centre of a (possibly rotated) footprint. */
export function footprintCenter(kind: StructureKind, gx: number, gz: number, rot: Rot): Vec2 {
  const { W, D } = footprintSize(kind, rot);
  return { x: (gx + W / 2 - GRID / 2) * TILE, z: (gz + D / 2 - GRID / 2) * TILE };
}

/** Map a local metre offset (front = +Z) of a structure to world space. */
export function localToWorld(s: Structure, lx: number, lz: number): Vec2 {
  const c = footprintCenter(s.kind, s.gx, s.gz, s.rot);
  const a = (s.rot * Math.PI) / 2;
  const cs = Math.cos(a);
  const sn = Math.sin(a);
  return { x: c.x + lx * cs + lz * sn, z: c.z - lx * sn + lz * cs };
}

export function rotY(rot: Rot): number {
  return (rot * Math.PI) / 2;
}

/**
 * Derived spatial index: occupancy (structure ids) and path tiles.
 * Rebuilt from GameState whenever structures/paths change.
 */
export class GridIndex {
  readonly occ = new Int32Array(GRID * GRID);
  readonly path = new Uint8Array(GRID * GRID);
  /** tiles that are the entrance of some building (value = structure id) */
  readonly entrances = new Int32Array(GRID * GRID);

  rebuild(state: GameState): void {
    this.occ.fill(0);
    this.path.fill(0);
    this.entrances.fill(0);
    for (const s of state.structures) {
      for (const c of footprintCells(s.kind, s.gx, s.gz, s.rot)) this.occ[idx(c.gx, c.gz)] = s.id;
      if (!needsPath(s.kind)) continue;
      const e = entranceCell(s);
      if (inBounds(e.gx, e.gz)) this.entrances[idx(e.gx, e.gz)] = s.id;
    }
    for (const i of state.paths) this.path[i] = 1;
  }

  isPath(gx: number, gz: number): boolean {
    return inBounds(gx, gz) && this.path[idx(gx, gz)] === 1;
  }

  structureAt(gx: number, gz: number): number {
    return inBounds(gx, gz) ? this.occ[idx(gx, gz)] : 0;
  }

  /** Returns null if placement is valid, otherwise a human readable reason. */
  placementBlocker(kind: StructureKind, gx: number, gz: number, rot: Rot): string | null {
    for (const c of footprintCells(kind, gx, gz, rot)) {
      if (!inBounds(c.gx, c.gz)) return S.blockers.outside;
      const i = idx(c.gx, c.gz);
      if (this.occ[i] !== 0) return S.blockers.building;
      if (this.path[i] !== 0) return S.blockers.path;
    }
    if (!needsPath(kind)) return null;
    const e = entranceCellFor(kind, gx, gz, rot);
    if (!inBounds(e.gx, e.gz)) return S.blockers.doorOff;
    if (this.occ[idx(e.gx, e.gz)] !== 0) return S.blockers.doorBlocked;
    return null;
  }

  /** 4-bit neighbour mask N=1 (−Z), E=2 (+X), S=4 (+Z), W=8 (−X) for path auto-connect. */
  pathMask(gx: number, gz: number): number {
    const conn = (x: number, z: number): boolean => {
      if (!inBounds(x, z)) return false;
      const i = idx(x, z);
      return this.path[i] === 1;
    };
    let m = 0;
    if (conn(gx, gz - 1)) m |= 1;
    if (conn(gx + 1, gz)) m |= 2;
    if (conn(gx, gz + 1)) m |= 4;
    if (conn(gx - 1, gz)) m |= 8;
    // Also connect towards a building whose entrance is this tile
    const sid = this.entrances[idx(gx, gz)];
    if (sid) {
      const dirs: [number, number, number][] = [
        [0, -1, 1],
        [1, 0, 2],
        [0, 1, 4],
        [-1, 0, 8],
      ];
      for (const [dx, dz, bit] of dirs) {
        if (this.structureAt(gx + dx, gz + dz) === sid) m |= bit;
      }
    }
    return m;
  }
}
