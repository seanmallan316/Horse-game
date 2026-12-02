import { GRID } from '../core/constants';
import type { Ctx } from '../core/context';
import type { Structure, Vec2 } from '../core/types';
import { insideLocal } from '../structures/defs';
import { entranceCell, gridToWorld, idx, inBounds, localToWorld, worldToGrid, type Cell } from './grid';
import { findPath } from './pathfinding';

/** Single Chaikin pass to round the right-angle corners of tile routes. */
export function smoothRoute(pts: Vec2[]): Vec2[] {
  if (pts.length < 3) return pts;
  const out: Vec2[] = [pts[0]];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (i > 0) out.push({ x: a.x * 0.75 + b.x * 0.25, z: a.z * 0.75 + b.z * 0.25 });
    if (i < pts.length - 2) out.push({ x: a.x * 0.25 + b.x * 0.75, z: a.z * 0.25 + b.z * 0.75 });
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** Path-tile cells from structure A's entrance to structure B's entrance, or null. */
export function pathCellsBetween(ctx: Ctx, a: Structure, b: Structure): Cell[] | null {
  const e1 = entranceCell(a);
  const e2 = entranceCell(b);
  if (!ctx.grid.isPath(e1.gx, e1.gz) || !ctx.grid.isPath(e2.gx, e2.gz)) return null;
  return findPath(ctx.grid.path, e1, e2);
}

/**
 * World route over paths: inside(A) -> A entrance -> A* -> B entrance -> inside(B).
 * Returns null when the two buildings are not connected by path.
 */
export function pathRouteBetween(ctx: Ctx, a: Structure, b: Structure): Vec2[] | null {
  if (a.id === b.id) return [localToWorld(a, insideLocal(a.kind).x, insideLocal(a.kind).z)];
  const cells = pathCellsBetween(ctx, a, b);
  if (!cells) return null;
  const ia = insideLocal(a.kind);
  const ib = insideLocal(b.kind);
  const pts: Vec2[] = [localToWorld(a, ia.x, ia.z)];
  for (const c of cells) pts.push(gridToWorld(c.gx, c.gz));
  pts.push(localToWorld(b, ib.x, ib.z));
  return smoothRoute(pts);
}

function nearestPathCell(ctx: Ctx, x: number, z: number, radius = 8): Cell | null {
  const c = worldToGrid(x, z);
  let best: Cell | null = null;
  let bestD = Infinity;
  for (let dz = -radius; dz <= radius; dz++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const gx = c.gx + dx;
      const gz = c.gz + dz;
      if (!inBounds(gx, gz) || !ctx.grid.path[idx(gx, gz)]) continue;
      const d = dx * dx + dz * dz;
      if (d < bestD) {
        bestD = d;
        best = { gx, gz };
      }
    }
  }
  return best;
}

/**
 * Flexible navigation used by staff: prefers path tiles (A*) and falls back to walking
 * straight across the grass when no path connection exists.
 */
export function navigate(ctx: Ctx, from: Vec2, fromStruct: Structure | undefined, to: Structure, toLocal: Vec2): Vec2[] {
  const target = localToWorld(to, toLocal.x, toLocal.z);
  const it = insideLocal(to.kind);
  const toInside = localToWorld(to, it.x, it.z);
  if (fromStruct && fromStruct.id === to.id) return [toInside, target];

  const pts: Vec2[] = [];
  let startCell: Cell | null = null;
  if (fromStruct) {
    const il = insideLocal(fromStruct.kind);
    pts.push(localToWorld(fromStruct, il.x, il.z));
    const e = entranceCell(fromStruct);
    if (ctx.grid.isPath(e.gx, e.gz)) startCell = e;
  } else {
    startCell = nearestPathCell(ctx, from.x, from.z);
  }
  const goal = entranceCell(to);
  const cells =
    startCell && ctx.grid.isPath(goal.gx, goal.gz) ? findPath(ctx.grid.path, startCell, goal) : null;
  if (cells) for (const c of cells) pts.push(gridToWorld(c.gx, c.gz));
  pts.push(toInside, target);
  return smoothRoute([from, ...pts]).slice(1);
}

export const GRID_SIZE = GRID;
