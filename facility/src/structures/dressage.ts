import * as THREE from 'three';
import { Batch } from './batch';
import { materials, worldUV } from './materials';
import type { StableMesh } from './stable';
import { letterTexture } from '../render/textures';

const HX = 11.4; // boards half extent
const HZ = 6.4;
const GATE_X0 = -2.2;
const GATE_X1 = 0.2;

/**
 * Covered Dressage Arena, 24 m x 14 m (front = +Z): sand arena with white dressage boards and
 * letters under a steel-framed open-sided gable roof (fades out when zoomed in).
 */
export function createDressageArena(): StableMesh {
  const M = materials();
  const g = new THREE.Group();
  g.name = 'dressage';
  const canopy = new THREE.Group();
  canopy.userData.canopy = true;
  g.add(canopy);

  const sand = new THREE.Mesh(worldUV(new THREE.BoxGeometry(HX * 2 + 0.6, 0.1, HZ * 2 + 0.6), 0.11), M.sand);
  sand.position.y = 0.05;
  sand.receiveShadow = true;
  g.add(sand);

  const b = new Batch();
  // dressage boards (white, low) with gate gap
  const boards = (x0: number, z0: number, x1: number, z1: number): void => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const ry = Math.atan2(x1 - x0, z1 - z0);
    b.box(0.06, 0.32, len, M.white, (x0 + x1) / 2, 0.26, (z0 + z1) / 2, ry, 1);
    b.box(0.1, 0.04, len, M.green, (x0 + x1) / 2, 0.44, (z0 + z1) / 2, ry, 1);
  };
  boards(-HX, -HZ, HX, -HZ);
  boards(-HX, -HZ, -HX, HZ);
  boards(HX, -HZ, HX, HZ);
  boards(-HX, HZ, GATE_X0, HZ);
  boards(GATE_X1, HZ, HX, HZ);

  // steel portal frames along the long sides
  const H = 4.3;
  const RIDGE = 6.6;
  const PZ = 6.85;
  const xs = [-11.6, -7.73, -3.87, 0, 3.87, 7.73, 11.6];
  for (const x of xs) {
    for (const s of [-1, 1]) {
      if (s === 1 && x === 0) continue; // keep the entrance clear of a post
      b.box(0.22, H, 0.22, M.galvanised, x, H / 2, s * PZ, 0, 1);
      b.box(0.3, 0.1, 0.3, M.concrete, x, 0.05, s * PZ, 0, 1);
    }
  }
  b.build(g);

  // roof: trusses + two sloping planes + gable cladding (canopy group fades)
  const cb = new Batch();
  const rafterLen = Math.hypot(PZ + 0.4, RIDGE - H);
  const ang = Math.atan2(RIDGE - H, PZ + 0.4);
  for (const x of xs) {
    for (const s of [-1, 1]) {
      const m = new THREE.Matrix4().makeRotationX(s * ang).setPosition(x, (H + RIDGE) / 2, (s * (PZ + 0.4)) / 2);
      cb.add(worldUV(new THREE.BoxGeometry(0.16, 0.24, rafterLen)), M.canopyTrim, m);
    }
    cb.box(0.12, 0.12, PZ * 2, M.canopyTrim, x, H, 0, 0, 1); // tie beam
  }
  cb.box(23.4, 0.2, 0.2, M.canopyTrim, 0, H, PZ, 0, 1);
  cb.box(23.4, 0.2, 0.2, M.canopyTrim, 0, H, -PZ, 0, 1);
  cb.build(canopy);
  for (const s of [-1, 1]) {
    const geom = worldUV(new THREE.BoxGeometry(24.2, 0.1, rafterLen + 0.3), 0.4);
    const m = new THREE.Mesh(geom, M.canopy);
    m.position.set(0, (H + RIDGE) / 2 + 0.18, (s * (PZ + 0.4)) / 2);
    m.rotation.x = s * ang;
    m.castShadow = m.receiveShadow = true;
    canopy.add(m);
  }
  // gable triangles clad in the upper half
  const shape = new THREE.Shape();
  shape.moveTo(-PZ - 0.2, H + 0.1);
  shape.lineTo(PZ + 0.2, H + 0.1);
  shape.lineTo(0, RIDGE + 0.1);
  shape.closePath();
  const gable = new THREE.ShapeGeometry(shape);
  gable.rotateY(Math.PI / 2);
  worldUV(gable, 0.5);
  for (const sx of [-11.65, 11.65]) {
    const m = new THREE.Mesh(gable, M.canopyTrim);
    m.position.x = sx;
    (m.material as THREE.Material).side = THREE.DoubleSide;
    canopy.add(m);
  }

  // letters on the boards
  const letters: [string, number, number, number][] = [
    ['C', 0, -HZ + 0.1, 0],
    ['H', -8, -HZ + 0.1, 0],
    ['M', 8, -HZ + 0.1, 0],
    ['E', -HX + 0.1, 0, Math.PI / 2],
    ['B', HX - 0.1, 0, -Math.PI / 2],
    ['K', -8, HZ - 0.1, Math.PI],
    ['A', 3.6, HZ - 0.1, Math.PI],
    ['F', 8, HZ - 0.1, Math.PI],
  ];
  for (const [t, x, z, r] of letters) {
    const mat = new THREE.MeshStandardMaterial({ map: letterTexture(t), roughness: 0.7 });
    const p = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.42), mat);
    p.position.set(x, 0.75, z);
    p.rotation.y = r;
    g.add(p);
    const stand = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.6, 0.06), M.white);
    stand.position.set(x, 0.3, z - Math.cos(r) * 0.06);
    g.add(stand);
  }
  // judge's table at C
  const table = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.75, 0.6), M.canopyTrim);
  table.position.set(0, 0.42, -HZ - 0.15 + 0.0);
  table.castShadow = true;
  g.add(table);
  return { group: g, doors: [], roof: null, canopy };
}
