import * as THREE from 'three';
import type { Ctx } from '../core/context';
import type { CompetitionResult } from '../core/events';
import type { Horse, Structure, VenueKind } from '../core/types';
import { localToWorld, rotY } from '../grid/grid';
import { assets, cloneWithMaterials } from '../assets/assets';
import { GltfHorse } from '../horses/gltfHorse';
import { HorseModel, type HorseRig } from '../horses/horseModel';
import { figureFor, figurePoint, jumpPhase } from '../horses/venues';
import { createPersonRig, type PersonRig } from '../staff/staffModel';
import { VENUE_HALF } from '../structures/defs';
import type { CameraRig } from './camera';
import { esc } from '../ui/icons';
import { S } from '../ui/strings';

export interface ShowHost {
  ctx: Ctx;
  scene: THREE.Scene;
  rig: CameraRig;
  uiRoot(): HTMLElement;
  setSpeed(s: 0 | 1 | 3): void;
  sfx(name: string, x?: number, z?: number): void;
  sparkle(x: number, y: number, z: number): void;
  dust(x: number, z: number): void;
  /** gentler camera and fewer effects */
  calm(): boolean;
}

const SHIRTS = ['#ff7aa2', '#42a5f5', '#ffc53d', '#8bd46a', '#b388ff', '#ff8a3d', '#4dd0e1', '#e85d4a'];
/** a friendly, diverse range of skin tones and hair colours */
const SKINS = ['#f6d3b8', '#eab894', '#d39a6f', '#b77b52', '#8d5a3a', '#6a412a', '#4a2c1d'];
const HAIRS = ['#1d1410', '#3b2516', '#6b4226', '#a8652e', '#d8b26a', '#f0dca0', '#8a3b1c', '#c9c4bd'];
const PARTS: string[][] = [[], ['hat'], ['cap'], ['ponytail'], ['cap', 'ponytail'], ['ponytail'], []];
const BALLOONS = ['#ff5c8a', '#ffd23d', '#4db6ff', '#7ee07a', '#c58bff', '#ff9a3d'];

/** Flag on a pole and a bunch of balloons on strings (procedural, a few draw calls). */
function makeFlag(col: string): THREE.Group {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 3.2, 6), new THREE.MeshStandardMaterial({ color: '#f4efe4', roughness: 0.6 }));
  pole.position.y = 1.6;
  const geo = new THREE.PlaneGeometry(0.9, 0.55, 6, 1).translate(0.45, 0, 0);
  const flag = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: col, roughness: 0.7, side: THREE.DoubleSide }));
  flag.position.y = 2.9;
  flag.name = 'flag';
  g.add(pole, flag);
  return g;
}

function makeBalloons(seed: number): THREE.Group {
  const g = new THREE.Group();
  const sphere = new THREE.SphereGeometry(0.26, 12, 10);
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + seed;
    const b = new THREE.Mesh(sphere, new THREE.MeshStandardMaterial({ color: BALLOONS[(i + seed) % BALLOONS.length], roughness: 0.25, metalness: 0.05 }));
    b.scale.set(1, 1.18, 1);
    b.position.set(Math.cos(a) * 0.32, 2.3 + (i % 2) * 0.35, Math.sin(a) * 0.32);
    g.add(b);
    pts.push(new THREE.Vector3(0, 0.9, 0), b.position.clone().add(new THREE.Vector3(0, -0.3, 0)));
  }
  g.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: '#ffffff' })));
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.9, 6), new THREE.MeshStandardMaterial({ color: '#b98a55' }));
  post.position.y = 0.45;
  g.add(post);
  g.name = 'balloons';
  return g;
}
const PREF: Record<CompetitionResult['disciplineId'], VenueKind[]> = {
  dressage: ['dressage', 'arena', 'jumping'],
  jumping: ['jumping', 'arena', 'dressage'],
  xc: ['jumping', 'arena', 'dressage'],
};

/**
 * A short, skippable show moment: camera flies to a venue, a crowd and bunting appear, the horse
 * performs its routine, then a podium with a rosette or trophy pops up. Purely visual.
 */
