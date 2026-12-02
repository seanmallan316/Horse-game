import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { materials, worldUV } from './materials';
import { letterTexture } from '../render/textures';

const FX = 9.85; // fence half-extent X
const FZ = 5.85; // fence half-extent Z
const GATE_X0 = -2.5;
const GATE_X1 = 0.5;

/** Collects geometries per material and merges them into a few draw calls. */
class Batch {
  private parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  add(geom: THREE.BufferGeometry, mat: THREE.Material, m: THREE.Matrix4): void {
    const g = geom.clone();
    g.applyMatrix4(m);
    let list = this.parts.get(mat);
    if (!list) this.parts.set(mat, (list = []));
    list.push(g.index ? g.toNonIndexed() : g);
  }
  box(w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, ry = 0, uv = 0.5): void {
    const g = worldUV(new THREE.BoxGeometry(w, h, d), uv, x * 0.21);
    const m = new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z);
    this.add(g, mat, m);
  }
  build(target: THREE.Group): void {
    for (const [mat, list] of this.parts) {
      const merged = mergeGeometries(list, false);
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      target.add(mesh);
    }
  }
}

/** Outdoor riding arena, 20 m x 12 m, sand footing, post-and-rail fence, gate at the front (+Z). */
export function createArena(): THREE.Group {
  const M = materials();
  const g = new THREE.Group();
  g.name = 'arena';
  const b = new Batch();

  // sand footing (slightly raised bed with a timber kick-board)
  const sand = new THREE.Mesh(worldUV(new THREE.BoxGeometry(FX * 2, 0.12, FZ * 2), 0.11), M.sand);
  sand.position.y = 0.06;
  sand.receiveShadow = true;
  g.add(sand);

  // fence: posts every ~2.4 m, two rails + kick board
  const postGeom = new THREE.CylinderGeometry(0.08, 0.09, 1.5, 7);
  worldUV(postGeom, 0.9);
  const posts: [number, number][] = [];
  const nx = 8;
  const nz = 5;
  for (let i = 0; i <= nx; i++) {
    const x = -FX + (i * 2 * FX) / nx;
    posts.push([x, -FZ]);
    posts.push([x, FZ]);
  }
  for (let i = 1; i < nz; i++) {
    const z = -FZ + (i * 2 * FZ) / nz;
    posts.push([-FX, z]);
    posts.push([FX, z]);
  }
  posts.push([GATE_X0, FZ], [GATE_X1, FZ]);
  for (const [x, z] of posts) {
    b.add(postGeom, M.fenceWood, new THREE.Matrix4().makeTranslation(x, 0.75, z));
    // post cap
    b.box(0.2, 0.05, 0.2, M.darkWood, x, 1.52, z);
  }

  const rail = (x0: number, z0: number, x1: number, z1: number): void => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const ry = Math.atan2(x1 - x0, z1 - z0);
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    for (const y of [0.78, 1.3]) b.box(0.06, 0.14, len, M.fenceWood, cx, y, cz, ry, 0.8);
    b.box(0.04, 0.32, len, M.darkWood, cx, 0.26, cz, ry, 0.8);
  };
  rail(-FX, -FZ, FX, -FZ);
  rail(-FX, -FZ, -FX, FZ);
  rail(FX, -FZ, FX, FZ);
  rail(-FX, FZ, GATE_X0, FZ);
  rail(GATE_X1, FZ, FX, FZ);

  // corner cross-pole jumps (barrels + striped poles)
  const barrelGeom = new THREE.CylinderGeometry(0.28, 0.28, 0.75, 12);
  const corners: [number, number, number][] = [
    [-7.8, -4.1, 0.8],
    [7.8, -4.1, -0.8],
  ];
  for (const [cx, cz, r] of corners) {
    const dx = Math.cos(r) * 0.9;
    const dz = -Math.sin(r) * 0.9;
    b.add(barrelGeom, M.blue, new THREE.Matrix4().makeTranslation(cx - dx, 0.5, cz - dz));
    b.add(barrelGeom, M.blue, new THREE.Matrix4().makeTranslation(cx + dx, 0.5, cz + dz));
    for (let s = 0; s < 4; s++) {
      const t = -0.75 + s * 0.5;
      b.box(0.1, 0.1, 0.48, s % 2 ? M.red : M.white, cx + Math.cos(r) * t, 0.92, cz - Math.sin(r) * t, r + Math.PI / 2);
    }
  }

  // mounting block by the gate
  b.box(0.7, 0.3, 0.5, M.white, 1.6, 0.27, 4.9);
  b.box(0.7, 0.18, 0.25, M.white, 1.6, 0.5, 4.78);

  b.build(g);

  // galvanised five-bar gate, swung open inside the arena
  const gate = new THREE.Group();
  const gLen = GATE_X1 - GATE_X0 - 0.12;
  const gb = new Batch();
  for (let i = 0; i < 5; i++) gb.box(gLen, 0.05, 0.05, M.galvanised, gLen / 2, 0.32 + i * 0.25, 0);
  gb.box(0.07, 1.3, 0.07, M.galvanised, 0.03, 0.8, 0);
  gb.box(0.07, 1.3, 0.07, M.galvanised, gLen - 0.03, 0.8, 0);
  const diag = Math.hypot(gLen, 1.0);
  const tmp = new THREE.Matrix4().makeRotationZ(Math.atan2(1.0, gLen)).setPosition(gLen / 2, 0.82, 0);
  gb.add(worldUV(new THREE.BoxGeometry(diag, 0.05, 0.05)), M.galvanised, tmp);
  gb.build(gate);
  gate.position.set(GATE_X1 - 0.06, 0, FZ);
  gate.rotation.y = Math.PI * 0.52;
  g.add(gate);
  // brass latch on the gate post
  const latch = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.08), M.brass);
  latch.position.set(GATE_X0, 1.05, FZ + 0.08);
  g.add(latch);

  // dressage letter boards
  const letters: [string, number, number, number][] = [
    ['C', 0, -FZ + 0.12, 0],
    ['H', -7, -FZ + 0.12, 0],
    ['M', 7, -FZ + 0.12, 0],
    ['E', -FX + 0.12, 0, Math.PI / 2],
    ['B', FX - 0.12, 0, -Math.PI / 2],
    ['K', -7, FZ - 0.12, Math.PI],
    ['F', 7, FZ - 0.12, Math.PI],
  ];
  for (const [t, x, z, r] of letters) {
    const mat = new THREE.MeshStandardMaterial({ map: letterTexture(t), roughness: 0.7 });
    const p = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.45), mat);
    p.position.set(x, 1.05, z);
    p.rotation.y = r;
    g.add(p);
  }

  return g;
}
