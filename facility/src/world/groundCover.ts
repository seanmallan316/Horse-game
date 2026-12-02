import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GRID, HALF, TILE } from '../core/constants';
import type { Ctx } from '../core/context';
import { mulberry32 } from '../core/rng';
import { idx, worldToGrid } from '../grid/grid';
import { heightAt } from './terrain';
import { addSway } from './vegetation';

/** A tuft of 5 thin blades with a dark-to-light vertex colour gradient (base at y = 0). */
function tuftGeometry(rand: () => number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const base = new THREE.Color('#3f6b25');
  const tip = new THREE.Color('#a9d062');
  for (let i = 0; i < 5; i++) {
    const h = 0.22 + rand() * 0.22;
    const w = 0.035 + rand() * 0.02;
    const a = rand() * Math.PI * 2;
    const lean = 0.05 + rand() * 0.12;
    const ox = (rand() - 0.5) * 0.12;
    const oz = (rand() - 0.5) * 0.12;
    const g = new THREE.BufferGeometry();
    const cx = Math.cos(a);
    const cz = Math.sin(a);
    const pos = [ox - cz * w, 0, oz + cx * w, ox + cz * w, 0, oz - cx * w, ox + cx * lean, h, oz + cz * lean];
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const col = [...base.toArray(), ...base.toArray(), ...tip.toArray()];
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    // point normals up so lighting matches the terrain
    const n = g.getAttribute('normal') as THREE.BufferAttribute;
    for (let k = 0; k < 3; k++) n.setXYZ(k, 0, 1, 0);
    parts.push(g);
  }
  return mergeGeometries(parts)!;
}

/** Light both faces of thin blades like the ground they grow on (no back-face darkening). */
function upNormals(mat: THREE.Material): void {
  const prev = mat.onBeforeCompile.bind(mat);
  const prevKey = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = () => `${prevKey()}|up`;
  mat.onBeforeCompile = (shader, r) => {
    prev(shader, r);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      'float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;\nvec3 normal = normalize( vNormal );\nvec3 nonPerturbedNormal = normal;',
    );
  };
}

/** Small flower: a 5-petal star head (instance colour) on a short stem (separate stems mesh). */
function flowerHead(): THREE.BufferGeometry {
  const g = new THREE.CircleGeometry(0.07, 5);
  g.rotateX(-Math.PI / 2);
  g.translate(0, 0.2, 0);
  return g;
}

/**
 * Instanced grass tufts, clover and tiny wildflowers. Tiles under buildings and paths are kept
 * clear (re-filtered whenever the layout changes). Everything sways with the wind shader.
 */
export class GroundCover {
  readonly group = new THREE.Group();
  private tufts: THREE.InstancedMesh;
  private heads: THREE.InstancedMesh;
  private tuftSpots: { m: THREE.Matrix4; tile: number }[] = [];
  private flowerSpots: { m: THREE.Matrix4; tile: number; c: THREE.Color }[] = [];
  private mat: THREE.MeshLambertMaterial;
  private dry = new THREE.Color('#d8c07a');

  constructor(private ctx: Ctx, density: number) {
    const rand = mulberry32(777);
    const nT = Math.round(9000 * density);
    const nF = Math.round(2600 * density);
    const R = HALF + 26;
    const tileOf = (x: number, z: number): number => {
      const c = worldToGrid(x, z);
      return c.gx >= 0 && c.gz >= 0 && c.gx < GRID && c.gz < GRID ? idx(c.gx, c.gz) : -1;
    };
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < nT; i++) {
      const x = (rand() * 2 - 1) * R;
      const z = (rand() * 2 - 1) * R;
      const s = 0.8 + rand() * 0.9;
      const m = new THREE.Matrix4().compose(new THREE.Vector3(x, heightAt(x, z), z), q.setFromAxisAngle(up, rand() * 6.28), new THREE.Vector3(s, s * (0.8 + rand() * 0.5), s));
      this.tuftSpots.push({ m, tile: tileOf(x, z) });
    }
    const palette = ['#ffffff', '#fff3a8', '#ffd34d', '#ff9bb8', '#c8a8ff', '#ffffff', '#f5f0ff'];
    for (let i = 0; i < nF; i++) {
      // flowers grow in little patches
      const cx = (rand() * 2 - 1) * R;
      const cz = (rand() * 2 - 1) * R;
      const col = new THREE.Color(palette[Math.floor(rand() * palette.length)]);
      const n = 3 + Math.floor(rand() * 5);
      for (let k = 0; k < n && this.flowerSpots.length < nF; k++, i++) {
        const x = cx + (rand() - 0.5) * 1.6;
        const z = cz + (rand() - 0.5) * 1.6;
        const s = 0.7 + rand() * 0.6;
        const m = new THREE.Matrix4().compose(new THREE.Vector3(x, heightAt(x, z), z), q.setFromAxisAngle(up, rand() * 6.28), new THREE.Vector3(s, s, s));
        this.flowerSpots.push({ m, tile: tileOf(x, z), c: col });
      }
    }
    this.mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    addSway(this.mat, 0.9, 0.0);
    upNormals(this.mat);
    this.tufts = new THREE.InstancedMesh(tuftGeometry(rand), this.mat, Math.max(1, this.tuftSpots.length));
    const headMat = new THREE.MeshLambertMaterial({ color: '#ffffff', side: THREE.DoubleSide });
    addSway(headMat, 0.9, 0.0);
    upNormals(headMat);
    this.heads = new THREE.InstancedMesh(flowerHead(), headMat, Math.max(1, this.flowerSpots.length));
    for (const m of [this.tufts, this.heads]) {
      m.receiveShadow = true;
      m.castShadow = false;
      this.group.add(m);
    }
    ctx.bus.on('structuresChanged', () => this.refresh());
    ctx.bus.on('pathsChanged', () => this.refresh());
    this.refresh();
  }

  /** Hide cover on tiles that hold a building or a path. */
  refresh(): void {
    const g = this.ctx.grid;
    const blocked = (t: number): boolean => t >= 0 && (g.occ[t] !== 0 || g.path[t] !== 0);
    let n = 0;
    for (const s of this.tuftSpots) if (!blocked(s.tile)) this.tufts.setMatrixAt(n++, s.m);
    this.tufts.count = n;
    this.tufts.instanceMatrix.needsUpdate = true;
    this.tufts.computeBoundingSphere();
    n = 0;
    for (const s of this.flowerSpots) {
      if (blocked(s.tile)) continue;
      this.heads.setMatrixAt(n, s.m);
      this.heads.setColorAt(n++, s.c);
    }
    this.heads.count = n;
    this.heads.instanceMatrix.needsUpdate = true;
    if (this.heads.instanceColor) this.heads.instanceColor.needsUpdate = true;
    this.heads.computeBoundingSphere();
  }

  /** Grass looks parched when pasture health is low. */
  update(pasture: number, wet: number, season?: THREE.Color, snow = 0): void {
    const k = Math.max(0, 0.6 - pasture / 100);
    this.mat.color.setRGB(1, 1, 1).lerp(this.dry, k).multiplyScalar(1 - wet * 0.15);
    if (season) this.mat.color.multiply(season);
    if (snow > 0) this.mat.color.lerp(new THREE.Color(0.92, 0.95, 1.0), snow * 0.7);
    // grass tufts mostly hide under a full snow blanket
    this.group.visible = snow < 0.7;
  }
}

export const GROUND_TILE = TILE;
