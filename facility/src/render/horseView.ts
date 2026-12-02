import * as THREE from 'three';
import type { Ctx } from '../core/context';
import type { Horse, Surface } from '../core/types';
import { localToWorld } from '../grid/grid';
import { HorseModel, type HorseRig } from '../horses/horseModel';
import { GltfHorse, horseFx } from '../horses/gltfHorse';
import { lookSig } from '../horses/wardrobe';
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
  lastJump: number;
  hoverK: number;
  sig: string;
  sparkleT: number;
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

/** Selection ring: a soft golden circle with little hearts and stars around it. */
function ringTexture(): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const cx = S / 2;
  const grd = g.createRadialGradient(cx, cx, S * 0.28, cx, cx, S * 0.44);
  grd.addColorStop(0, 'rgba(255,214,90,0)');
  grd.addColorStop(0.55, 'rgba(255,214,90,0.85)');
  grd.addColorStop(1, 'rgba(255,214,90,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, S, S);
  const heart = (x: number, y: number, r: number, col: string): void => {
    g.fillStyle = col;
    g.beginPath();
    g.moveTo(x, y + r * 0.9);
    g.bezierCurveTo(x - r * 1.4, y - r * 0.2, x - r * 0.6, y - r * 1.2, x, y - r * 0.35);
    g.bezierCurveTo(x + r * 0.6, y - r * 1.2, x + r * 1.4, y - r * 0.2, x, y + r * 0.9);
    g.fill();
  };
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const x = cx + Math.cos(a) * S * 0.37;
    const y = cx + Math.sin(a) * S * 0.37;
    if (i % 2) heart(x, y, 11, '#ff5c8a');
    else {
      g.fillStyle = '#fff59d';
      g.beginPath();
      for (let k = 0; k < 10; k++) {
        const rr = k % 2 ? 5 : 12;
        const aa = (k / 10) * Math.PI * 2;
        g.lineTo(x + Math.cos(aa) * rr, y + Math.sin(aa) * rr);
      }
      g.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function glowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,226,150,0.9)');
  grd.addColorStop(0.5, 'rgba(255,200,110,0.35)');
  grd.addColorStop(1, 'rgba(255,190,100,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Keeps horse meshes in sync with state and drives their animation. */
export class HorseView {
  readonly root = new THREE.Group();
  private vis = new Map<number, HorseVis>();
  private ring: THREE.Mesh;
  private glow: THREE.Mesh;
  selectedId = 0;
  /** winter: horses without their own blanket wear a warm red one */
  winter = false;
  /** unicorns leave a soft trail of sparkles */
  onSparkle: ((x: number, y: number, z: number) => void) | null = null;
  onFootfall: ((f: FootfallInfo) => void) | null = null;
  /** take-off (land=false) and landing (land=true, clear=whether the rails stayed up) */
  onJump: ((x: number, z: number, land: boolean, clear: boolean, h: Horse) => void) | null = null;
  hoveredId = 0;
  /** horse in the care mini-game: animates even while the farm is paused */
  careId = 0;
  /** horse being ridden by the player (saddled, animated while paused) */
  rideId = 0;
  private munchUntil = new Map<number, number>();

  munch(id: number): void {
    this.munchUntil.set(id, performance.now() + 1600);
  }
  private tmp = new THREE.Vector3();

  constructor(private ctx: Ctx) {
    ctx.bus.on('horsesChanged', () => this.sync());
    ctx.bus.on('trick', (e) => this.trick(e.id, e.trick));
    this.ring = new THREE.Mesh(
      new THREE.PlaneGeometry(3.2, 3.2).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: ringTexture(), transparent: true, depthWrite: false }),
    );
    this.ring.visible = false;
    this.ring.renderOrder = 4;
    this.root.add(this.ring);
    // soft warm glow under the selected horse (helps dark horses in dim stalls)
    this.glow = new THREE.Mesh(
      new THREE.PlaneGeometry(3.4, 3.4).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.42 }),
    );
    this.glow.visible = false;
    this.glow.renderOrder = 3;
    this.root.add(this.glow);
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
      const v: HorseVis = { horse: h, model, trainer, trainerRig, line, lastJump: 0, hoverK: 0, sig: lookSig(h), sparkleT: Math.random() };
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
      v.trainerRig?.dispose();
      v.line.geometry.dispose();
      (v.line.material as THREE.Material).dispose();
      this.vis.delete(id);
    }
  }

  /** soft contact shadows under each horse (and its lunge trainer) */
  blobs(push: import('./blobShadows').BlobPush): void {
    for (const v of this.vis.values()) {
      const r = v.model.root;
      if (!r.visible || !r.parent) continue;
      const sc = r.scale.x;
      const k = Math.max(0.45, Math.min(1, 1 - (r.position.y - 0.02) * 0.5));
      push(r.position.x, 0, r.position.z, 0.95 * sc * k, 2.2 * sc * k, r.rotation.y);
      if (v.trainer.visible && v.trainer.parent) push(v.trainer.position.x, 0, v.trainer.position.z, 0.6, 0.6, 0);
    }
  }

  update(dt: number, simScale: number): void {
    horseFx.uTime.value += dt;
    for (const v of this.vis.values()) {
      const h = v.horse;
      const cosy = this.winter && !h.outfit?.blanket && !h.outfit?.tack;
      const sig = lookSig(h) + (cosy ? 'W' : '');
      if (sig !== v.sig) {
        v.sig = sig;
        v.model.setOutfit(cosy ? { ...h.outfit, blanket: '#c8463c' } : h.outfit);
      }
      // shiny clean coat: glossy, with a rare little glint
      const shiny = (h.shinyUntil ?? 0) > this.ctx.state.minutes;
      v.model.setShiny(shiny);
      if (shiny && !h.unicorn && this.onSparkle && Math.random() < dt * 0.6) {
        const sc = v.model.root.scale.x;
        this.onSparkle(h.x + (Math.random() - 0.5) * 0.9 * sc, (1.0 + Math.random() * 0.5) * sc, h.z + (Math.random() - 0.5) * 0.9 * sc);
      }
      if (h.unicorn && this.onSparkle) {
        v.sparkleT -= dt;
        if (v.sparkleT <= 0) {
          v.sparkleT = 0.35 + Math.random() * 0.5;
          const sc = v.model.root.scale.x;
          this.onSparkle(h.x + (Math.random() - 0.5) * 1.6 * sc, (0.6 + Math.random() * 1.4) * sc, h.z + (Math.random() - 0.5) * 1.6 * sc);
        }
      }
      const lift = h.jumpT > 0 ? Math.sin(h.jumpT * Math.PI) * 1.15 : 0;
      const roll = h.rollT ?? 0;
      const rollK = roll > 0 ? Math.sin(roll * Math.PI) : 0;
      v.model.root.position.set(h.x, 0.02 + lift - rollK * 0.55, h.z);
      v.model.root.rotation.y = h.heading;
      const munching = (this.munchUntil.get(h.id) ?? 0) > performance.now();
      // personalities at home: greedy horses keep their nose in the manger, sleepy ones doze head-down
      const hour = (this.ctx.state.minutes % 1440) / 60;
      const atHome = h.task === 'resting' && h.id !== this.careId;
      const nosy = atHome && ((h.trait === 'greedy' && h.hunger > 25) || (h.trait === 'sleepy' && (hour >= 20 || hour < 6 || h.energy < 55)));
      v.model.graze = munching || nosy || (h.task === 'grazing' && h.gait === 'idle' && roll === 0);
      if (h.jumpT > 0 && v.lastJump === 0) this.onJump?.(h.x, h.z, false, true, h);
      if (h.jumpT === 0 && v.lastJump > 0.55) {
        // landed: rails stay up more often for nimble horses
        const seed = Math.sin(h.trainAngle * 12.9898 + h.id * 78.233) * 43758.5453;
        const clear = seed - Math.floor(seed) < 0.6 + h.stats.agility / 260;
        this.onJump?.(h.x, h.z, true, clear, h);
      }
      v.lastJump = h.jumpT;
      v.model.jump = h.jumpT;
      const grow = h.growDays > 0 ? 1 - h.growDays / FOAL_GROW_DAYS : 1;
      const sc = 0.6 + 0.4 * grow;
      v.model.root.scale.setScalar(sc);
      // gentle lean into lunging circles
      v.model.root.rotation.z = rollK > 0 ? rollK * 1.45 * Math.sin(roll * Math.PI * 3) : h.task === 'training' && h.gait === 'canter' ? (h.lane === 1 ? 0.06 : -0.06) : 0;
      // hover / selection highlight: a brighter cool rim around the edges (keeps the coat's own
      // shading, so white horses don't wash out and black horses stay black)
      const hk = this.hoveredId === h.id || this.selectedId === h.id ? 1 : 0;
      if (Math.abs(hk - v.hoverK) > 0.01) {
        v.hoverK += (hk - v.hoverK) * Math.min(1, dt * 10);
        v.model.root.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          for (const mat of ([] as THREE.Material[]).concat(m.material)) {
            const rk = mat.userData.rimK as { value: number } | undefined;
            if (rk) rk.value = (mat.userData.rimBase as number) + v.hoverK * 0.55;
          }
        });
      }
      v.model.setTack(h.task === 'toArena' || h.task === 'training');
      v.model.update(dt, h.gait, h.id === this.careId || h.id === this.rideId ? 1 : simScale);
      if (h.id === this.careId) v.model.setTack(false);
      if (h.id === this.rideId || h.lesson) v.model.setTack(true);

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
      this.ring.position.set(sel.horse.x, sel.horse.surface === 'stall' ? 0.24 : 0.09, sel.horse.z);
      const s = 1 + Math.sin(performance.now() * 0.005) * 0.06;
      this.ring.scale.set(s, 1, s);
      this.ring.rotation.y += dt * 0.6;
    }
    // the warm floor glow only helps inside dim stalls
    this.glow.visible = !!sel && sel.horse.surface === 'stall';
    if (sel) this.glow.position.set(sel.horse.x, sel.horse.surface === 'stall' ? 0.25 : 0.1, sel.horse.z);
  }

  /** Returns the id of the horse under the ray, or 0. */
  pick(ray: THREE.Raycaster): number {
    const roots = [...this.vis.values()].map((v) => v.model.root);
    const hits = ray.intersectObjects(roots, true);
    return hits.length ? (hits[0].object.userData.horseId as number) ?? 0 : 0;
  }

  /** Show off a trick (works while the farm is paused too). */
  trick(id: number, name: string): void {
    this.vis.get(id)?.model.doTrick(name);
  }

  rigOf(id: number): HorseRig | null {
    return this.vis.get(id)?.model ?? null;
  }

  scaleOf(id: number): number {
    return this.vis.get(id)?.model.root.scale.x ?? 1;
  }

  positionOf(id: number): THREE.Vector3 | null {
    const v = this.vis.get(id);
    return v ? v.model.root.position : null;
  }
}
