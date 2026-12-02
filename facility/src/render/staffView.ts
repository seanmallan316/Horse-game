import * as THREE from 'three';
import type { Ctx } from '../core/context';
import type { Staff } from '../core/types';
import { createPersonRig, type PersonRig } from '../staff/staffModel';

/** Keeps staff character meshes in sync with state.staff. */
export class StaffView {
  readonly root = new THREE.Group();
  private vis = new Map<number, { staff: Staff; model: PersonRig }>();

  constructor(private ctx: Ctx) {
    ctx.bus.on('staffChanged', () => this.sync());
    this.sync();
  }

  sync(): void {
    const alive = new Set<number>();
    for (const s of this.ctx.state.staff) {
      alive.add(s.id);
      const v = this.vis.get(s.id);
      if (v) {
        v.staff = s;
        continue;
      }
      const model = createPersonRig(s.role, s.id);
      model.root.traverse((o) => (o.userData.staffId = s.id));
      this.root.add(model.root);
      this.vis.set(s.id, { staff: s, model });
    }
    for (const [id, v] of this.vis) {
      if (alive.has(id)) continue;
      this.root.remove(v.model.root);
      v.model.dispose();
      this.vis.delete(id);
    }
  }

  /** Id of the staff member under the ray, or 0. */
  pick(ray: THREE.Raycaster): number {
    const hits = ray.intersectObjects([...this.vis.values()].map((v) => v.model.root), true);
    return hits.length ? ((hits[0].object.userData.staffId as number) ?? 0) : 0;
  }

  private waveUntil = new Map<number, number>();

  /** The helper waves hello for a couple of seconds. */
  wave(id: number): void {
    this.waveUntil.set(id, performance.now() + 2600);
  }

  positionOf(id: number): THREE.Vector3 | null {
    return this.vis.get(id)?.model.root.position ?? null;
  }

  blobs(push: import('./blobShadows').BlobPush): void {
    for (const { model } of this.vis.values()) {
      const r = model.root;
      if (r.visible) push(r.position.x, 0, r.position.z, 0.8, 0.8, 0);
    }
  }

  update(dt: number, simScale: number): void {
    if (this.vis.size !== this.ctx.state.staff.length) this.sync();
    const now = performance.now();
    for (const { staff: s, model } of this.vis.values()) {
      model.root.position.set(s.x, 0.1, s.z);
      model.root.rotation.y = s.heading;
      const waving = (this.waveUntil.get(s.id) ?? 0) > now;
      model.pose = waving ? 'wave' : null;
      // a waving helper stops for a moment (animates even when the farm is paused)
      model.update(waving ? dt : dt * simScale, s.task === 'walking' && !waving, !waving && s.task === 'working' && s.job?.kind !== 'rest' && s.job?.kind !== 'coach', s.role === 'groom' && s.supplies > 0);
    }
  }
}
