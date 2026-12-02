import * as THREE from 'three';
import { gradeMaterial } from '../render/grade';
import { dirtTexture, grassTexture, roofTexture, sandTexture, woodTexture } from '../render/textures';

/** Shared, lazily-created materials for all structure factories. */
let mats: ReturnType<typeof build> | null = null;

function build() {
  return {
    siding: new THREE.MeshStandardMaterial({ map: woodTexture('#9a6438', 8, 'siding'), roughness: 0.86 }),
    sidingUpper: new THREE.MeshStandardMaterial({ map: woodTexture('#9a6438', 8, 'siding'), roughness: 0.86 }),
    door: new THREE.MeshStandardMaterial({ map: woodTexture('#6a3a1e', 5, 'door'), roughness: 0.7 }),
    trim: new THREE.MeshStandardMaterial({ color: '#efe8d6', roughness: 0.6 }),
    darkWood: new THREE.MeshStandardMaterial({ map: woodTexture('#5a3a22', 4, 'dark'), roughness: 0.85 }),
    fenceWood: new THREE.MeshStandardMaterial({ map: woodTexture('#a57a4c', 3, 'fence'), roughness: 0.9 }),
    roof: new THREE.MeshStandardMaterial({ map: roofTexture('#355a40'), roughness: 0.48, metalness: 0.35 }),
    roofTrim: new THREE.MeshStandardMaterial({ color: '#efe8d6', roughness: 0.6 }),
    concrete: new THREE.MeshStandardMaterial({ color: '#b8b0a2', roughness: 0.95 }),
    interior: new THREE.MeshStandardMaterial({ color: '#3a2816', roughness: 1 }),
    straw: new THREE.MeshStandardMaterial({ color: '#d8b964', roughness: 1 }),
    steel: new THREE.MeshStandardMaterial({ color: '#b9bcbf', metalness: 0.9, roughness: 0.32 }),
    brass: new THREE.MeshStandardMaterial({ color: '#c49a45', metalness: 0.92, roughness: 0.3 }),
    galvanised: new THREE.MeshStandardMaterial({ color: '#aeb3b5', metalness: 0.75, roughness: 0.45 }),
    sand: new THREE.MeshStandardMaterial({ map: sandTexture(), roughness: 1 }),
    dirt: new THREE.MeshStandardMaterial({ map: dirtTexture(), roughness: 1 }),
    lamp: new THREE.MeshStandardMaterial({ color: '#fff2c8', emissive: new THREE.Color('#ffc46b'), emissiveIntensity: 0, roughness: 0.4 }),
    hay: new THREE.MeshStandardMaterial({ color: '#cfae5c', roughness: 1 }),
    barnRed: new THREE.MeshStandardMaterial({ map: woodTexture('#8a3a26', 7, 'barnred'), roughness: 0.85 }),
    canopy: new THREE.MeshStandardMaterial({ map: roofTexture('#6f7b80'), roughness: 0.45, metalness: 0.5 }),
    canopyTrim: new THREE.MeshStandardMaterial({ color: '#e9e4d6', roughness: 0.6 }),
    turf: new THREE.MeshStandardMaterial({ map: grassTexture(), color: '#d6ecb6', roughness: 0.95 }),
    rubber: new THREE.MeshStandardMaterial({ color: '#2c2b2a', roughness: 0.85 }),
    rope: new THREE.MeshStandardMaterial({ color: '#f4f1e8', roughness: 0.8 }),
    green: new THREE.MeshStandardMaterial({ color: '#2f6a3c', roughness: 0.6 }),
    yellow: new THREE.MeshStandardMaterial({ color: '#e0b43a', roughness: 0.6 }),
    flower: new THREE.MeshStandardMaterial({ color: '#c8475a', roughness: 0.8 }),
    red: new THREE.MeshStandardMaterial({ color: '#a8322a', roughness: 0.6 }),
    white: new THREE.MeshStandardMaterial({ color: '#f2efe6', roughness: 0.6 }),
    blue: new THREE.MeshStandardMaterial({ color: '#2d5a8a', roughness: 0.55 }),
    water: new THREE.MeshStandardMaterial({ color: '#3d5f6a', roughness: 0.1, metalness: 0.2 }),
  };
}

export type MaterialSet = ReturnType<typeof build>;

export function materials(): MaterialSet {
  if (!mats) {
    mats = build();
    // name them (for grading / wet ground) and keep very pale ones from blowing out in the sun
    for (const [k, m] of Object.entries(mats)) {
      if (!m.name) m.name = k;
      gradeMaterial(m);
    }
  }
  return mats;
}

/** Ghost preview materials. */
export const ghostValid = new THREE.MeshBasicMaterial({ color: '#59d27a', transparent: true, opacity: 0.42, depthWrite: false });
export const ghostInvalid = new THREE.MeshBasicMaterial({ color: '#e0463a', transparent: true, opacity: 0.42, depthWrite: false });

/**
 * Re-project UVs of a geometry using a box (tri-planar) mapping in metres so all textures
 * keep a consistent texel density regardless of mesh size.
 */
export function worldUV(geom: THREE.BufferGeometry, scale = 0.5, offset = 0): THREE.BufferGeometry {
  const pos = geom.getAttribute('position');
  const nrm = geom.getAttribute('normal');
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = Math.abs(nrm.getX(i));
    const ny = Math.abs(nrm.getY(i));
    const nz = Math.abs(nrm.getZ(i));
    let u: number;
    let v: number;
    if (ny >= nx && ny >= nz) {
      u = x;
      v = z;
    } else if (nx >= nz) {
      u = z;
      v = y;
    } else {
      u = x;
      v = y;
    }
    uv[i * 2] = u * scale + offset;
    uv[i * 2 + 1] = v * scale;
  }
  geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geom;
}

