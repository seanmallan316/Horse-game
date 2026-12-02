import { GALLOP_SPEED } from '../horses/gltfHorse';
import { addBond, BOND_GAIN } from '../core/bond';
import * as THREE from 'three';
import type { Ctx } from '../core/context';
import { CANTER_SPEED, HALF, TROT_SPEED, WALK_SPEED } from '../core/constants';
import { changeFunds } from '../core/actions';
import { bump } from '../core/progress';
import { mulberry32 } from '../core/rng';
import type { Gait, Horse } from '../core/types';
import { gridToWorld, inBounds, localToWorld, rotY, worldToGrid } from '../grid/grid';
import { stallLayout } from '../structures/defs';
import { stallPose } from '../horses/horseAI';
import type { HorseRig } from '../horses/horseModel';
import type { CameraRig } from '../render/camera';
import { assets, cloneWithMaterials } from '../assets/assets';
import { createPersonRig, type PersonRig } from '../staff/staffModel';
import { esc, ICONS } from './icons';
import { S } from './strings';
import { speak } from './speech';

export interface RideHost {
  ctx: Ctx;
  rig: CameraRig;
  scene: THREE.Scene;
  root(): HTMLElement;
  setSpeed(s: 0 | 1 | 3): void;
  /** animate this horse at full speed while the farm is paused, with its saddle on */
  setRideHorse(id: number): void;
  horseRig(id: number): HorseRig | null;
  sfx(name: string, x?: number, z?: number): void;
  sparkle(x: number, y: number, z: number, big?: boolean): void;
  dust(x: number, z: number): void;
  confetti(): void;
  toast(text: string): void;
  calm(): boolean;
  readAloud(): boolean;
  /** looping sound (e.g. hoofbeats) at a level 0..1 and playback rate */
  loop(name: string, level: number, rate?: number): void;
  winter(): boolean;
}

/** Buildings the horse can't walk through (rings, jumping fields and paddocks are fine). */
const SOLID = new Set(['stable', 'feedbarn', 'washbay', 'breeding', 'bench', 'lamppost', 'flowerbed', 'bunting', 'pumpkins', 'trough']);
const SPEEDS: Record<Gait, number> = { idle: 0, walk: WALK_SPEED, trot: TROT_SPEED, canter: CANTER_SPEED };
const SHOES = 7;
const CARROTS = 3;
const SHOE_REWARD = 50;

interface Item {
  idx: number;
  kind: 'shoe' | 'carrot';
  obj: THREE.Object3D;
  pos: THREE.Vector3;
}

/**
 * "Go for a ride!": a chase camera behind the horse, an on-screen stick (touch / mouse) or the
 * arrow keys / WASD, walk-trot-canter with the real gait clips at their true ground speed (so
 * the feet don't slide), hops over little logs, and golden horseshoes and carrots to collect
 * (new ones every day). Buildings block the way; rings and fields are open to ride through.
 */
export class RideMode {
  private layer: HTMLElement | null = null;
  private horse: Horse | null = null;
  private rideStart = 0;
  private group = new THREE.Group();
  private items: Item[] = [];
  private logs: THREE.Vector3[] = [];
  private rider: PersonRig | null = null;
  private raf = 0;
  private last = 0;
  private v = 0;
  private stick = { x: 0, y: 0, active: false, id: -1 };
  private keys = new Set<string>();
  private hold = 0;
  private jumpT = 0;
  private lastLog = -10;
  private t = 0;
  private prev = { speed: 1 as 0 | 1 | 3, dist: 60, minDist: 14, task: 'resting' as Horse['task'], x: 0, z: 0, heading: 0 };

  constructor(private host: RideHost) {}

  get active(): boolean {
    return !!this.layer;
  }

