import * as THREE from 'three';
import type { Ctx } from '../core/context';
import type { CompetitionResult } from '../core/events';
import type { Structure, VenueKind } from '../core/types';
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
}

const SHIRTS = ['#ff7aa2', '#42a5f5', '#ffc53d', '#8bd46a', '#b388ff', '#ff8a3d', '#4dd0e1', '#e85d4a'];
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

    const W = (x: number, z: number): THREE.Vector3 => {
      const p = localToWorld(venue!, x, z);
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
    const n = 12;
    for (let i = 0; i < n; i++) {
      const lx = -half.x + 2 + ((half.x * 2 - 4) * i) / (n - 1) + (Math.random() - 0.5) * 0.6;
      if (far > 0 && kind !== 'dressage' && Math.abs(lx + 1) < 2.2) continue; // keep the gate clear
      const p = W(lx, far * (half.z + 1.3 + Math.random() * 0.8));
      const rp = createPersonRig('groom', i * 7 + 3, SHIRTS[i % SHIRTS.length]);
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
    const bunt = assets.prop('bunting');
    for (const lx of [-half.x + 3, 0.5 + half.x / 2]) {
      if (!bunt) break;
      const o = cloneWithMaterials(bunt);
      o.position.copy(W(lx, far * (half.z + 0.5)));
      o.rotation.y = face;
      this.group.add(o);
    }

    // the performing horse (a visual copy; the real one stays at home)
    this.horse = assets.horse ? new GltfHorse(assets.horse, h) : new HorseModel(h);
    this.horse.setTack(true);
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
    rig.follow = () => (this.horse ? { x: (this.horse.root.position.x + lookAt.x) / 2, z: (this.horse.root.position.z + lookAt.z) / 2 } : null);
    rig.rotateTo(face);
    rig.setZoom(27, true);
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
        c.rig.root.position.y = c.base.y + Math.abs(Math.sin(t * 6 + c.phase)) * 0.18;
      }
    };
    this.raf = requestAnimationFrame(loop);
    return true;
  }

  private cleanup(): void {
    this.host.scene.remove(this.group);
    for (const c of this.crowd) c.rig.dispose();
    this.horse?.dispose();
    this.crowd = [];
    this.horse = null;
    this.prize = null;
    this.group = new THREE.Group();
    this.overlay?.remove();
    this.overlay = null;
    this.host.uiRoot().classList.remove('showing');
  }
}
