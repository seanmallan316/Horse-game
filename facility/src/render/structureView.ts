import * as THREE from 'three';
import type { Ctx } from '../core/context';
import type { Structure } from '../core/types';
import { cellOf, footprintCenter, gridToWorld, rotY } from '../grid/grid';
import { createArena } from '../structures/arena';
import { createPathTile } from '../structures/path';
import { createStable } from '../structures/stable';
import { setRoofOpacity } from '../structures/materials';

interface StructView {
  structure: Structure;
  group: THREE.Group;
  doors: THREE.Object3D[];
  doorAngles: number[];
  roof: THREE.Group | null;
}

/** Factory dispatch: one module per structure kind. */
export function buildStructureMesh(kind: Structure['kind']): { group: THREE.Group; doors: THREE.Object3D[]; roof: THREE.Group | null } {
  if (kind === 'stable') return createStable();
  return { group: createArena(), doors: [], roof: null };
}

export function placeObject(obj: THREE.Object3D, s: Pick<Structure, 'kind' | 'gx' | 'gz' | 'rot'>): void {
  const c = footprintCenter(s.kind, s.gx, s.gz, s.rot);
  obj.position.set(c.x, 0, c.z);
  obj.rotation.y = rotY(s.rot);
}

/** Keeps structure and path meshes in sync with GameState. Read-only w.r.t. state. */
export class StructureView {
  readonly root = new THREE.Group();
  private views = new Map<number, StructView>();
  private paths = new Map<number, { mesh: THREE.Mesh; mask: number }>();
  private pathRoot = new THREE.Group();
  private roofOpacity = 1;
  private roofShadows: boolean | null = null;

  constructor(private ctx: Ctx) {
    this.root.add(this.pathRoot);
    ctx.bus.on('structuresChanged', () => this.syncStructures());
    ctx.bus.on('pathsChanged', () => this.syncPaths());
    this.syncStructures();
    this.syncPaths();
  }

  syncStructures(): void {
    const alive = new Set<number>();
    for (const s of this.ctx.state.structures) {
      alive.add(s.id);
      if (this.views.has(s.id)) continue;
      const { group, doors, roof } = buildStructureMesh(s.kind);
      placeObject(group, s);
      group.userData.structureId = s.id;
      this.root.add(group);
      this.views.set(s.id, { structure: s, group, doors, doorAngles: doors.map(() => 0), roof });
      this.roofShadows = null;
    }
    for (const [id, v] of this.views) {
      if (alive.has(id)) continue;
      this.root.remove(v.group);
      v.group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.geometry.dispose();
      });
      this.views.delete(id);
    }
  }

  syncPaths(): void {
    const grid = this.ctx.grid;
    const alive = new Set(this.ctx.state.paths);
    for (const [i, p] of this.paths) {
      if (!alive.has(i)) {
        this.pathRoot.remove(p.mesh);
        p.mesh.geometry.dispose();
        this.paths.delete(i);
      }
    }
    for (const i of alive) {
      const c = cellOf(i);
      const mask = grid.pathMask(c.gx, c.gz);
      const existing = this.paths.get(i);
      if (existing && existing.mask === mask) continue;
      if (existing) {
        this.pathRoot.remove(existing.mesh);
        existing.mesh.geometry.dispose();
      }
      const w = gridToWorld(c.gx, c.gz);
      const mesh = createPathTile(mask, w.x, w.z);
      this.pathRoot.add(mesh);
      this.paths.set(i, { mesh, mask });
    }
  }

  /** Animate stall doors: open while the stall's horse is out. */
  update(dt: number, camDist = 100): void {
    // roof cutaway when the camera is close, so stalls and horses stay visible
    const t = Math.min(1, Math.max(0, (camDist - 24) / 18));
    const target = 0.12 + 0.88 * t * t * (3 - 2 * t);
    this.roofOpacity += (target - this.roofOpacity) * Math.min(1, dt * 4);
    setRoofOpacity(this.roofOpacity > 0.985 ? 1 : this.roofOpacity);
    // in cutaway mode the roof stops casting shadows so the stalls are sunlit
    const cast = this.roofOpacity > 0.5;
    if (cast !== this.roofShadows) {
      this.roofShadows = cast;
      for (const v of this.views.values()) v.roof?.traverse((o) => ((o as THREE.Mesh).castShadow = cast));
    }
    const horses = this.ctx.state.horses;
    for (const v of this.views.values()) {
      if (!v.doors.length) continue;
      v.doors.forEach((d, k) => {
        const h = horses.find((x) => x.stableId === v.structure.id && x.stall === k);
        const near = h && h.task !== 'resting';
        const goal = near ? -Math.PI * 0.9 : 0;
        v.doorAngles[k] += (goal - v.doorAngles[k]) * Math.min(1, dt * 5);
        d.rotation.y = v.doorAngles[k];
      });
    }
  }

  structureGroup(id: number): THREE.Group | undefined {
    return this.views.get(id)?.group;
  }
}