export class ShowScene {
  private group = new THREE.Group();
  private horse: HorseRig | null = null;
  private crowd: { rig: PersonRig; base: THREE.Vector3; phase: number }[] = [];
  private prize: THREE.Object3D | null = null;
  private overlay: HTMLElement | null = null;
  private raf = 0;
  private flags: THREE.Mesh[] = [];
  private balloons: THREE.Object3D[] = [];

  constructor(private host: ShowHost) {}

  /** Returns false (and does nothing) when there is no venue to show. */
  play(r: CompetitionResult, done: () => void): boolean {
    const st = this.host.ctx.state;
    let venue: Structure | undefined;
    for (const k of PREF[r.disciplineId]) {
      venue = st.structures.find((s) => s.kind === k);
      if (venue) break;
    }
    const h = st.horses.find((x) => x.id === r.horseId);
    if (!venue || !h) return false;
    const kind = venue.kind as VenueKind;
    const half = VENUE_HALF[kind];
    const rig = this.host.rig;
    const prev = { target: rig.target.clone(), dist: rig.distance, yaw: rig.yaw, speed: st.speed, minDist: rig.minDist };
    this.host.setSpeed(0);
    this.host.scene.add(this.group);

    const { W, far, face } = this.stage(venue, kind, half);

    // the performing horse (a visual copy; the real one stays at home)
    this.horse = assets.horse ? new GltfHorse(assets.horse, h) : new HorseModel(h);
    this.horse.setTack(!h.outfit?.blanket);
    this.group.add(this.horse.root);
    const mode = kind === 'jumping' ? (r.disciplineId === 'dressage' ? 'flatwork' : 'course') : kind === 'dressage' ? 'serpentine' : 'loop';
    const fig = figureFor(kind, mode, 0);
    const speed = r.disciplineId === 'dressage' ? 3.4 : 5.6;
    const gait = r.disciplineId === 'dressage' ? 'trot' : 'canter';

    // overlay: letterbox, title, skip
    const ov = document.createElement('div');
    ov.className = 'show-overlay';
    ov.innerHTML = `<div class="show-title">${esc(S.show.here(h.name))}</div><button class="btn big show-skip">${S.show.skip}</button>`;
    this.host.uiRoot().appendChild(ov);
    this.host.uiRoot().classList.add('showing');
    this.overlay = ov;

    let t = 0;
    const calm = this.host.calm();
    let s = 0;
    let lastJump = 0;
    let podium = false;
    let finished = false;
    const prizeAt = W(-half.x + 4, far * (half.z - 2.4));
    const finish = (): void => {
      if (finished) return;
      finished = true;
      cancelAnimationFrame(this.raf);
      this.cleanup();
      rig.follow = null;
      rig.minDist = prev.minDist;
      rig.focus(prev.target.x, prev.target.z);
      rig.setZoom(prev.dist, true);
      rig.rotateTo(prev.yaw);
      this.host.setSpeed(prev.speed || 1);
      done();
    };
    (ov.querySelector('.show-skip') as HTMLElement).addEventListener('click', finish);
    this.host.sfx('cheer');
    rig.minDist = 9;
    // look straight across the ring from the near side, framing the horse and the crowd behind it
    const lookAt = W(0, far * 2);
    rig.rotateTo(face);
    if (calm) {
      // calm motion: one steady wide shot of the whole ring
      rig.follow = null;
      rig.focus(lookAt.x, lookAt.z);
      rig.setZoom(34, true);
    } else {
      rig.follow = () => (this.horse ? { x: (this.horse.root.position.x + lookAt.x) / 2, z: (this.horse.root.position.z + lookAt.z) / 2 } : null);
      rig.setZoom(27, true);
    }
    let lastT = performance.now();
    const loop = (): void => {
      this.raf = requestAnimationFrame(loop);
      const now = performance.now();
      const dt = Math.min(0.1, (now - lastT) / 1000);
      lastT = now;
      t += dt;
      // routine for ~8 s, then the prize moment
      if (t < 8) {
        s += speed * dt;
        const p = figurePoint(fig, s);
        const ahead = figurePoint(fig, s + 0.4);
        const jw = fig.jumps.length ? jumpPhase(fig, s, 1) : 0;
        const wp = W(p.x, p.z);
        const wa = W(ahead.x, ahead.z);
        this.horse!.jump = jw;
        this.horse!.root.position.set(wp.x, 0.02 + (jw > 0 ? Math.sin(jw * Math.PI) * 1.15 : 0), wp.z);
        this.horse!.root.rotation.y = Math.atan2(wa.x - wp.x, wa.z - wp.z);
        if (jw === 0 && lastJump > 0.5) {
          this.host.dust(wp.x, wp.z);
          this.host.sparkle(wp.x, 1.4, wp.z);
        }
        if (jw > 0 && lastJump === 0) this.host.sfx('jump', wp.x, wp.z);
        lastJump = jw;
        this.horse!.update(dt, gait, 1);
      } else if (!podium) {
        podium = true;
        this.horse!.update(dt, 'idle', 1);
        rig.follow = null;
        rig.focus(prizeAt.x, prizeAt.z);
        rig.setZoom(12, true);
        const pod = assets.prop('podium');
        if (pod) {
          const o = cloneWithMaterials(pod);
          o.position.copy(prizeAt);
          o.rotation.y = face;
          this.group.add(o);
        }
        // the horse trots over and stands proudly by the podium
        this.horse!.root.position.copy(W(-half.x + 4, far * (half.z - 4.4)));
        this.horse!.root.rotation.y = face + Math.PI / 2;
        // the crowd cheers (arms up, a little hop) when the prize is shown
        for (const c of this.crowd) c.rig.pose = 'cheer';
        if (r.placing <= 3) {
          const src = assets.prop(r.placing === 1 ? 'trophy' : 'rosette');
          if (src) {
            this.prize = cloneWithMaterials(src);
            this.prize.position.copy(prizeAt).add(new THREE.Vector3(0, 1.0, 0));
            this.prize.scale.setScalar(0.01);
            this.group.add(this.prize);
          }
          this.host.sfx('fanfare');
          this.host.sparkle(prizeAt.x, 1.8, prizeAt.z);
        }
      } else {
        this.horse!.update(dt, 'idle', 1);
        if (this.prize) {
          const k = Math.min(1, (t - 8) / 0.7);
          const pop = k < 1 ? 1.6 * Math.sin(k * Math.PI * 0.75) : 1.4;
          this.prize.scale.setScalar(Math.max(0.01, pop));
          this.prize.rotation.y += dt * 1.6;
        }
        if (t > 11.5) finish();
      }
      for (const c of this.crowd) {
        c.rig.update(dt, false, false);
        c.rig.root.position.y = c.base.y + Math.abs(Math.sin(t * 6 + c.phase)) * (calm ? 0.05 : 0.18);
      }
      for (const f of this.flags) {
        const pos = f.geometry.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i);
          pos.setZ(i, Math.sin(t * 6 - x * 5) * 0.08 * x);
        }
        pos.needsUpdate = true;
      }
      this.balloons.forEach((b, i) => {
        b.rotation.z = Math.sin(t * 1.3 + i) * 0.06;
        b.rotation.x = Math.cos(t * 1.1 + i) * 0.05;
      });
      if (h.unicorn && this.horse && Math.random() < (calm ? 0.15 : 0.5)) {
        const hp = this.horse.root.position;
        this.host.sparkle(hp.x + (Math.random() - 0.5) * 1.4, 0.6 + Math.random() * 1.4, hp.z + (Math.random() - 0.5) * 1.4);
      }
    };
    this.raf = requestAnimationFrame(loop);
    return true;
  }


  /**
   * Talent show: the horse stands in the middle of the ring and shows off its tricks one after
   * another while the crowd waves, then everyone cheers and a rosette pops up. Purely visual.
   */
  playTalent(h: Horse, tricks: string[], done: () => void): boolean {
    const st = this.host.ctx.state;
    const venue = st.structures.find((s) => s.kind === 'arena') ?? st.structures.find((s) => s.kind === 'dressage') ?? st.structures.find((s) => s.kind === 'jumping');
    if (!venue || !tricks.length) return false;
    const kind = venue.kind as VenueKind;
    const half = VENUE_HALF[kind];
    const rig = this.host.rig;
    const prev = { target: rig.target.clone(), dist: rig.distance, yaw: rig.yaw, speed: st.speed, minDist: rig.minDist };
    this.host.setSpeed(0);
    this.host.scene.add(this.group);
    const { W, face } = this.stage(venue, kind, half);
    const horse: HorseRig = assets.horse ? new GltfHorse(assets.horse, h) : new HorseModel(h);
    this.horse = horse;
    horse.setTack(false);
    const centre = W(0, 0);
    horse.root.position.copy(centre).setY(0.02);
    horse.root.rotation.y = face + Math.PI * 0.8;
    this.group.add(horse.root);
    const ov = document.createElement('div');
    ov.className = 'show-overlay';
    ov.innerHTML = `<div class="show-title">${esc(S.tricks.talentTitle)}</div><button class="btn big show-skip">${S.show.skip}</button>`;
    this.host.uiRoot().appendChild(ov);
    this.host.uiRoot().classList.add('showing');
    this.overlay = ov;
    rig.follow = null;
    rig.minDist = 9;
    rig.focus(centre.x, centre.z);
    rig.rotateTo(face);
    rig.setZoom(19, true);
    const calm = this.host.calm();
    const slot = 2.9;
    const end = 1 + tricks.length * slot;
    let t = 0;
    let nextTrick = 0;
    let finished = false;
    let last = performance.now();
    const finish = (): void => {
      if (finished) return;
      finished = true;
      cancelAnimationFrame(this.raf);
      this.cleanup();
      rig.minDist = prev.minDist;
      rig.focus(prev.target.x, prev.target.z);
      rig.setZoom(prev.dist, true);
      rig.rotateTo(prev.yaw);
      this.host.setSpeed(prev.speed || 1);
      done();
    };
    (ov.querySelector('.show-skip') as HTMLElement).addEventListener('click', finish);
    this.host.sfx('cheer');
    const loop = (): void => {
      this.raf = requestAnimationFrame(loop);
      const now = performance.now();
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      t += dt;
      if (nextTrick < tricks.length && t >= 1 + nextTrick * slot) {
        horse.doTrick(tricks[nextTrick]);
        this.host.sfx(nextTrick % 2 ? 'nicker' : 'star', centre.x, centre.z);
        this.host.sparkle(centre.x, 1.8, centre.z);
        for (const c of this.crowd) c.rig.pose = Math.random() < 0.6 ? 'wave' : null;
        nextTrick++;
      }
      if (t >= end && !this.prize) {
        for (const c of this.crowd) c.rig.pose = 'cheer';
        const src = assets.prop('rosette');
        if (src) {
          this.prize = cloneWithMaterials(src);
          this.prize.position.copy(centre).add(new THREE.Vector3(0, 2.9, 0));
          this.prize.scale.setScalar(0.01);
          this.group.add(this.prize);
        }
        this.host.sfx('fanfare');
        this.host.sfx('cheer');
      }
      if (this.prize) {
        const k = Math.min(1, (t - end) / 0.7);
        this.prize.scale.setScalar(Math.max(0.01, k < 1 ? 1.6 * Math.sin(k * Math.PI * 0.75) : 1.4));
        this.prize.rotation.y += dt * 1.6;
      }
      horse.update(dt, 'idle', 1);
      for (const c of this.crowd) {
        c.rig.update(dt, false, false);
        c.rig.root.position.y = c.base.y + Math.abs(Math.sin(t * 6 + c.phase)) * (calm ? 0.04 : 0.12);
      }
      if (t > end + 3) finish();
    };
    this.raf = requestAnimationFrame(loop);
    return true;
  }

  /** Crowd, grandstand, flags, balloons and bunting on the far side of the ring from the camera. */
  private stage(venue: Structure, kind: VenueKind, half: { x: number; z: number }): { W: (x: number, z: number) => THREE.Vector3; far: number; face: number } {
    const rig = this.host.rig;
    const W = (x: number, z: number): THREE.Vector3 => {
      const p = localToWorld(venue, x, z);
      return new THREE.Vector3(p.x, 0, p.z);
    };
    // crowd, grandstand and podium go on the far side of the ring so they never block the view
    const cam = rig.camera.position;
    const c0 = W(0, 0);
    const toCam = new THREE.Vector2(cam.x - c0.x, cam.z - c0.z);
    const a = venue.rot * (Math.PI / 2);
    const camLocalZ = toCam.x * Math.sin(a) + toCam.y * Math.cos(a);
    const far = camLocalZ > 0 ? -1 : 1; // local z sign of the far side
    const face = rotY(venue.rot) + (far > 0 ? Math.PI : 0); // look towards the ring centre
    const n = 16;
    for (let i = 0; i < n; i++) {
      const lx = -half.x + 2 + ((half.x * 2 - 4) * i) / (n - 1) + (Math.random() - 0.5) * 0.6;
      if (far > 0 && kind !== 'dressage' && Math.abs(lx + 1) < 2.2) continue; // keep the gate clear
      const kid = Math.random() < 0.3;
      const p = W(lx, far * (half.z + (kid ? 1.0 : 1.4) + Math.random() * 0.7));
      const rp = createPersonRig('groom', i * 7 + 3, SHIRTS[(i * 3 + Math.floor(Math.random() * 8)) % SHIRTS.length], {
        skin: SKINS[Math.floor(Math.random() * SKINS.length)],
        hair: HAIRS[Math.floor(Math.random() * HAIRS.length)],
        parts: PARTS[Math.floor(Math.random() * PARTS.length)],
        wave: Math.random() < 0.45,
        kid,
      });
      rp.root.position.copy(p);
      rp.root.rotation.y = face;
      this.group.add(rp.root);
      this.crowd.push({ rig: rp, base: p.clone(), phase: Math.random() * 6 });
    }
    const stand = assets.prop('grandstand');
    if (stand) {
      const o = cloneWithMaterials(stand);
      o.position.copy(W(half.x - 5, far * (half.z + 4.6)));
      o.rotation.y = face; // its front (+Z) faces the ring
      this.group.add(o);
    }
    // flags along the far rail and balloon bunches at the corners
    for (let i = 0; i < 4; i++) {
      const f = makeFlag(SHIRTS[(i * 2 + 1) % SHIRTS.length]);
      f.position.copy(W(-half.x + 1 + ((half.x * 2 - 2) * i) / 3, far * (half.z + 3.1)));
      f.rotation.y = face + Math.PI / 2;
      this.group.add(f);
      this.flags.push(f.getObjectByName('flag') as THREE.Mesh);
    }
    for (const sx of [-1, 1]) {
      const b = makeBalloons(sx > 0 ? 2 : 0);
      b.position.copy(W(sx * (half.x + 0.8), far * (half.z + 0.6)));
      this.group.add(b);
      this.balloons.push(b);
    }
    const bunt = assets.prop('bunting');
    for (const lx of [-half.x + 3, 0.5 + half.x / 2]) {
      if (!bunt) break;
      const o = cloneWithMaterials(bunt);
      o.position.copy(W(lx, far * (half.z + 0.5)));
      o.rotation.y = face;
      this.group.add(o);
    }

    return { W, far, face };
  }

  private cleanup(): void {
    this.host.scene.remove(this.group);
    for (const c of this.crowd) c.rig.dispose();
    this.horse?.dispose();
    this.crowd = [];
    this.flags = [];
    this.balloons = [];
    this.horse = null;
    this.prize = null;
    this.group = new THREE.Group();
    this.overlay?.remove();
    this.overlay = null;
    this.host.uiRoot().classList.remove('showing');
  }
}
