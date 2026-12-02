import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { worldUV } from './materials';

/** Collects geometries per material and merges them into a few draw calls. */
export class Batch {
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

