import * as THREE from 'three';
import { assets } from '../assets/assets';
import { Batch } from './batch';
import { materials, worldUV } from './materials';
import type { StableMesh } from './stable';

const F = 5.85; // fence half extent
const GATE_X0 = -2.4;
const GATE_X1 = 0.4;

/** Grassy paddock (12 x 12 m): post-and-rail fence with a gate, water trough and hay rack. */
export function createPaddock(): StableMesh {
  const M = materials();
  const g = new THREE.Group();
  g.name = 'paddock';
  const runs: [number, number, number, number][] = [
    [-F, -F, F, -F],
    [-F, -F, -F, F],
    [F, -F, F, F],
    [-F, F, GATE_X0, F],
    [GATE_X1, F, F, F],
  ];
  const seg = assets.prop('fence_post_rail');
  if (seg) {
    // authored 2 m fence segments laid along each run
    for (const [x0, z0, x1, z1] of runs) {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const n = Math.max(1, Math.round(len / 2.1));
      const ry = Math.atan2(-(z1 - z0), x1 - x0);
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n;
        const c = seg.clone(true);
        c.position.set(x0 + (x1 - x0) * t, 0, z0 + (z1 - z0) * t);
        c.rotation.y = ry;
        c.scale.x = len / n / 2.15;
        g.add(c);
      }
    }
  } else {
    const b = new Batch();
    const post = worldUV(new THREE.CylinderGeometry(0.07, 0.08, 1.3, 6), 0.9);
    for (const [x0, z0, x1, z1] of runs) {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const n = Math.max(1, Math.round(len / 2.4));
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        b.add(post, M.white, new THREE.Matrix4().makeTranslation(x0 + (x1 - x0) * t, 0.65, z0 + (z1 - z0) * t));
      }
      const ry = Math.atan2(x1 - x0, z1 - z0);
      for (const y of [0.55, 1.05]) b.box(0.06, 0.12, len, M.white, (x0 + x1) / 2, y, (z0 + z1) / 2, ry, 0.8);
    }
    b.build(g);
  }
  // gate swung open, trough and hay rack
  const b2 = new Batch();
  b2.box(2.6, 0.06, 0.05, M.galvanised, GATE_X1 - 0.1, 0.5, F - 1.3, Math.PI / 2, 1);
  b2.box(2.6, 0.06, 0.05, M.galvanised, GATE_X1 - 0.1, 0.95, F - 1.3, Math.PI / 2, 1);
  b2.box(1.3, 0.45, 0.55, M.galvanised, 4.2, 0.23, -4.4, 0, 1);
  b2.box(1.2, 0.02, 0.45, M.water, 4.2, 0.45, -4.4, 0, 1);
  b2.box(1.0, 0.42, 0.5, M.hay, -4.3, 0.21, -4.5, 0.3, 1);
  b2.box(1.0, 0.42, 0.5, M.hay, -4.0, 0.63, -4.4, -0.2, 1);
  b2.build(g);
  return { group: g, doors: [], roof: null };
}