  open(h: Horse): void {
    if (this.layer) return;
    const ctx = this.host.ctx;
    const st = ctx.state;
    this.horse = h;
    this.prev = { speed: st.speed, dist: this.host.rig.distance, minDist: this.host.rig.minDist, task: h.task, x: h.x, z: h.z, heading: h.heading };
    this.host.setSpeed(0);
    // lead the horse out in front of its barn
    if (h.task === 'resting') {
      const s = st.structures.find((x) => x.id === h.stableId);
      const lay = s ? stallLayout(s.kind) : null;
      if (s && lay) {
        // out in front, facing along the barn so the chase camera isn't stuck behind its roof
        const p = localToWorld(s, lay.x[h.stall] ?? 0, lay.walkZ + 3.6);
        h.x = p.x;
        h.z = p.z;
        h.heading = rotY(s.rot) + Math.PI / 2;
      }
    }
    h.task = 'resting';
    h.route = [];
    h.gait = 'idle';
    this.v = 0;
    this.host.setRideHorse(h.id);
    const rig = this.host.rig;
    rig.beginCloseUp(7);
    rig.lift = 1.6;
    rig.tiltGoal = this.host.calm() ? 0 : 0.35;
    rig.follow = () => (this.horse ? { x: this.horse.x, z: this.horse.z } : null);
    rig.rotateTo(h.heading + Math.PI);
    rig.setZoom(10, true);
    this.spawnItems();
    this.host.scene.add(this.group);
    this.mountRider();
    this.buildUI();
    this.host.sfx('ride_sting');
    bump(ctx, 'rides');
    this.rideStart = performance.now();
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('keyup', this.onKeyUp);
    this.last = performance.now();
    const loop = (): void => {
      this.raf = requestAnimationFrame(loop);
      this.frame();
    };
    this.raf = requestAnimationFrame(loop);
    if (this.host.readAloud()) speak(S.ride.hint);
  }

  close(): void {
    if (!this.layer) return;
    cancelAnimationFrame(this.raf);
    this.host.loop('gallop_loop', 0);
    this.host.loop('snow_steps', 0);
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('keyup', this.onKeyUp);
    this.layer.remove();
    this.layer = null;
    this.host.root().classList.remove('riding');
    this.host.scene.remove(this.group);
    this.group.clear();
    this.items = [];
    if (this.rider) {
      this.rider.root.removeFromParent();
      this.rider.dispose();
      this.rider = null;
    }
    const h = this.horse;
    const hr = h && this.host.horseRig(h.id);
    if (hr) hr.gallop = false;
    // a real ride (not just a peek) makes friends
    if (h && performance.now() - this.rideStart > 12000) addBond(this.host.ctx, h, BOND_GAIN.ride);
    const ctx = this.host.ctx;
    if (h) {
      // home to bed, a little tired and very happy
      h.gait = 'idle';
      h.jumpT = 0;
      h.task = 'resting';
      h.route = [];
      const p = stallPose(ctx, h);
      h.x = p.x;
      h.z = p.z;
      h.heading = p.heading;
      h.morale = Math.min(100, h.morale + 8);
      h.energy = Math.max(0, h.energy - 8);
      ctx.bus.emit('horseUpdated', h);
    }
    const rig = this.host.rig;
    rig.follow = null;
    rig.endCloseUp();
    this.host.setRideHorse(0);
    this.host.setSpeed(this.prev.speed || 1);
    this.horse = null;
  }

  // ---------------------------------------------------------------- world bits
  private isSolid(x: number, z: number): boolean {
    if (Math.abs(x) > HALF + 8 || Math.abs(z) > HALF + 8) return true;
    const c = worldToGrid(x, z);
    if (!inBounds(c.gx, c.gz)) return false;
    const id = this.host.ctx.grid.structureAt(c.gx, c.gz);
    if (!id) return false;
    const s = this.host.ctx.state.structures.find((x2) => x2.id === id);
    return !!s && SOLID.has(s.kind);
  }

