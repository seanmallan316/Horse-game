import * as THREE from 'three';
import type { Ctx } from '../core/context';
import type { Horse, Surface } from '../core/types';
import { localToWorld } from '../grid/grid';
import { HorseModel, type HorseRig } from '../horses/horseModel';
import { GltfHorse } from '../horses/gltfHorse';
import { assets } from '../assets/assets';
import { createPersonRig } from '../staff/staffModel';
import { lungeCenterLocal, structureById } from '../horses/horseAI';
import { FOAL_GROW_DAYS } from '../core/constants';

interface HorseVis {
  horse: Horse;
  model: HorseRig;
  trainer: THREE.Object3D;
  trainerRig: import('../staff/staffModel').PersonRig | null;
  line: THREE.Line;
}

export interface FootfallInfo {
  x: number;
  z: number;
  surface: Surface;
  gaitFast: boolean;
  heading: number;
  front: boolean;
}

function createTrainer(): THREE.Group {
  const g = new THREE.Group();
  const jacket = new THREE.MeshStandardMaterial({ color: '#2f4a32', roughness: 0.8 });
  const breeches = new THREE.MeshStandardMaterial({ color: '#e9e2cf', roughness: 0.8 });
  const boots = new THREE.MeshStandardMaterial({ color: '#1d1410', roughness: 0.4 });
  const skin = new THREE.MeshStandardMaterial({ color: '#d9a882', roughness: 0.7 });
  const helmet = new THREE.MeshStandardMaterial({ color: '#1c2230', roughness: 0.35 });
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    g.add(mesh);
    return mesh;
  };
  for (const s of [-1, 1]) {
    add(new THREE.CylinderGeometry(0.07, 0.06, 0.45, 6), boots, s * 0.1, 0.23, 0);
    add(new THREE.CylinderGeometry(0.08, 0.07, 0.42, 6), breeches, s * 0.1, 0.65, 0);
  }
  add(new THREE.CapsuleGeometry(0.17, 0.4, 4, 8), jacket, 0, 1.12, 0);
  add(new THREE.SphereGeometry(0.11, 10, 8), skin, 0, 1.58, 0);
  add(new THREE.SphereGeometry(0.125, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), helmet, 0, 1.61, 0);
  const arm = add(new THREE.CylinderGeometry(0.05, 0.045, 0.55, 6), jacket, 0.22, 1.2, 0.15);
  arm.rotation.x = -1.1;
  const whip = add(new THREE.CylinderGeometry(0.01, 0.01, 1.4, 4), boots, -0.25, 1.2, 0.3);
  whip.rotation.x = -0.9;
  g.visible = false;
  return g;
}

/** Keeps horse meshes in sync with state and drives their animation. */
export class HorseView {
  readonly root = new THREE.Group();
  private vis = new Map<number, HorseVis>();
  private ring: THREE.Mesh;
  selectedId = 0;
  onFootfall: ((f: FootfallInfo) => void) | null = null;
  private tmp = new THREE.Vector3();

  constructor(private ctx: Ctx) {
    ctx.bus.on('horsesChanged', () => this.sync());
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(1.1, 1.3, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#e8c46a', transparent: true, opacity: 0.85, depthWrite: false }),
    );
    this.ring.visible = false;
    this.ring.renderOrder = 4;
    this.root.add(this.ring);
    this.sync();
  }

