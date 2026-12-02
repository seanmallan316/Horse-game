import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HALF } from '../core/constants';
import { mulberry32, valueNoise } from '../core/rng';
import { foliageTexture, woodTexture } from '../render/textures';
import { worldUV } from '../structures/materials';
import { heightAt } from './terrain';
import { assets, type VegetationAsset } from '../assets/assets';

/** Merge an authored model's meshes per material (node transforms baked in). */
function assetBatches(root: THREE.Object3D): { geom: THREE.BufferGeometry; mat: THREE.Material }[] {
  root.updateMatrixWorld(true);
  const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || Array.isArray(m.material)) return;
    const g = m.geometry.clone();
    g.applyMatrix4(m.matrixWorld);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    let list = byMat.get(m.material);
    if (!list) byMat.set(m.material, (list = []));
    list.push(g.index ? g.toNonIndexed() : g);
  });
  const out: { geom: THREE.BufferGeometry; mat: THREE.Material }[] = [];
  for (const [mat, list] of byMat) {
    const merged = list.length === 1 ? list[0] : mergeGeometries(list);
    if (merged) out.push({ geom: merged, mat });
  }
  return out;
}

/** Instanced scatter of an authored asset with the sway shader applied to its materials. */
function scatterAsset(group: THREE.Group, name: VegetationAsset, mats: THREE.Matrix4[], sway: number): boolean {
  const src = assets.vegetation.get(name);
  if (!src || !mats.length) return false;
  for (const { geom, mat } of assetBatches(src)) {
    const m = (mat as THREE.MeshStandardMaterial).clone();
    if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) addSway(m, sway, 0.6);
    const mn = m.name.toLowerCase();
    if (mn.startsWith('leaf') || mn === 'pine') registerLeaf(m, mn === 'pine' || name === 'hedge');
    const im = new THREE.InstancedMesh(geom, m, mats.length);
    mats.forEach((x, i) => im.setMatrixAt(i, x));
    im.castShadow = true;
    im.receiveShadow = true;
    group.add(im);
  }
  return true;
}

export interface Vegetation {
  group: THREE.Group;
  update(time: number, wind: number): void;
  dispose(): void;
}

const swayUniforms = { uTime: { value: 0 }, uWind: { value: 0.5 } };

/** Leaf materials that change colour with the seasons (base colour kept to blend from). */
const seasonalLeaves: { mat: THREE.MeshStandardMaterial; base: THREE.Color; evergreen: boolean }[] = [];
function registerLeaf(mat: THREE.Material, evergreen: boolean): void {
  const m = mat as THREE.MeshStandardMaterial;
  if (!m.color) return;
  seasonalLeaves.push({ mat: m, base: m.color.clone(), evergreen });
}
const SNOW = new THREE.Color('#f2f6fa');

/** Tint deciduous leaves (blossom pink, autumn orange, frosty pale) and dust evergreens with snow. */
export function setSeasonLeaves(tint: THREE.Color, k: number, snow: number): void {
  for (const l of seasonalLeaves) {
    if (l.evergreen) l.mat.color.copy(l.base).lerp(SNOW, snow);
    else l.mat.color.copy(l.base).lerp(tint, k);
  }
}

