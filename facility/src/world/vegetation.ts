import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HALF } from '../core/constants';
import { mulberry32, valueNoise } from '../core/rng';
import { foliageTexture, woodTexture } from '../render/textures';
import { worldUV } from '../structures/materials';
import { heightAt } from './terrain';

export interface Vegetation {
  group: THREE.Group;
  update(time: number, wind: number): void;
  dispose(): void;
}

const swayUniforms = { uTime: { value: 0 }, uWind: { value: 0.5 } };

/** Adds an instanced wind-sway deformation to a standard material (vertex shader). */
function addSway(mat: THREE.MeshStandardMaterial, strength: number, pivotY: number): void {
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

  const dec = spots.filter((s) => s.type === 0);
  const con = spots.filter((s) => s.type === 1);
  const trunks = new THREE.InstancedMesh(trunkGeom, barkMat, spots.length);
  const canD = new THREE.InstancedMesh(decid, leafMat, Math.max(1, dec.length));
  const canC = new THREE.InstancedMesh(conifer, pineMat, Math.max(1, con.length));
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const col = new THREE.Color();
  const v = new THREE.Vector3();
  const sc = new THREE.Vector3();
  spots.forEach((p, i) => {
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
  for (let t = -H; t <= H; t += 1.6) {
    hedgeSpots.push([t, -H, 0]);
    hedgeSpots.push([-H, t, Math.PI / 2]);
    hedgeSpots.push([H, t, Math.PI / 2]);
    if (Math.abs(t) > 4) hedgeSpots.push([t, H, 0]);
  }
  const hedges = new THREE.InstancedMesh(hedgeGeom, hedgeMat, hedgeSpots.length);
  hedgeSpots.forEach(([x, z, r], i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r + (rand() - 0.5) * 0.4);
    const s = 0.9 + rand() * 0.3;
    m.compose(v.set(x, 0, z), q, sc.set(s, 0.9 + rand() * 0.45, s));
    hedges.setMatrixAt(i, m);
    hedges.setColorAt(i, col.set(rand() < 0.5 ? '#3f6a2c' : '#4b7432').multiplyScalar(0.9 + rand() * 0.2));
  });
  hedges.castShadow = true;
  hedges.receiveShadow = true;
  group.add(hedges);

  // gravel drive out of the south gap
  const drive = new THREE.Mesh(
    worldUV(new THREE.PlaneGeometry(5, 60).rotateX(-Math.PI / 2), 0.25),
    new THREE.MeshStandardMaterial({ color: '#b9a888', roughness: 1 }),
  );
  drive.position.set(0, 0.02, H + 30);
  drive.receiveShadow = true;
  // follow the hills roughly by tilting the far part out of sight: keep short & flat
  drive.scale.z = 0.25;
  drive.position.z = H + 7.5;
  group.add(drive);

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
