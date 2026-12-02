import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { DecorKind } from '../core/types';
import { createDecor } from '../structures/decor';
import { registerStructureMaterials } from '../structures/materials';
import { mergeByColour } from './colorMerge';

interface Proto {
  batches: { geom: THREE.BufferGeometry; mat: THREE.Material; cast: boolean }[];
  meshes: THREE.InstancedMesh[];
  /** lamp positions in the decoration's own space (for the night-time point lights) */
  lamps: THREE.Vector3[];
  capacity: number;
}

const WET_OR_LAMP = /^(lamp|glass|water|sand|grass|stone|tile|turf|dirt|gravel)/i;

/**
 * All placed decorations of one kind share a handful of InstancedMeshes (one per material) instead
 * of a separate copy of every mesh, which is most of the draw calls on a well-decorated farm.
 * Each decoration keeps an empty group (for placement, picking, lamp markers and hiding).
 */
export class DecorInstancer {
  readonly group = new THREE.Group();
  private protos = new Map<DecorKind, Proto>();
  private sig = '';
  private m = new THREE.Matrix4();
  private zero = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor() {
    this.group.name = 'decor-instances';
  }

  /** Lamp marker positions (local) for a decoration kind. */
  lampsOf(kind: DecorKind): THREE.Vector3[] {
    return this.proto(kind).lamps;
  }

  private proto(kind: DecorKind): Proto {
    let p = this.protos.get(kind);
    if (p) return p;
    const built = createDecor(kind);
    const root = built.group;
    if (built.lamps?.length) registerStructureMaterials([], built.lamps, root);
    else registerStructureMaterials([], [], root);
    root.updateMatrixWorld(true);
    const lamps = (built.lamps ?? []).map((l) => l.getWorldPosition(new THREE.Vector3()));
    // bake flat colours first so most decorations become one or two batches
    mergeByColour(root, (o) => WET_OR_LAMP.test(o.name) || (!!(o as THREE.Mesh).isMesh && WET_OR_LAMP.test(((o as THREE.Mesh).material as THREE.Material).name ?? '')));
    root.updateMatrixWorld(true);
    const byMat = new Map<THREE.Material, { geoms: THREE.BufferGeometry[]; cast: boolean }>();
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || Array.isArray(m.material)) return;
      let g = m.geometry.clone();
      g.applyMatrix4(m.matrixWorld);
      if (g.index) g = g.toNonIndexed();
      const keepColor = !!g.getAttribute('color');
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', ...(keepColor ? ['color'] : [])].includes(k)) g.deleteAttribute(k);
      let e = byMat.get(m.material);
      if (!e) byMat.set(m.material, (e = { geoms: [], cast: m.castShadow }));
      e.geoms.push(g);
    });
    const batches: Proto['batches'] = [];
    for (const [mat, e] of byMat) {
      // all geometries of one material must share the same attributes to merge
      const names = Object.keys(e.geoms[0].attributes).sort().join();
      const same = e.geoms.filter((g) => Object.keys(g.attributes).sort().join() === names);
      const geom = same.length === 1 ? same[0] : mergeGeometries(same);
      if (geom) batches.push({ geom, mat, cast: e.cast });
    }
    p = { batches, meshes: [], lamps, capacity: 0 };
    this.protos.set(kind, p);
    return p;
  }

  private ensure(p: Proto, n: number): void {
    if (n <= p.capacity) return;
    for (const im of p.meshes) {
      this.group.remove(im);
      im.dispose();
    }
    p.capacity = Math.max(16, 2 ** Math.ceil(Math.log2(n)));
    p.meshes = p.batches.map((b) => {
      const im = new THREE.InstancedMesh(b.geom, b.mat, p.capacity);
      im.castShadow = b.cast;
      im.receiveShadow = true;
      im.count = 0;
      im.frustumCulled = false;
      this.group.add(im);
      return im;
    });
  }

  /** Refresh instance matrices when decorations are added, removed, moved or hidden. */
  update(items: { id: number; kind: DecorKind; group: THREE.Object3D }[]): void {
    let sig = '';
    for (const it of items) sig += `${it.id}${it.group.visible ? 'v' : 'h'},`;
    if (sig === this.sig) return;
    this.sig = sig;
    const byKind = new Map<DecorKind, THREE.Object3D[]>();
    for (const it of items) {
      let l = byKind.get(it.kind);
      if (!l) byKind.set(it.kind, (l = []));
      l.push(it.group);
    }
    for (const [kind, p] of this.protos) if (!byKind.has(kind)) for (const im of p.meshes) im.count = 0;
    for (const [kind, groups] of byKind) {
      const p = this.proto(kind);
      this.ensure(p, groups.length);
      for (const im of p.meshes) {
        groups.forEach((g, i) => {
          g.updateMatrix();
          im.setMatrixAt(i, g.visible ? g.matrix : this.zero);
        });
        im.count = groups.length;
        im.instanceMatrix.needsUpdate = true;
      }
    }
    void this.m;
  }
}