/** Adds an instanced wind-sway deformation to a standard material (vertex shader). */
export function addSway(mat: THREE.Material, strength: number, pivotY: number): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = swayUniforms.uTime;
    shader.uniforms.uWind = swayUniforms.uWind;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uWind;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
{
  vec3 ip = vec3(0.0);
  #ifdef USE_INSTANCING
    ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
  #endif
  float hgt = max(transformed.y - ${pivotY.toFixed(2)}, 0.0);
  float ph = ip.x * 0.13 + ip.z * 0.17;
  float gust = 0.5 + uWind;
  float sw = sin(uTime * 1.25 + ph) * 0.65 + sin(uTime * 2.9 + ph * 1.7) * 0.22;
  float k = hgt * hgt * ${strength.toFixed(4)} * gust;
  transformed.x += sw * k;
  transformed.z += cos(uTime * 1.05 + ph * 0.7) * 0.45 * k;
}`,
      );
  };
  mat.customProgramCacheKey = () => `sway-${strength}-${pivotY}`;
}

function lumpy(src: THREE.BufferGeometry, seed: number, amount: number): THREE.BufferGeometry {
  src.deleteAttribute('normal');
  src.deleteAttribute('uv');
  const geom = mergeVertices(src);
  const pos = geom.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n = valueNoise(x * 1.7 + seed, z * 1.7 + y * 1.3) - 0.5;
    const k = 1 + n * amount;
    pos.setXYZ(i, x * k, y * k, z * k);
  }
  geom.computeVertexNormals();
  return geom;
}

function deciduousCanopy(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const blobs: [number, number, number, number][] = [
    [0, 4.6, 0, 2.1],
    [1.2, 4.0, 0.4, 1.5],
    [-1.1, 4.1, -0.3, 1.6],
    [0.2, 5.6, -0.6, 1.4],
    [-0.4, 3.9, 1.1, 1.3],
  ];
  blobs.forEach(([x, y, z, r], i) => {
    const g = lumpy(new THREE.IcosahedronGeometry(r, 2), i * 3.1, 0.38);
    g.translate(x, y, z);
    parts.push(g);
  });
  const merged = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))!;
  return worldUV(merged, 0.6);
}

function coniferCanopy(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const r = 2.0 - i * 0.42;
    const g = lumpy(new THREE.ConeGeometry(r, 2.6, 9, 2), i * 7.3, 0.22);
    g.translate(0, 2.4 + i * 1.35, 0);
    parts.push(g.index ? g.toNonIndexed() : g);
  }
  return worldUV(mergeGeometries(parts)!, 0.6);
}

export function createVegetation(treeCount: number, seed = 1234): Vegetation {
  const group = new THREE.Group();
  group.name = 'vegetation';
  const rand = mulberry32(seed);

  const leafMat = new THREE.MeshStandardMaterial({ map: foliageTexture(), color: '#ffffff', roughness: 0.85 });
  addSway(leafMat, 0.0065, 2.0);
  const pineMat = new THREE.MeshStandardMaterial({ map: foliageTexture(), color: '#ffffff', roughness: 0.9 });
  addSway(pineMat, 0.004, 1.5);
  const barkMat = new THREE.MeshStandardMaterial({ map: woodTexture('#5d4632', 6, 'bark'), roughness: 1 });
  addSway(barkMat, 0.0025, 1.5);
  const hedgeMat = new THREE.MeshStandardMaterial({ map: foliageTexture(), color: '#ffffff', roughness: 0.9 });
  registerLeaf(leafMat, false);
  registerLeaf(pineMat, true);
  registerLeaf(hedgeMat, true);
  addSway(hedgeMat, 0.02, 0.5);

  const trunkGeom = worldUV(new THREE.CylinderGeometry(0.22, 0.38, 4.2, 7).translate(0, 2.1, 0), 0.7);
  const decid = deciduousCanopy();
  const conifer = coniferCanopy();

  // positions: outside the plateau, denser near the boundary, sparse on the hills
  const spots: { x: number; z: number; s: number; type: number }[] = [];
  let guard = 0;
  while (spots.length < treeCount && guard++ < treeCount * 40) {
    const ang = rand() * Math.PI * 2;
    const r = HALF + 7 + Math.pow(rand(), 1.6) * 120;
    const x = Math.cos(ang) * r * (1 + rand() * 0.15);
    const z = Math.sin(ang) * r * (1 + rand() * 0.15);
    if (Math.max(Math.abs(x), Math.abs(z)) < HALF + 6) continue;
    // cluster into copses using noise
    if (valueNoise(x * 0.04 + 5, z * 0.04 + 9) < 0.42 && rand() < 0.7) continue;
    if (spots.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < 16)) continue;
    spots.push({ x, z, s: 0.75 + rand() * 0.6, type: rand() < 0.3 ? 1 : 0 });
  }

  const hasTrees = assets.vegetation.has('tree_oak') || assets.vegetation.has('tree_round') || assets.vegetation.has('tree_pine');
  if (hasTrees) {
    const pick = (type: number, i: number): VegetationAsset => {
      const v = assets.vegetation;
      if (type === 1 && v.has('tree_pine')) return 'tree_pine';
      const opts = (['tree_oak', 'tree_round'] as VegetationAsset[]).filter((k) => v.has(k));
      return opts.length ? opts[i % opts.length] : 'tree_pine';
    };
    const lists = new Map<VegetationAsset, THREE.Matrix4[]>();
    spots.forEach((p, i) => {
      const k = pick(p.type, i);
      const mm = new THREE.Matrix4().compose(
        new THREE.Vector3(p.x, heightAt(p.x, p.z) - 0.05, p.z),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI * 2),
        new THREE.Vector3(p.s, p.s * (0.9 + rand() * 0.25), p.s),
      );
      if (!lists.has(k)) lists.set(k, []);
      lists.get(k)!.push(mm);
    });
    for (const [k, list] of lists) scatterAsset(group, k, list, 0.004);
  }
  // authored bushes and flowers just inside the hedgerow
  const nearHedge = (step: number, inset: number): THREE.Matrix4[] => {
    const out: THREE.Matrix4[] = [];
    const H2 = HALF + 3.2 - inset;
    for (let t = -H2; t <= H2; t += step) {
      for (const [x, z] of [[t, -H2], [-H2, t], [H2, t], [t, H2]] as [number, number][]) {
        if (Math.abs(x) < 6 && z > 0) continue;
        if (rand() < 0.35) continue;
        const s = 0.8 + rand() * 0.5;
        out.push(new THREE.Matrix4().compose(new THREE.Vector3(x + (rand() - 0.5), 0, z + (rand() - 0.5)), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * 6.28), new THREE.Vector3(s, s, s)));
      }
    }
    return out;
  };
  scatterAsset(group, 'bush', nearHedge(6.5, 1.8), 0.02);
  scatterAsset(group, 'flowers', nearHedge(3.3, 1.2), 0.03);
  scatterAsset(group, 'hay_bale', nearHedge(17, 3.2).slice(0, 10), 0);
  // any extra decor props listed in the manifest get a light, deterministic scatter
  const KNOWN = new Set(['tree_oak', 'tree_round', 'tree_pine', 'bush', 'hedge', 'flowers', 'hay_bale', 'fence_post_rail', 'jump_vertical', 'jump_oxer']);
  for (const name of assets.vegetation.keys()) {
    if (KNOWN.has(name) || assets.decorNames.has(name)) continue;
    scatterAsset(group, name, nearHedge(11, 2.6).slice(0, 8), 0.004);
  }

  const dec = hasTrees ? [] : spots.filter((s) => s.type === 0);
  const con = hasTrees ? [] : spots.filter((s) => s.type === 1);
  const trunks = new THREE.InstancedMesh(trunkGeom, barkMat, hasTrees ? 1 : spots.length);
  if (hasTrees) trunks.count = 0;
  const canD = new THREE.InstancedMesh(decid, leafMat, Math.max(1, dec.length));
  const canC = new THREE.InstancedMesh(conifer, pineMat, Math.max(1, con.length));
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const col = new THREE.Color();
  const v = new THREE.Vector3();
  const sc = new THREE.Vector3();
  (hasTrees ? [] : spots).forEach((p, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI * 2);
    v.set(p.x, heightAt(p.x, p.z) - 0.1, p.z);
    sc.set(p.s, p.s * (0.9 + rand() * 0.25), p.s);
    m.compose(v, q, p.type === 1 ? sc.clone().multiplyScalar(0.7).setY(sc.y * 0.75) : sc);
    trunks.setMatrixAt(i, m);
  });
  const fill = (mesh: THREE.InstancedMesh, list: typeof spots, palette: string[]): void => {
    mesh.count = list.length;
    list.forEach((p, i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI * 2);
      v.set(p.x, heightAt(p.x, p.z) - 0.1, p.z);
      sc.set(p.s, p.s * (0.9 + rand() * 0.2), p.s);
      m.compose(v, q, sc);
      mesh.setMatrixAt(i, m);
      col.set(palette[Math.floor(rand() * palette.length)]).multiplyScalar(0.85 + rand() * 0.3);
      mesh.setColorAt(i, col);
    });
  };
  fill(canD, dec, ['#4f7a34', '#5d8a3a', '#6f8f3c', '#466f30', '#7a8f40']);
  fill(canC, con, ['#2f5a34', '#335f3a', '#28503a']);
  for (const mesh of [trunks, canD, canC]) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // boundary hedgerow with a gap for the drive on the south side
  const hedgeGeom = lumpy(new THREE.IcosahedronGeometry(1, 2), 2, 0.3);
  hedgeGeom.scale(1.15, 0.85, 0.85);
  hedgeGeom.translate(0, 0.75, 0);
  worldUV(hedgeGeom, 0.9);
  const hedgeSpots: [number, number, number][] = [];
  const H = HALF + 3.2;
  const jit = (): number => (rand() - 0.5) * 0.5;
  for (let t = -H; t <= H; t += 1.05) {
    hedgeSpots.push([t + jit(), -H + jit(), 0]);
    hedgeSpots.push([-H + jit(), t + jit(), Math.PI / 2]);
    hedgeSpots.push([H + jit(), t + jit(), Math.PI / 2]);
    if (Math.abs(t) > 4) hedgeSpots.push([t + jit(), H + jit(), 0]);
  }
  if (assets.vegetation.has('hedge')) {
    // authored 2 m hedge segments laid end to end along the boundary
    const segs: THREE.Matrix4[] = [];
    for (let t = -H + 1; t <= H - 1; t += 2) {
      const add = (x: number, z: number, r: number): void => {
        segs.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), r), new THREE.Vector3(1, 0.9 + rand() * 0.25, 1)));
      };
      add(t, -H, 0);
      add(-H, t, Math.PI / 2);
      add(H, t, Math.PI / 2);
      if (Math.abs(t) > 4) add(t, H, 0);
    }
    scatterAsset(group, 'hedge', segs, 0.01);
    hedgeSpots.length = 0;
  }
  const hedges = new THREE.InstancedMesh(hedgeGeom, hedgeMat, Math.max(1, hedgeSpots.length));
  hedges.count = hedgeSpots.length;
  hedgeSpots.forEach(([x, z, r], i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r + (rand() - 0.5) * 0.4);
    const s = 0.75 + rand() * 0.5;
    m.compose(v.set(x, -0.1, z), q, sc.set(s, 0.85 + rand() * 0.7, s * (0.8 + rand() * 0.3)));
    hedges.setMatrixAt(i, m);
    const pal = ['#3f6a2c', '#4b7432', '#36602a', '#55793a'];
    hedges.setColorAt(i, col.set(pal[Math.floor(rand() * pal.length)]).multiplyScalar(0.85 + rand() * 0.3));
  });
  hedges.castShadow = true;
  hedges.receiveShadow = true;
  group.add(hedges);

  return {
    group,
    update(time: number, wind: number) {
      swayUniforms.uTime.value = time;
      swayUniforms.uWind.value = wind;
    },
    dispose() {
      group.traverse((o) => {
        const mm = o as THREE.Mesh;
        if (mm.isMesh) mm.geometry.dispose();
      });
    },
  };
}
