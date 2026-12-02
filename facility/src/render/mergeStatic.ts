import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Merge the static direct mesh children of `parent` into one mesh per (material, shadow flags)
 * to cut draw calls. Meshes in `keep` (animated doors, tinted straw, lamps...) are left alone.
 */
export function mergeStatic(parent: THREE.Object3D, keep: Set<THREE.Object3D>): void {
  const buckets = new Map<string, { mat: THREE.Material; cast: boolean; recv: boolean; geoms: THREE.BufferGeometry[]; meshes: THREE.Mesh[] }>();
  for (const child of parent.children) {
    const m = child as THREE.Mesh;
    if (!m.isMesh || keep.has(m) || Array.isArray(m.material) || (m as THREE.InstancedMesh).isInstancedMesh || m.name.startsWith('lamp')) continue;
    if (m.children.length) continue;
    const key = `${m.material.uuid}|${m.castShadow}|${m.receiveShadow}|${m.renderOrder}`;
    let b = buckets.get(key);
    if (!b) buckets.set(key, (b = { mat: m.material, cast: m.castShadow, recv: m.receiveShadow, geoms: [], meshes: [] }));
    m.updateMatrix();
    let g = m.geometry.clone();
    g.applyMatrix4(m.matrix);
    if (g.index) g = g.toNonIndexed();
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2));
    b.geoms.push(g);
    b.meshes.push(m);
  }
  for (const b of buckets.values()) {
    if (b.meshes.length < 2) continue;
    const merged = mergeGeometries(b.geoms, false);
    if (!merged) continue;
    for (const m of b.meshes) {
      parent.remove(m);
      m.geometry.dispose();
    }
    const mesh = new THREE.Mesh(merged, b.mat);
    mesh.castShadow = b.cast;
    mesh.receiveShadow = b.recv;
    parent.add(mesh);
  }
}

/** Apply mergeStatic to a structure group and its roof / canopy sub-groups. */
export function mergeStructure(group: THREE.Group, keep: THREE.Object3D[]): void {
  const k = new Set(keep);
  mergeStatic(group, k);
  for (const child of group.children) if (child.type === 'Group' && !k.has(child)) mergeStatic(child, k);
}
