import { GRID } from '../core/constants';
import { idx, inBounds, type Cell } from './grid';

/**
 * A* over walkable tiles (4-neighbour, Manhattan heuristic).
 * Returns the list of cells from start to goal inclusive, or null if unreachable.
 */
export function findPath(walkable: Uint8Array, start: Cell, goal: Cell): Cell[] | null {
  if (!inBounds(start.gx, start.gz) || !inBounds(goal.gx, goal.gz)) return null;
  const si = idx(start.gx, start.gz);
  const gi = idx(goal.gx, goal.gz);
  if (!walkable[si] || !walkable[gi]) return null;
  if (si === gi) return [start];

  const n = GRID * GRID;
  const g = new Float32Array(n).fill(Infinity);
  const came = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const heap: { i: number; f: number }[] = [];
  const push = (i: number, f: number): void => {
    heap.push({ i, f });
    let k = heap.length - 1;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (heap[p].f <= heap[k].f) break;
      [heap[p], heap[k]] = [heap[k], heap[p]];
      k = p;
    }
  };
  const pop = (): { i: number; f: number } => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let k = 0;
      for (;;) {
        const l = 2 * k + 1;
        const r = l + 1;
        let m = k;
        if (l < heap.length && heap[l].f < heap[m].f) m = l;
        if (r < heap.length && heap[r].f < heap[m].f) m = r;
        if (m === k) break;
        [heap[m], heap[k]] = [heap[k], heap[m]];
        k = m;
      }
    }
    return top;
  };
  const h = (i: number): number => Math.abs((i % GRID) - goal.gx) + Math.abs(Math.floor(i / GRID) - goal.gz);

  g[si] = 0;
  push(si, h(si));
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  while (heap.length) {
    const { i } = pop();
    if (closed[i]) continue;
    if (i === gi) break;
    closed[i] = 1;
    const cx = i % GRID;
    const cz = Math.floor(i / GRID);
    for (const [dx, dz] of dirs) {
      const nx = cx + dx;
      const nz = cz + dz;
      if (!inBounds(nx, nz)) continue;
      const ni = idx(nx, nz);
      if (!walkable[ni] || closed[ni]) continue;
      const ng = g[i] + 1;
      if (ng < g[ni]) {
        g[ni] = ng;
        came[ni] = i;
        push(ni, ng + h(ni));
      }
    }
  }
  if (came[gi] === -1) return null;
  const out: Cell[] = [];
  for (let c = gi; c !== -1; c = came[c]) out.push({ gx: c % GRID, gz: Math.floor(c / GRID) });
  return out.reverse();
}