  private spawnItems(): void {
    const ctx = this.host.ctx;
    const st = ctx.state;
    const day = Math.floor(st.minutes / 1440) + 1;
    if (!st.rideItems || st.rideItems.day !== day) st.rideItems = { day, got: [] };
    const rand = mulberry32(st.seed + day * 4241);
    const spots: THREE.Vector3[] = [];
    for (let tries = 0; spots.length < SHOES + CARROTS + 4 && tries < 600; tries++) {
      const gx = 3 + Math.floor(rand() * 42);
      const gz = 3 + Math.floor(rand() * 42);
      if (ctx.grid.structureAt(gx, gz) || ctx.grid.isPath(gx, gz)) continue;
      const w = gridToWorld(gx, gz);
      const p = new THREE.Vector3(w.x, 0, w.z);
      if (spots.some((q) => q.distanceTo(p) < 7)) continue;
      spots.push(p);
    }
    const shoeSrc = assets.prop('horseshoe');
    const carrotSrc = assets.prop('carrot');
    const gold = new THREE.MeshStandardMaterial({ color: '#ffcf3d', emissive: new THREE.Color('#ffb300'), emissiveIntensity: 0.45, metalness: 0.6, roughness: 0.3 });
    spots.slice(0, SHOES + CARROTS).forEach((p, i) => {
      if (st.rideItems!.got.includes(i)) return;
      const kind: Item['kind'] = i < SHOES ? 'shoe' : 'carrot';
      let obj: THREE.Object3D;
      const src = kind === 'shoe' ? shoeSrc : carrotSrc;
      if (src) {
        obj = cloneWithMaterials(src);
        if (kind === 'shoe')
          obj.traverse((o) => {
            const m = o as THREE.Mesh;
            if (m.isMesh) m.material = gold;
          });
        obj.scale.setScalar(kind === 'shoe' ? 2.2 : 1.4);
      } else if (kind === 'shoe') obj = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.1, 8, 18, Math.PI * 1.35), gold);
      else {
        obj = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.7, 10), new THREE.MeshStandardMaterial({ color: '#ff8a3d', emissive: new THREE.Color('#ff6a00'), emissiveIntensity: 0.25 }));
        obj.rotation.z = Math.PI;
      }
      const holder = new THREE.Group();
      holder.add(obj);
      holder.position.copy(p).setY(1.2);
      this.group.add(holder);
      this.items.push({ idx: i, kind, obj: holder, pos: p });
    });
    // a few little logs to hop over
    this.logs = spots.slice(SHOES + CARROTS).map((p) => p.clone());
    const bark = new THREE.MeshStandardMaterial({ color: '#7a5434', roughness: 1 });
    for (const p of this.logs) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 2.2, 10).rotateZ(Math.PI / 2), bark);
      log.position.copy(p).setY(0.22);
      log.rotation.y = rand() * Math.PI;
      log.castShadow = true;
      this.group.add(log);
    }
  }

  private mountRider(): void {
    const rig = this.horse && this.host.horseRig(this.horse.id);
    if (!rig) return;
    this.rider = createPersonRig('groom', 11, '#ff7aa2', { kid: true, ride: true, parts: ['cap'], hair: '#6b4226' });
    this.rider.root.position.set(0, 0.86, -0.1);
    rig.root.add(this.rider.root);
  }

  // ---------------------------------------------------------------- UI
  private buildUI(): void {
    const h = this.horse!;
    const R = S.ride;
    const L = document.createElement('div');
    L.className = 'ride-layer';
    L.innerHTML = `
      <div class="ride-top"><h2>${ICONS.horse}<span>${esc(R.title(h.name))}</span></h2>
        <span class="ride-count" data-r="shoe">${ICONS.goldshoe}<b></b></span>
        <span class="ride-count" data-r="carrot">${ICONS.carrot}<b></b></span>
        <button class="btn primary" data-r="exit">${R.exit}</button></div>
      <div class="ride-hint">${R.hint}</div>
      <div class="ride-stick" aria-label="${R.stick}"><div class="ride-knob"></div></div>
      <button class="ride-jump btn gold" data-r="jump" aria-label="${R.jump}">${R.jump}</button>`;
    this.host.root().appendChild(L);
    this.host.root().classList.add('riding');
    this.layer = L;
    this.updateCounts();
    L.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-r]');
      if (b?.dataset.r === 'exit') this.close();
      else if (b?.dataset.r === 'jump') this.jump();
    });
    const stick = L.querySelector('.ride-stick') as HTMLElement;
    const knob = L.querySelector('.ride-knob') as HTMLElement;
    const move = (e: PointerEvent): void => {
      const r = stick.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      let x = (e.clientX - cx) / (r.width / 2);
      let y = (e.clientY - cy) / (r.height / 2);
      const m = Math.hypot(x, y);
      if (m > 1) {
        x /= m;
        y /= m;
      }
      this.stick.x = x;
      this.stick.y = y;
      knob.style.transform = `translate(${x * 34}px, ${y * 34}px)`;
    };
    stick.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.stick.active = true;
      this.stick.id = e.pointerId;
      try {
        stick.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      move(e);
    });
    stick.addEventListener('pointermove', (e) => {
      if (this.stick.active && e.pointerId === this.stick.id) move(e);
    });
    const release = (e: PointerEvent): void => {
      if (e.pointerId !== this.stick.id) return;
      this.stick = { x: 0, y: 0, active: false, id: -1 };
      knob.style.transform = '';
    };
    stick.addEventListener('pointerup', release);
    stick.addEventListener('pointercancel', release);
    setTimeout(() => L.querySelector('.ride-hint')?.classList.add('fade'), 5000);
  }

  private updateCounts(): void {
    const L = this.layer;
    if (!L) return;
    const got = this.host.ctx.state.rideItems?.got ?? [];
    const shoes = got.filter((i) => i < SHOES).length;
    const carrots = got.length - shoes;
    (L.querySelector('[data-r="shoe"] b') as HTMLElement).textContent = `${shoes}/${SHOES}`;
    (L.querySelector('[data-r="carrot"] b') as HTMLElement).textContent = `${carrots}/${CARROTS}`;
  }

  private onKey = (e: KeyboardEvent): void => {
    if (!this.layer) return;
    const k = e.key.toLowerCase();
    if (k === 'escape') {
      e.stopImmediatePropagation();
      this.close();
      return;
    }
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd', ' ', 'shift'].includes(k)) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
    if (k === ' ') this.jump();
    this.keys.add(k);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.key.toLowerCase());
  };

  private jump(): void {
    const h = this.horse;
    if (!h || this.jumpT > 0) return;
    this.jumpT = 0.0001;
    this.host.sfx('woosh_jump', h.x, h.z);
  }

  // ---------------------------------------------------------------- per frame
  private frame(): void {
    const h = this.horse;
    if (!h || !this.layer) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.t += dt;
    // input: stick or keys (holding "up" goes faster and faster)
    const up = this.keys.has('arrowup') || this.keys.has('w');
    const down = this.keys.has('arrowdown') || this.keys.has('s');
    const left = this.keys.has('arrowleft') || this.keys.has('a');
    const right = this.keys.has('arrowright') || this.keys.has('d');
    this.hold = up ? Math.min(1, this.hold + dt * 0.45) : 0;
    let fwd = -this.stick.y;
    let turn = this.stick.x;
    if (up) fwd = this.keys.has('shift') ? 1 : 0.45 + this.hold * 0.55;
    if (down) fwd = 0;
    if (left) turn = -1;
    if (right) turn = 1;
    const gait: Gait = fwd > 0.72 ? 'canter' : fwd > 0.4 ? 'trot' : fwd > 0.12 ? 'walk' : 'idle';
    // stick (or keys) all the way: a real gallop on horses that have the clip
    const rig = this.host.horseRig(h.id);
    const gallop = fwd > 0.93 && !!rig && 'gallop' in rig;
    if (rig && 'gallop' in rig) rig.gallop = gallop && this.v > CANTER_SPEED * 0.9;
    // ground speed eases towards the gait's true speed so the hooves stay planted
    const target = gallop ? GALLOP_SPEED : SPEEDS[gait];
    this.v += Math.sign(target - this.v) * Math.min(Math.abs(target - this.v), dt * (target > this.v ? 4 : 7));
    h.gait = this.v < 0.15 ? (gait === 'idle' ? 'idle' : 'walk') : gait === 'idle' ? 'walk' : gait;
    if (this.v < 0.05 && gait === 'idle') h.gait = 'idle';
    const rate = this.v < 0.3 ? 1.9 : gait === 'canter' ? 1.15 : gait === 'trot' ? 1.45 : 1.75;
    h.heading -= turn * rate * dt;
    const step = this.v * dt;
    const nx = h.x + Math.sin(h.heading) * step;
    const nz = h.z + Math.cos(h.heading) * step;
    const ahead = 1.1;
    const fx = nx + Math.sin(h.heading) * ahead;
    const fz = nz + Math.cos(h.heading) * ahead;
    if (!this.isSolid(fx, fz)) {
      h.x = nx;
      h.z = nz;
    } else if (!this.isSolid(h.x + Math.sin(h.heading) * (step + ahead), h.z)) h.x = nx;
    else if (!this.isSolid(h.x, h.z + Math.cos(h.heading) * (step + ahead))) h.z = nz;
    else {
      // bumped into a building
      if (this.v > TROT_SPEED * 0.8) this.host.sfx('snort', h.x, h.z);
      this.v = 0;
    }
    // little logs: an automatic hop when trotting or cantering over them
    if (this.jumpT === 0 && this.v > WALK_SPEED * 1.3 && this.t - this.lastLog > 1.2) {
      for (const p of this.logs) {
        if (Math.hypot(p.x - (h.x + Math.sin(h.heading) * 1.4), p.z - (h.z + Math.cos(h.heading) * 1.4)) < 1.1) {
          this.lastLog = this.t;
          this.jump();
          break;
        }
      }
    }
    if (this.jumpT > 0) {
      this.jumpT += dt / 0.75;
      if (this.jumpT >= 1) {
        this.jumpT = 0;
        this.host.dust(h.x, h.z);
        bump(this.host.ctx, 'jumps');
      }
    }
    h.jumpT = this.jumpT;
    this.rider?.update(dt, false, false);
    // hoofbeats: a galloping loop at trot and canter (crunchy snow steps in winter), quiet in the air
    const moving = this.jumpT === 0 && this.v > WALK_SPEED * 0.6;
    const k = Math.min(1, this.v / CANTER_SPEED);
    if (this.host.winter()) {
      this.host.loop('snow_steps', moving ? 0.18 + 0.25 * k : 0, 0.8 + 0.7 * k);
      this.host.loop('gallop_loop', 0);
    } else {
      this.host.loop('gallop_loop', moving && this.v > WALK_SPEED * 1.4 ? 0.12 + 0.3 * k : 0, 0.75 + 0.35 * k);
      this.host.loop('snow_steps', 0);
    }
    // chase camera swings round behind the horse
    this.host.rig.rotateTo(h.heading + Math.PI);
    // collectibles spin and bob
    for (const it of [...this.items]) {
      it.obj.rotation.y += dt * 2.2;
      it.obj.position.y = 1.2 + Math.sin(this.t * 2.5 + it.idx) * 0.15;
      if (Math.hypot(it.pos.x - h.x, it.pos.z - h.z) < 1.6) this.collect(it);
    }
  }

  private collect(it: Item): void {
    const ctx = this.host.ctx;
    const h = this.horse!;
    this.items = this.items.filter((x) => x !== it);
    this.group.remove(it.obj);
    ctx.state.rideItems!.got.push(it.idx);
    this.host.sparkle(it.pos.x, 1.3, it.pos.z, true);
    this.host.sfx('collect');
    if (it.kind === 'shoe') changeFunds(ctx, SHOE_REWARD, 'Golden horseshoe');
    else {
      h.morale = Math.min(100, h.morale + 10);
      setTimeout(() => this.host.sfx('chew', h.x, h.z), 350);
    }
    bump(ctx, it.kind === 'shoe' ? 'shoes' : 'rideCarrots');
    this.updateCounts();
    if (ctx.state.rideItems!.got.length === SHOES + CARROTS) {
      this.host.confetti();
      this.host.sfx('fanfare');
      this.host.toast(S.ride.allFound);
    }
  }
}

/** Can this horse go for a ride right now? */
export function canRide(h: Horse): boolean {
  return (h.task === 'resting' || h.task === 'grazing') && h.growDays <= 0 && h.injuryDays <= 0 && h.energy >= 20 && !h.boarder;
}
