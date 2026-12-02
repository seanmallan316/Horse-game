import type { Ctx } from '../core/context';
import type { Horse } from '../core/types';
import { localToWorld } from '../grid/grid';
import { PADDOCK_ROAM } from '../structures/defs';

const H_R = 1.25; // horse personal-space radius (m)
const S_R = 0.5; // person radius

/** Horses that are free to be nudged (not in a stall, on a training figure or in the wash bay). */
const free = (h: Horse): boolean => h.task === 'grazing' || h.task === 'toPasture' || h.task === 'toStall' || h.task === 'toArena' || h.task === 'toWash';

/**
 * Cheap pairwise separation so grazing horses and walking staff don't stand inside each other.
 * Grazing horses are kept inside their field's roaming area after being pushed.
 */
export function separate(ctx: Ctx, simSec: number): void {
  const hs = ctx.state.horses.filter(free);
  const k = Math.min(1, simSec * 3);
  for (let i = 0; i < hs.length; i++) {
    for (let j = i + 1; j < hs.length; j++) {
      const a = hs[i];
      const b = hs[j];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const d = Math.hypot(dx, dz);
      const min = H_R * 2;
      if (d >= min || d < 1e-4) continue;
      const push = ((min - d) / 2) * k;
      // only grazing horses are pushed sideways; walking horses keep to their path
      const wa = a.task === 'grazing' ? 1 : 0.15;
      const wb = b.task === 'grazing' ? 1 : 0.15;
      a.x -= (dx / d) * push * wa;
      a.z -= (dz / d) * push * wa;
      b.x += (dx / d) * push * wb;
      b.z += (dz / d) * push * wb;
    }
  }
  // keep grazing horses inside their field
  for (const h of hs) {
    if (h.task !== 'grazing' || !h.pastureId) continue;
    const f = ctx.state.structures.find((s) => s.id === h.pastureId);
    if (!f) continue;
    const c = localToWorld(f, 0, 0);
    const a = -f.rot * (Math.PI / 2);
    const dx = h.x - c.x;
    const dz = h.z - c.z;
    let lx = dx * Math.cos(a) + dz * Math.sin(a);
    let lz = -dx * Math.sin(a) + dz * Math.cos(a);
    const R = PADDOCK_ROAM + 0.3;
    if (Math.abs(lx) <= R && Math.abs(lz) <= R) continue;
    lx = Math.max(-R, Math.min(R, lx));
    lz = Math.max(-R, Math.min(R, lz));
    const p = localToWorld(f, lx, lz);
    h.x = p.x;
    h.z = p.z;
  }
  // staff step aside from horses and each other
  const all = ctx.state.horses.filter((h) => h.task !== 'resting');
  for (const s of ctx.state.staff) {
    if (s.task !== 'walking' && s.task !== 'working') continue;
    for (const h of all) {
      const dx = s.x - h.x;
      const dz = s.z - h.z;
      const d = Math.hypot(dx, dz);
      const min = H_R + S_R;
      if (d < min && d > 1e-4) {
        s.x += (dx / d) * (min - d) * k;
        s.z += (dz / d) * (min - d) * k;
      }
    }
    for (const o of ctx.state.staff) {
      if (o === s) continue;
      const dx = s.x - o.x;
      const dz = s.z - o.z;
      const d = Math.hypot(dx, dz);
      if (d < S_R * 2 && d > 1e-4) {
        s.x += (dx / d) * (S_R * 2 - d) * 0.5 * k;
        s.z += (dz / d) * (S_R * 2 - d) * 0.5 * k;
      }
    }
  }
}
