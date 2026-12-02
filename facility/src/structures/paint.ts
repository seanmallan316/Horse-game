import * as THREE from 'three';
import type { StructureKind } from '../core/types';
import { materials, trackCopy } from './materials';

/** Buildings kids can paint. */
export const PAINTABLE = new Set<StructureKind>(['stable', 'feedbarn', 'washbay', 'breeding', 'coop', 'hutch', 'goatpen']);

export const WALL_COLOURS = ['#c8432f', '#f2a7c3', '#7fb3e8', '#f6d55c', '#8fd18a', '#b89be6', '#f4efe2', '#8a5a3c'];
export const ROOF_COLOURS = ['#355a40', '#2f4f7a', '#8c2f2f', '#5a5a66', '#e07a3c', '#6b4aa0', '#e7c64a', '#2d8f8a'];

/** Material names (authored GLB) or procedural materials that count as "walls" / "roof". */
const WALL_NAMES = /^(barn_red|wall|lav|sky|butter)$/i;
const ROOF_NAMES = /^(roof|roof_.*)$/i;

/**
 * Recolour one building's walls and roof. Materials are cloned for this building the first time so
 * other buildings keep their colours; the original colour is remembered for "Like new".
 */
export function applyPaint(group: THREE.Object3D, paint: { wall?: string | null; roof?: string | null } | undefined): void {
  const M = materials();
  const procWalls = new Set<THREE.Material>([M.barnRed, M.siding, M.sidingUpper]);
  const procRoof = new Set<THREE.Material>([M.roof]);
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const list = ([] as THREE.Material[]).concat(mesh.material);
    let changed = false;
    const out = list.map((mat) => {
      const sm = mat as THREE.MeshStandardMaterial;
      if (!sm.isMeshStandardMaterial) return mat;
      const isWall = sm.userData.paintPart === 'wall' || procWalls.has(sm) || WALL_NAMES.test(sm.name);
      const isRoof = sm.userData.paintPart === 'roof' || procRoof.has(sm) || ROOF_NAMES.test(sm.name);
      if (!isWall && !isRoof) return mat;
      let m = sm;
      if (!sm.userData.paintOwned) {
        // first paint: give this building its own copy (shared procedural materials stay untouched)
        m = sm.clone();
        m.userData = { paintOwned: true, paintPart: isWall ? 'wall' : 'roof', base: sm.color.clone(), hasMap: !!sm.map };
        trackCopy(sm, m);
        changed = true;
      }
      const want = isWall ? paint?.wall : paint?.roof;
      const base = m.userData.base as THREE.Color;
      if (want) {
        m.color.set(want);
        // textured materials multiply their texture, so lift the colour a little to stay bright
        if (m.userData.hasMap) m.color.multiplyScalar(1.35);
      } else m.color.copy(base);
      return m;
    });
    if (changed) mesh.material = Array.isArray(mesh.material) ? out : out[0];
  });
}
