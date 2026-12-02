import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Draw-call saver for the toy-style authored models: every flat-coloured material (no textures,
 * opaque, not emissive) becomes a vertex colour, and all those meshes are merged into one mesh per
 * (roughness, metalness, side, shadow flags) that shares a single material across the whole farm.
 */
const shared = new Map<string, THREE.MeshStandardMaterial>();

/** `set`: scenery and characters use separate materials (only scenery gets winter snow caps). */
function sharedMaterial(r: number, m: number, side: THREE.Side, set = 'static'): THREE.MeshStandardMaterial {
  const key = `${set}|${r}|${m}|${side}`;
  let mat = shared.get(key);
  if (!mat) {
    mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: r, metalness: m, side });
    mat.name = 'merged';
    shared.set(key, mat);
  }
  return mat;
}

/** Can this material be baked into vertex colours? */
export function isFlat(mat: THREE.Material): boolean {
  const s = mat as THREE.MeshStandardMaterial;
  if (!s.isMeshStandardMaterial || s.transparent || s.map || s.emissiveMap || s.alphaMap || s.normalMap) return false;
  if (s.emissive && s.emissive.getHex() !== 0 && s.emissiveIntensity > 0) return false;
  if (s.vertexColors || s.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) return false;
  return true;
}

/**
 * Merge the flat-coloured meshes under `root` (except those `keep` says to leave alone, and their
 * subtrees) into a few vertex-coloured meshes added to `root`. Returns how many meshes were merged.
 */
export function mergeByColour(root: THREE.Object3D, keep: (o: THREE.Object3D) => boolean): number {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map<string, { mat: THREE.MeshStandardMaterial; cast: boolean; recv: boolean; geoms: THREE.BufferGeometry[]; meshes: THREE.Mesh[] }>();
  const visit = (o: THREE.Object3D): void => {
    if (o !== root && keep(o)) return;
    for (const c of [...o.children]) visit(c);
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m as THREE.SkinnedMesh).isSkinnedMesh || (m as THREE.InstancedMesh).isInstancedMesh || Array.isArray(m.material) || !m.visible) return;
    const mat = m.material as THREE.MeshStandardMaterial;
    if (!isFlat(mat)) return;
    const r = Math.round(mat.roughness * 10) / 10;
    const mt = Math.round(mat.metalness * 10) / 10;
    const key = `${r}|${mt}|${mat.side}|${m.castShadow}|${m.receiveShadow}`;
    let b = buckets.get(key);
    if (!b) buckets.set(key, (b = { mat: sharedMaterial(r, mt, mat.side), cast: m.castShadow, recv: m.receiveShadow, geoms: [], meshes: [] }));
    let g = m.geometry.clone();
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
    if (g.index) g = g.toNonIndexed();
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal'].includes(name)) g.deleteAttribute(name);
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const n = g.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    const c = mat.color;
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    b.geoms.push(g);
    b.meshes.push(m);
  };
  visit(root);
  let merged = 0;
  for (const b of buckets.values()) {
    if (b.meshes.length < 2) continue;
    const geo = mergeGeometries(b.geoms, false);
    if (!geo) continue;
    for (const m of b.meshes) m.removeFromParent();
    const mesh = new THREE.Mesh(geo, b.mat);
    mesh.castShadow = b.cast;
    mesh.receiveShadow = b.recv;
    mesh.name = 'merged';
    root.add(mesh);
    merged += b.meshes.length;
  }
  return merged;
}

/**
 * Same idea for skinned characters (people, farm animals): the flat-coloured primitives of one
 * skinned mesh (they share a skeleton) become a single vertex-coloured SkinnedMesh.
 */
export function mergeSkinned(root: THREE.Object3D, skip: (m: THREE.SkinnedMesh) => boolean = () => false): number {
  const groups = new Map<string, THREE.SkinnedMesh[]>();
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh || Array.isArray(m.material) || !m.parent || !isFlat(m.material) || skip(m)) return;
    const mat = m.material as THREE.MeshStandardMaterial;
    const key = `${m.parent.uuid}|${m.skeleton.bones[0]?.uuid}|${Math.round(mat.roughness * 10)}|${Math.round(mat.metalness * 10)}|${m.castShadow}`;
    let l = groups.get(key);
    if (!l) groups.set(key, (l = []));
    l.push(m);
  });
  let merged = 0;
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const first = list[0];
    const geoms: THREE.BufferGeometry[] = [];
    for (const m of list) {
      let g = m.geometry.clone();
      if (g.index) g = g.toNonIndexed();
      for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'skinIndex', 'skinWeight'].includes(name)) g.deleteAttribute(name);
      // primitives of one glTF mesh share the node transform; bake any difference
      if (!m.matrix.equals(first.matrix)) g.applyMatrix4(new THREE.Matrix4().copy(first.matrix).invert().multiply(m.matrix));
      const n = g.getAttribute('position').count;
      const col = new Float32Array(n * 3);
      const c = (m.material as THREE.MeshStandardMaterial).color;
      for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geoms.push(g);
    }
    const geo = mergeGeometries(geoms, false);
    if (!geo) continue;
    const mat0 = first.material as THREE.MeshStandardMaterial;
    geo.userData.owned = true; // unique to this rig: freed by disposeOwned()
    const sm = new THREE.SkinnedMesh(geo, sharedMaterial(Math.round(mat0.roughness * 10) / 10, Math.round(mat0.metalness * 10) / 10, mat0.side, 'char'));
    sm.name = first.name;
    sm.position.copy(first.position);
    sm.quaternion.copy(first.quaternion);
    sm.scale.copy(first.scale);
    sm.castShadow = first.castShadow;
    sm.receiveShadow = first.receiveShadow;
    sm.frustumCulled = first.frustumCulled;
    sm.bind(first.skeleton, first.bindMatrix);
    first.parent!.add(sm);
    for (const m of list) m.removeFromParent();
    merged += list.length;
  }
  return merged;
}

/**
 * Free the GPU resources a character rig owns when it is removed: its skeleton's bone texture and
 * any geometry / material flagged userData.owned (merged skins, tinted copies, tap targets).
 * Geometry shared with the loaded asset is left alone.
 */
export function disposeOwned(root: THREE.Object3D): void {
  const skeletons = new Set<THREE.Skeleton>();
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (m.isSkinnedMesh && m.skeleton) skeletons.add(m.skeleton);
    if (!m.isMesh) return;
    if (m.geometry?.userData.owned) m.geometry.dispose();
    for (const mat of ([] as THREE.Material[]).concat(m.material)) if (mat?.userData.owned) mat.dispose();
  });
  for (const s of skeletons) s.dispose();
}