/** Box helper: creates a mesh with world UVs, positioned and shadow-enabled. */
export function box(
  w: number,
  h: number,
  d: number,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  uvScale = 0.5,
): THREE.Mesh {
  const g = worldUV(new THREE.BoxGeometry(w, h, d), uvScale, x * 0.13);
  const m = new THREE.Mesh(g, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** Replace every material in a group with a ghost material (for placement previews). */
export function applyGhost(root: THREE.Object3D, mat: THREE.Material): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      m.material = mat;
      m.castShadow = false;
      m.receiveShadow = false;
    }
  });
}

/** Fade all stable roofs (cutaway) — opacity 1 = solid. Shared materials, so one call per frame. */
export function setRoofOpacity(opacity: number): void {
  const M = materials();
  const transparent = opacity < 0.99;
  for (const m of [M.roof, M.roofTrim, M.sidingUpper, ...extraRoofMats]) {
    if (m.transparent !== transparent) {
      m.transparent = transparent;
      m.depthWrite = !transparent;
      m.needsUpdate = true;
    }
    m.opacity = opacity;
  }
}

/** Covered dressage arena roof fades at a wider zoom range than barn roofs. */
export function setCanopyOpacity(opacity: number): void {
  const M = materials();
  const transparent = opacity < 0.99;
  for (const m of [M.canopy, M.canopyTrim]) {
    if (m.transparent !== transparent) {
      m.transparent = transparent;
      m.depthWrite = !transparent;
      m.needsUpdate = true;
    }
    m.opacity = opacity;
  }
}

/** Rain: darken and add sheen (lower roughness) to sand, dirt and turf. */
export function setGroundWetness(w: number): void {
  const M = materials();
  M.sand.color.setScalar(1 - 0.3 * w);
  M.sand.roughness = 1 - 0.5 * w;
  M.dirt.color.setScalar(1 - 0.3 * w);
  M.dirt.roughness = 1 - 0.55 * w;
  M.concrete.color.set('#b8b0a2').multiplyScalar(1 - 0.25 * w);
  M.concrete.roughness = 0.95 - 0.5 * w;
  M.turf.color.set('#d6ecb6').multiplyScalar(1 - 0.18 * w);
  for (const m of wetMats) {
    const base = (m.userData.baseColor as THREE.Color | undefined) ?? (m.userData.baseColor = m.color.clone());
    const baseR = (m.userData.baseRough as number | undefined) ?? (m.userData.baseRough = m.roughness);
    m.color.copy(base).multiplyScalar(1 - 0.28 * w);
    m.roughness = baseR * (1 - 0.6 * w);
  }
}

/** Ground-like materials of authored models (sand, grass, stone, tiles) that get wet in rain. */
const wetMats = new Set<THREE.MeshStandardMaterial>();
const WET_NAMES = /^(sand|grass|stone|tile|turf|dirt|gravel)/i;

/** Materials of authored (GLB) roof nodes, faded together with the procedural roofs. */
const extraRoofMats = new Set<THREE.Material>();
/** Emissive lamp materials (procedural + GLB) driven by the day/night cycle. */
const extraLampMats = new Set<THREE.MeshStandardMaterial>();
let lampLevel = 0;

/** A per-building copy of `orig`: if the original fades with the roof cutaway, so does the copy. */
export function trackCopy(orig: THREE.Material, copy: THREE.Material): void {
  const M = materials();
  if (extraRoofMats.has(orig) || orig === M.roof || orig === M.sidingUpper || orig === M.roofTrim) extraRoofMats.add(copy);
  if (extraLampMats.has(orig as THREE.MeshStandardMaterial)) extraLampMats.add(copy as THREE.MeshStandardMaterial);
}

export function setLampLevel(v: number): void {
  lampLevel = v;
  materials().lamp.emissiveIntensity = v;
  for (const m of extraLampMats) m.emissiveIntensity = v * 0.55;
}

/** Register a GLB structure's roof/lamp materials (call once per placed building). */
export function registerStructureMaterials(roofParts: THREE.Object3D[], lamps: THREE.Object3D[], root?: THREE.Object3D): void {
  root?.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    for (const mat of ([] as THREE.Material[]).concat(m.material)) {
      if ((mat as THREE.MeshStandardMaterial).isMeshStandardMaterial && WET_NAMES.test(mat.name)) wetMats.add(mat as THREE.MeshStandardMaterial);
    }
  });
  for (const r of roofParts) {
    r.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) for (const mat of ([] as THREE.Material[]).concat(m.material)) extraRoofMats.add(mat);
    });
  }
  for (const l of lamps) {
    l.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      for (const mat of ([] as THREE.Material[]).concat(m.material)) {
        const sm = mat as THREE.MeshStandardMaterial;
        if (!sm.isMeshStandardMaterial || sm === materials().lamp) continue;
        sm.emissive.set('#ffb35c');
        sm.emissiveIntensity = lampLevel * 0.55;
        extraLampMats.add(sm);
      }
    });
  }
}

export function unregisterStructureMaterials(root: THREE.Object3D): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    for (const mat of ([] as THREE.Material[]).concat(m.material)) {
      extraRoofMats.delete(mat);
      wetMats.delete(mat as THREE.MeshStandardMaterial);
      extraLampMats.delete(mat as THREE.MeshStandardMaterial);
    }
  });
}
