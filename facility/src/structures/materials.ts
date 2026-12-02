import * as THREE from 'three';
import { dirtTexture, roofTexture, sandTexture, woodTexture } from '../render/textures';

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
    red: new THREE.MeshStandardMaterial({ color: '#a8322a', roughness: 0.6 }),
    white: new THREE.MeshStandardMaterial({ color: '#f2efe6', roughness: 0.6 }),
    blue: new THREE.MeshStandardMaterial({ color: '#2d5a8a', roughness: 0.55 }),
    water: new THREE.MeshStandardMaterial({ color: '#3d5f6a', roughness: 0.1, metalness: 0.2 }),
  };
}

export type MaterialSet = ReturnType<typeof build>;

export function materials(): MaterialSet {
  if (!mats) mats = build();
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
  for (const m of [M.roof, M.roofTrim, M.sidingUpper]) {
    if (m.transparent !== transparent) {
      m.transparent = transparent;
      m.depthWrite = !transparent;
      m.needsUpdate = true;
    }
    m.opacity = opacity;
  }
}
