import * as THREE from 'three';
import { Batch } from './batch';
import { box, materials, worldUV } from './materials';
import type { StableMesh } from './stable';

/**
 * Wash Stall & Grooming Bay, 6 m x 6 m (front = +Z): two open bays on a rubber-matted
 * concrete pad with a drain, cross-tie posts, hose reel and a lean-to roof.
 */
export function createWashBay(): StableMesh {
  const M = materials();
  const g = new THREE.Group();
  g.name = 'washbay';
  const roof = new THREE.Group();
  roof.userData.roof = true;
  g.add(roof);
  const BACK = -2.55;
  const pad = box(5.9, 0.14, 5.9, M.concrete, 0, 0.07, 0, 0.6);
  pad.castShadow = false;
  g.add(pad);

  const b = new Batch();
  // rubber mats in each bay + drain channel
  for (const sx of [-1, 1]) b.box(2.4, 0.03, 3.6, M.rubber, sx * 1.35, 0.155, -0.6, 0, 0.6);
  b.box(5.4, 0.02, 0.18, M.steel, 0, 0.15, 1.45, 0, 1);
  // back wall with tack hooks, hose reels and a sink
  b.box(5.8, 2.4, 0.16, M.siding, 0, 1.2, BACK, 0, 0.42);
  b.box(0.12, 2.0, 2.3, M.darkWood, 0, 1.0, BACK + 1.15, 0, 0.42); // central divider
  for (const sx of [-1, 1]) {
    // cross-tie posts with rings
    b.box(0.16, 2.2, 0.16, M.trim, sx * 2.75, 1.1, 0.2, 0, 1);
    b.box(0.16, 2.2, 0.16, M.trim, sx * 0.12 + sx * 0.12, 1.1, 0.2, 0, 1);
    b.box(0.07, 0.07, 0.07, M.brass, sx * 2.65, 1.55, 0.2, 0, 1);
    // hose reel
    const reel = new THREE.TorusGeometry(0.22, 0.06, 8, 18);
    worldUV(reel, 1);
    b.add(reel, M.green, new THREE.Matrix4().makeTranslation(sx * 1.35, 1.35, BACK + 0.14));
    b.box(0.08, 0.08, 0.1, M.steel, sx * 1.35, 1.35, BACK + 0.12, 0, 1);
    // grooming shelf with buckets and brushes
    b.box(0.9, 0.05, 0.3, M.darkWood, sx * 2.1, 1.0, BACK + 0.24, 0, 1);
    const bucket = new THREE.CylinderGeometry(0.13, 0.1, 0.24, 10);
    worldUV(bucket, 1);
    b.add(bucket, sx < 0 ? M.blue : M.red, new THREE.Matrix4().makeTranslation(sx * 2.3, 1.15, BACK + 0.25));
    b.box(0.18, 0.06, 0.08, M.yellow, sx * 1.95, 1.06, BACK + 0.25, 0, 1);
    // saddle-rack / tack hooks
    for (let i = 0; i < 3; i++) b.box(0.05, 0.05, 0.14, M.brass, sx * (0.55 + i * 0.28), 1.75, BACK + 0.14, 0, 1);
  }
  b.box(0.8, 0.12, 0.45, M.galvanised, 0, 0.9, BACK + 0.32, 0, 1);
  // side screens (half-height timber)
  for (const sx of [-1, 1]) b.box(0.12, 1.4, 2.6, M.siding, sx * 2.9, 0.7, BACK + 1.3, 0, 0.42);
  b.build(g);

  // lean-to roof sloping to the back
  const run = 5.6;
  const hi = 3.2;
  const lo = 2.45;
  const len = Math.hypot(run, hi - lo) + 0.2;
  const m = new THREE.Mesh(worldUV(new THREE.BoxGeometry(6.3, 0.08, len), 0.5), M.roof);
  m.position.set(0, (hi + lo) / 2 + 0.05, BACK + run / 2);
  m.rotation.x = -Math.atan2(hi - lo, run);
  m.castShadow = m.receiveShadow = true;
  roof.add(m);
  roof.add(box(6.32, 0.16, 0.05, M.roofTrim, 0, hi + 0.02, BACK + run + 0.08, 1));
  // front posts holding the roof
  for (const sx of [-2.9, 2.9]) g.add(box(0.16, hi, 0.16, M.trim, sx, hi / 2, BACK + run - 0.1, 1));
  g.add(box(6.0, 0.16, 0.2, M.trim, 0, hi - 0.08, BACK + run - 0.1, 1));
  const lamp = box(0.18, 0.24, 0.18, M.lamp, 0, hi - 0.35, BACK + run, 1);
  lamp.castShadow = false;
  lamp.name = 'lamp';
  g.add(lamp);
  return { group: g, doors: [], roof };
}
