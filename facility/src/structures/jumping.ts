import * as THREE from 'three';
import { Batch } from './batch';
import { materials, worldUV } from './materials';
import type { StableMesh } from './stable';
import { COURSE_A, COURSE_B, JUMP_ANGLES } from '../horses/venues';

const FX = 11.8;
const FZ = 7.8;
const GATE_X0 = -2.5;
const GATE_X1 = 0.5;

/** Jump positions on the course oval: centre, heading of travel (local X = jump line), type. */
export function jumpPlacements(): { x: number; z: number; ry: number; oxer: boolean }[] {
  return JUMP_ANGLES.map((t, i) => ({
    x: Math.cos(t) * COURSE_A,
    z: Math.sin(t) * COURSE_B,
    ry: Math.atan2(-Math.sin(t) * COURSE_A, Math.cos(t) * COURSE_B),
    oxer: i % 2 === 1,
  }));
}

/**
 * Show Jumping Course, 24 m x 16 m grass ring (front = +Z) with roped boundary, and a
 * course of verticals and oxers with wings placed on the horses' jumping track.
 */
export function createJumpingCourse(): StableMesh {
  const M = materials();
  const g = new THREE.Group();
  g.name = 'jumping';
  const turf = new THREE.Mesh(worldUV(new THREE.BoxGeometry(FX * 2, 0.06, FZ * 2), 0.14), M.turf);
  turf.position.y = 0.03;
  turf.receiveShadow = true;
  g.add(turf);

  const b = new Batch();
  // white rope boundary on short posts
  const postGeom = worldUV(new THREE.CylinderGeometry(0.05, 0.06, 0.95, 6), 1);
  const ropeLine = (x0: number, z0: number, x1: number, z1: number): void => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.round(len / 3));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      b.add(postGeom, M.rope, new THREE.Matrix4().makeTranslation(x0 + (x1 - x0) * t, 0.47, z0 + (z1 - z0) * t));
    }
    const ry = Math.atan2(x1 - x0, z1 - z0);
    b.box(0.03, 0.03, len, M.rope, (x0 + x1) / 2, 0.85, (z0 + z1) / 2, ry, 1);
    b.box(0.03, 0.03, len, M.green, (x0 + x1) / 2, 0.5, (z0 + z1) / 2, ry, 1);
  };
  ropeLine(-FX, -FZ, FX, -FZ);
  ropeLine(-FX, -FZ, -FX, FZ);
  ropeLine(FX, -FZ, FX, FZ);
  ropeLine(-FX, FZ, GATE_X0, FZ);
  ropeLine(GATE_X1, FZ, FX, FZ);

  // jumps on the course oval, perpendicular to the direction of travel
  const standard = worldUV(new THREE.BoxGeometry(0.12, 1.65, 0.12), 1);
  const pole = (cx: number, cz: number, y: number, ry: number, colA: THREE.Material, colB: THREE.Material): void => {
    // striped pole made of 6 segments along local X (rotated by ry)
    for (let s = 0; s < 6; s++) {
      const off = -1.5 + 0.25 + s * 0.5;
      b.box(0.5, 0.1, 0.1, s % 2 ? colA : colB, cx + Math.cos(ry) * off, y, cz - Math.sin(ry) * off, ry, 1);
    }
  };
  const palette: [THREE.Material, THREE.Material][] = [
    [M.red, M.white],
    [M.blue, M.white],
    [M.green, M.white],
    [M.yellow, M.blue],
    [M.red, M.yellow],
    [M.white, M.green],
  ];
  JUMP_ANGLES.forEach((t, i) => {
    const px = Math.cos(t) * COURSE_A;
    const pz = Math.sin(t) * COURSE_B;
    const tx = -Math.sin(t) * COURSE_A;
    const tz = Math.cos(t) * COURSE_B;
    // ry rotates local X onto the jump line (perpendicular to travel)
    const travel = Math.atan2(tx, tz);
    const ry = travel; // local X is perpendicular to travel when rotated by the travel heading
    const nx = Math.cos(ry);
    const nz = -Math.sin(ry);
    const fx = Math.sin(travel);
    const fz = Math.cos(travel);
    const oxer = i % 2 === 1;
    const [ca, cb] = palette[i % palette.length];
    const rails = oxer ? [-0.45, 0.45] : [0];
    for (const d of rails) {
      const cx = px + fx * d;
      const cz = pz + fz * d;
      for (const side of [-1, 1]) {
        b.add(standard, M.white, new THREE.Matrix4().makeTranslation(cx + nx * side * 1.62, 0.83, cz + nz * side * 1.62));
      }
      const top = oxer ? (d < 0 ? 1.0 : 1.15) : 1.15;
      pole(cx, cz, top, ry, ca, cb);
      if (!oxer) {
        pole(cx, cz, 0.8, ry, ca, cb);
        pole(cx, cz, 0.45, ry, ca, cb);
      } else {
        pole(cx, cz, 0.6, ry, ca, cb);
      }
    }
    // wings: angled wooden panels outside the standards
    for (const side of [-1, 1]) {
      const wx = px + nx * side * 2.05;
      const wz = pz + nz * side * 2.05;
      b.box(0.08, 1.35, 1.0, M.white, wx, 0.68, wz, ry + Math.PI / 2 + side * 0.25, 1);
      b.box(0.1, 0.5, 1.02, ca, wx, 0.55, wz, ry + Math.PI / 2 + side * 0.25, 1);
      // flower boxes under the fence
      b.box(1.0, 0.22, 0.3, M.darkWood, px + nx * side * 0.8, 0.11, pz + nz * side * 0.8, ry, 1);
      b.box(0.95, 0.12, 0.26, M.flower, px + nx * side * 0.8, 0.27, pz + nz * side * 0.8, ry, 1);
    }
  });

  // judges' box in the back corner
  b.box(2.0, 1.7, 1.6, M.siding, -9.8, 0.85, -6.4, 0, 0.42);
  b.box(2.3, 0.12, 1.9, M.green, -9.8, 1.76, -6.4, 0, 1);
  b.box(1.6, 0.5, 0.05, M.white, -9.8, 1.25, -5.58, 0, 1);
  b.build(g);
  return { group: g, doors: [], roof: null };
}