  sync(): void {
    const alive = new Set<number>();
    for (const h of this.ctx.state.horses) {
      alive.add(h.id);
      const existing = this.vis.get(h.id);
      if (existing) {
        existing.horse = h;
        continue;
      }
      const model: HorseRig = assets.horse ? new GltfHorse(assets.horse, h) : new HorseModel(h);
      model.root.userData.horseId = h.id;
      model.root.traverse((o) => (o.userData.horseId = h.id));
      model.root.position.set(h.x, 0, h.z);
      model.root.rotation.y = h.heading;
      const trainerRig = assets.person ? createPersonRig('trainer', h.id + 3) : null;
      const trainer = trainerRig ? trainerRig.root : createTrainer();
      trainer.visible = false;
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
        new THREE.LineBasicMaterial({ color: '#f3ead7' }),
      );
      line.visible = false;
      line.frustumCulled = false;
      this.root.add(model.root, trainer, line);
      const v: HorseVis = { horse: h, model, trainer, trainerRig, line };
      model.onFootfall = (_leg, front) => {
        if (!this.onFootfall) return;
        const hh = v.horse;
        model.hoofWorld(_leg, this.tmp);
        this.onFootfall({ x: this.tmp.x, z: this.tmp.z, surface: hh.surface, gaitFast: hh.gait === 'canter' || hh.gait === 'trot', front, heading: hh.heading });
      };
      this.vis.set(h.id, v);
    }
    for (const [id, v] of this.vis) {
      if (alive.has(id)) continue;
      this.root.remove(v.model.root, v.trainer, v.line);
      v.model.dispose();
      this.vis.delete(id);
    }
  }

  update(dt: number, simScale: number): void {
    for (const v of this.vis.values()) {
      const h = v.horse;
      const lift = h.jumpT > 0 ? Math.sin(h.jumpT * Math.PI) * 1.05 : 0;
      v.model.root.position.set(h.x, 0.02 + lift, h.z);
      v.model.root.rotation.y = h.heading;
      v.model.jump = h.jumpT;
      const grow = h.growDays > 0 ? 1 - h.growDays / FOAL_GROW_DAYS : 1;
      const sc = 0.6 + 0.4 * grow;
      v.model.root.scale.setScalar(sc);
      // gentle lean into lunging circles
      v.model.root.rotation.z = h.task === 'training' && h.gait === 'canter' ? (h.lane === 1 ? 0.06 : -0.06) : 0;
      v.model.setTack(h.task === 'toArena' || h.task === 'training');
      v.model.update(dt, h.gait, simScale);

      const lunging = h.task === 'training' && h.trainMode === 'lunge' && h.routeIdx >= h.route.length && structureById(this.ctx, h.arenaId)?.kind === 'arena';
      v.trainer.visible = lunging;
      if (lunging) v.trainerRig?.update(dt * simScale, false, false);
      v.line.visible = lunging;
      if (lunging) {
        const arena = structureById(this.ctx, h.arenaId);
        if (arena) {
          const c = lungeCenterLocal(h.lane);
          const w = localToWorld(arena, c.x, c.z);
          v.trainer.position.set(w.x, 0.12, w.z);
          v.trainer.rotation.y = Math.atan2(h.x - w.x, h.z - w.z);
          const head = this.tmp.set(h.x + Math.sin(h.heading) * 1.1, 1.75, h.z + Math.cos(h.heading) * 1.1);
          const pos = v.line.geometry.getAttribute('position') as THREE.BufferAttribute;
          const hx = w.x + Math.sin(v.trainer.rotation.y) * 0.45;
          const hz = w.z + Math.cos(v.trainer.rotation.y) * 0.45;
          pos.setXYZ(0, hx, 1.05, hz);
          pos.setXYZ(1, head.x, 1.35, head.z);
          pos.needsUpdate = true;
        }
      }
    }
    const sel = this.selectedId ? this.vis.get(this.selectedId) : undefined;
    this.ring.visible = !!sel;
    if (sel) {
      this.ring.position.set(sel.horse.x, 0.08, sel.horse.z);
      const s = 1 + Math.sin(performance.now() * 0.005) * 0.05;
      this.ring.scale.set(s, 1, s);
    }
  }

  /** Returns the id of the horse under the ray, or 0. */
  pick(ray: THREE.Raycaster): number {
    const roots = [...this.vis.values()].map((v) => v.model.root);
    const hits = ray.intersectObjects(roots, true);
    return hits.length ? (hits[0].object.userData.horseId as number) ?? 0 : 0;
  }

  positionOf(id: number): THREE.Vector3 | null {
    const v = this.vis.get(id);
    return v ? v.model.root.position : null;
  }
}
