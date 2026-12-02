import * as THREE from 'three';
import type { HorseType, Outfit } from '../core/types';
import { PROPORTIONS, typeOf } from './breeds';
import type { Gait } from '../core/types';
import { CANTER_SPEED, TROT_SPEED, WALK_SPEED } from '../core/constants';
import { dappleTexture } from '../render/textures';
import { addRim, rimFor } from '../render/rim';

export interface HorseLook {
  coat: string;
  mane: string;
  socks: boolean;
  blaze: boolean;
  star?: boolean;
  pattern?: 'solid' | 'dapple';
  unicorn?: boolean;
  outfit?: Outfit;
  type?: HorseType;
  breed?: string;
}

/** Common interface for the procedural and the authored (GLB) horse. */
/** horse life moments (clips "sleep", "nuzzle", "shake", "play" in horse.glb; simple fallbacks otherwise) */
export type Moment = 'sleep' | 'nuzzle' | 'shake' | 'play';
export const MOMENT_SECONDS: Record<Moment, number> = { sleep: 4.0, nuzzle: 2.0, shake: 1.1, play: 1.3 };

export interface HorseRig {
  readonly root: THREE.Group;
  onFootfall: ((leg: number, front: boolean) => void) | null;
  jump: number;
  /** head down eating grass */
  graze: boolean;
  setTack(visible: boolean): void;
  /** dress-up wardrobe items (and their colours) */
  setOutfit(o: Outfit | undefined): void;
  /** play a trick (bow, spin, wave, nod) on top of the idle pose */
  doTrick(name: string): void;
  /** freshly brushed and washed: a glossy coat */
  setShiny(on: boolean): void;
  /** life moment now playing ('' = none): sleep and nuzzle hold until cleared, shake and play end by themselves */
  readonly moment: Moment | '';
  /** full-speed riding: gallop instead of canter (rigs with a gallop clip) */
  gallop?: boolean;
  setMoment(m: Moment | ''): void;
  update(dt: number, gait: Gait, scale: number): void;
  hoofWorld(leg: number, out: THREE.Vector3): THREE.Vector3;
  dispose(): void;
}

interface Leg {
  hip: THREE.Group;
  knee: THREE.Group;
  front: boolean;
  side: number;
  offset: number;
  lastPhase: number;
}

/** Per-gait parameters: stride length (m), duty factor, leg phase offsets LF, RF, LH, RH. */
const GAITS: Record<Exclude<Gait, 'idle'>, { stride: number; duty: number; phases: number[]; swing: number; bob: number; pitch: number }> = {
  walk: { stride: 1.75, duty: 0.64, phases: [0.25, 0.75, 0.0, 0.5], swing: 0.32, bob: 0.018, pitch: 0.015 },
  trot: { stride: 2.6, duty: 0.5, phases: [0.0, 0.5, 0.5, 0.0], swing: 0.5, bob: 0.045, pitch: 0.02 },
  canter: { stride: 3.5, duty: 0.42, phases: [0.62, 0.36, 0.36, 0.0], swing: 0.62, bob: 0.075, pitch: 0.07 },
};
const SPEEDS: Record<Gait, number> = { idle: 0, walk: WALK_SPEED, trot: TROT_SPEED, canter: CANTER_SPEED };

const geoCache = new Map<string, THREE.BufferGeometry>();
function geo(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = geoCache.get(key);
  if (!g) geoCache.set(key, (g = make()));
  return g;
}

/**
 * Procedural low-poly horse built from primitives (~1.6 m at the withers).
 * Faces +Z. Purely visual: it is driven by gait + dt and reports footfalls.
 */
export class HorseModel implements HorseRig {
  readonly root = new THREE.Group();
  private body = new THREE.Group();
  private neck = new THREE.Group();
  private head = new THREE.Group();
  private tail = new THREE.Group();
  private tack = new THREE.Group();
  private legs: Leg[] = [];
  private phase = Math.random();
  private amp = 0;
  private gaitBlend: Exclude<Gait, 'idle'> = 'walk';
  private t = Math.random() * 100;
  private mats: THREE.Material[] = [];
  onFootfall: ((leg: number, front: boolean) => void) | null = null;
  /** jump phase 0..1 (0 = not jumping), set by the view */
  jump = 0;
  graze = false;
  private grazeK = 0;

  constructor(look: HorseLook) {
    const coat = this.mat(
      look.pattern === 'dapple'
        ? new THREE.MeshStandardMaterial({ map: dappleTexture(look.coat), roughness: 0.5, metalness: 0.05 })
        : new THREE.MeshStandardMaterial({ color: look.coat, roughness: 0.5, metalness: 0.05 }),
    );
    const mane = this.mat(new THREE.MeshStandardMaterial({ color: look.mane, roughness: 0.85 }));
    this.coatMats = [coat];
    addRim(coat, look.pattern === 'dapple' ? 0.12 : rimFor(look.coat));
    addRim(mane, rimFor(look.mane) * 0.7);
    const hoof = this.mat(new THREE.MeshStandardMaterial({ color: '#2a2420', roughness: 0.6 }));
    const white = this.mat(new THREE.MeshStandardMaterial({ color: '#efeae0', roughness: 0.6 }));
    const dark = this.mat(new THREE.MeshStandardMaterial({ color: '#141010', roughness: 0.3 }));
    const muzzleMat = this.mat(
      new THREE.MeshStandardMaterial({ color: new THREE.Color(look.coat).multiplyScalar(0.55), roughness: 0.6 }),
    );
    const leather = this.mat(new THREE.MeshStandardMaterial({ color: '#4a2a14', roughness: 0.5 }));
    const pad = this.mat(new THREE.MeshStandardMaterial({ color: '#f1ede3', roughness: 0.9 }));

    const add = (parent: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh => {
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };

    this.root.add(this.body);
    this.body.position.y = 0;

    // body: a lathe profile along Z gives a smooth barrel from buttock to chest
    const bodyGeom = geo('bodyLathe', () => {
      const prof: [number, number][] = [
        [0.02, -0.92], [0.2, -0.88], [0.31, -0.78], [0.37, -0.6], [0.37, -0.35], [0.35, -0.1],
        [0.35, 0.15], [0.36, 0.4], [0.35, 0.6], [0.29, 0.8], [0.16, 0.92], [0.02, 0.96],
      ];
      const g = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 16);
      g.rotateX(Math.PI / 2);
      return g;
    });
    const barrel = add(this.body, bodyGeom, coat, 0, 1.2, -0.02);
    barrel.scale.set(0.8, 1, 1);
    // croup and withers bumps, slightly flattened so they blend into the barrel
    const hq = add(this.body, geo('hq', () => new THREE.SphereGeometry(0.3, 14, 10)), coat, 0, 1.33, -0.52);
    hq.scale.set(0.98, 0.72, 1.25);
    const wi = add(this.body, geo('wi', () => new THREE.SphereGeometry(0.22, 12, 8)), coat, 0, 1.4, 0.42);
    wi.scale.set(0.8, 0.7, 1.4);
    add(this.body, geo('chest', () => new THREE.SphereGeometry(0.24, 12, 8)), coat, 0, 1.08, 0.7).scale.set(1.05, 1.1, 0.9);

    // neck: deep, laterally flattened, set forward at ~45 degrees
    this.neck.position.set(0, 1.32, 0.66);
    this.body.add(this.neck);
    const neckMesh = add(this.neck, geo('neck', () => new THREE.CylinderGeometry(0.14, 0.26, 0.86, 12).translate(0, 0.43, 0)), coat);
    neckMesh.rotation.x = 0.74;
    neckMesh.scale.set(0.6, 1, 1.12);
    // mane along the crest
    const maneMesh = add(this.neck, geo('mane', () => new THREE.BoxGeometry(0.06, 0.84, 0.1).translate(0, 0.42, 0)), mane, 0, 0.12, -0.2);
    maneMesh.rotation.x = 0.74;
    // head
    this.head.position.set(0, 0.62, 0.6);
    this.neck.add(this.head);
    const cheek = add(this.head, geo('cheek', () => new THREE.SphereGeometry(0.15, 12, 8)), coat, 0, -0.05, 0.02);
    cheek.scale.set(0.72, 1, 1.15);
    const skull = add(this.head, geo('skull', () => new THREE.CylinderGeometry(0.135, 0.095, 0.58, 10).translate(0, -0.29, 0)), coat);
    skull.rotation.x = -0.98;
    skull.scale.set(0.74, 1, 1.25);
    const muzzle = add(this.head, geo('muzzle', () => new THREE.SphereGeometry(0.115, 10, 8)), muzzleMat, 0, -0.34, 0.47);
    muzzle.scale.set(0.82, 0.9, 1.1);
    if (look.blaze) {
      const blaze = add(this.head, geo('blaze', () => new THREE.BoxGeometry(0.06, 0.02, 0.48)), white, 0, 0.0, 0.25);
      blaze.rotation.x = 0.59;
      blaze.position.set(0, -0.06, 0.31);
    }
    if (look.star && !look.blaze) {
      const star = add(this.head, geo('star', () => new THREE.BoxGeometry(0.07, 0.07, 0.02)), white, 0, 0.045, 0.165);
      star.rotation.set(0.59, 0, Math.PI / 4);
    }
    for (const s of [-1, 1]) {
      add(this.head, geo('eye', () => new THREE.SphereGeometry(0.028, 6, 5)), dark, s * 0.095, 0.0, 0.1);
      const ear = add(this.head, geo('ear', () => new THREE.ConeGeometry(0.045, 0.17, 6)), coat, s * 0.065, 0.15, -0.04);
      ear.rotation.z = -s * 0.22;
      ear.rotation.x = -0.25;
    }
    const forelock = add(this.head, geo('forelock', () => new THREE.BoxGeometry(0.08, 0.16, 0.05)), mane, 0, 0.07, 0.07);
    forelock.rotation.x = 0.5;
    // bridle noseband
    const nose = add(this.head, geo('nose', () => new THREE.TorusGeometry(0.1, 0.014, 5, 14)), leather, 0, -0.26, 0.36);
    nose.rotation.x = 0.59;
    nose.scale.set(0.85, 1.25, 1);

    // tail
    this.tail.position.set(0, 1.42, -0.95);
    this.body.add(this.tail);
    const dock = add(this.tail, geo('dock', () => new THREE.CylinderGeometry(0.06, 0.09, 0.3, 7).translate(0, -0.15, 0)), mane);
    dock.rotation.x = -0.6;
    const hair = add(this.tail, geo('hair', () => new THREE.CylinderGeometry(0.11, 0.05, 0.75, 8).translate(0, -0.375, 0)), mane, 0, -0.2, -0.13);
    hair.rotation.x = -0.15;

    // legs: LF, RF, LH, RH
    const legDefs: [boolean, number][] = [
      [true, -1],
      [true, 1],
      [false, -1],
      [false, 1],
    ];
    legDefs.forEach(([front, side], i) => {
      const hip = new THREE.Group();
      hip.position.set(side * 0.17, front ? 1.08 : 1.12, front ? 0.55 : -0.6);
      this.body.add(hip);
      const upperLen = front ? 0.5 : 0.54;
      // tapered upper leg (forearm / gaskin + thigh) as a lathe
      const upperGeom = geo(front ? 'fu2' : 'hu2', () => {
        const prof: [number, number][] = front
          ? [[0.001, 0.16], [0.12, 0.12], [0.125, -0.02], [0.1, -0.2], [0.072, -0.4], [0.062, -upperLen], [0.001, -upperLen - 0.01]]
          : [[0.001, 0.2], [0.17, 0.14], [0.18, -0.04], [0.14, -0.22], [0.085, -0.42], [0.066, -upperLen], [0.001, -upperLen - 0.01]];
        return new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)).reverse(), 10);
      });
      const upper = add(hip, upperGeom, coat);
      upper.scale.set(front ? 0.8 : 0.66, 1, front ? 1.05 : 1.35);
      const knee = new THREE.Group();
      knee.position.y = -upperLen;
      hip.add(knee);
      add(knee, geo('kneeJ', () => new THREE.SphereGeometry(0.06, 8, 6)), coat).scale.set(0.9, 1, 1.05);
      const lowerLen = front ? 0.5 : 0.48;
      add(knee, geo('lower' + lowerLen, () => new THREE.CylinderGeometry(0.046, 0.04, lowerLen, 8).translate(0, -lowerLen / 2, 0)), coat);
      if (look.socks) {
        add(knee, geo('sock' + lowerLen, () => new THREE.CylinderGeometry(0.047, 0.05, 0.2, 8).translate(0, -lowerLen + 0.1, 0)), white);
      }
      add(knee, geo('fetlock', () => new THREE.SphereGeometry(0.056, 8, 6)), look.socks ? white : coat, 0, -lowerLen + 0.02, -0.005);
      const hoofMesh = add(knee, geo('hoof', () => new THREE.CylinderGeometry(0.05, 0.068, 0.09, 10)), hoof, 0, -lowerLen - 0.03, 0.012);
      hoofMesh.scale.z = 1.15;
      this.legs.push({ hip, knee, front, side, offset: 0, lastPhase: 0 });
      void i;
    });

    // training tack: saddle pad and saddle draped over the barrel, girth strap around it
    const drape = (r: number, len: number, arc: number, key: string): THREE.BufferGeometry =>
      geo(key, () => new THREE.CylinderGeometry(r, r, len, 16, 1, true, Math.PI - arc / 2, arc).rotateX(Math.PI / 2));
    const padMesh = add(this.tack, drape(0.392, 0.62, 2.3, 'pad'), pad, 0, 1.2, 0.14);
    padMesh.scale.set(0.82, 1, 1);
    const saddle = add(this.tack, drape(0.405, 0.42, 1.5, 'saddle'), leather, 0, 1.2, 0.14);
    saddle.scale.set(0.82, 1, 1);
    const girth = add(this.tack, drape(0.385, 0.07, Math.PI * 2, 'girth'), leather, 0, 1.2, 0.3);
    girth.scale.set(0.82, 1, 1);
    for (const m of [padMesh, saddle, girth]) (m.material as THREE.Material).side = THREE.DoubleSide;
    this.tack.visible = false;
    this.body.add(this.tack);

    // simple fallback wardrobe (the authored horse.glb has nicer ones)
    const bowMat = this.mat(new THREE.MeshStandardMaterial({ color: '#ff5c9a', roughness: 0.5 }));
    const rugMat = this.mat(new THREE.MeshStandardMaterial({ color: '#3d9bff', roughness: 0.8, side: THREE.DoubleSide }));
    const blanket = add(this.body, drape(0.4, 1.15, 2.6, 'rug'), rugMat, 0, 1.2, -0.05);
    blanket.scale.set(0.83, 1, 1);
    const bow = add(this.tail, geo('bow', () => new THREE.SphereGeometry(0.09, 8, 6)), bowMat, 0, 0, 0);
    bow.scale.set(1.8, 0.8, 0.8);
    const crown = add(this.head, geo('crown', () => new THREE.TorusGeometry(0.15, 0.035, 6, 14).rotateX(Math.PI / 2)), this.mat(new THREE.MeshStandardMaterial({ color: '#ff9ccf', roughness: 0.6 })), 0, 0.12, -0.05);
    const hat = add(this.head, geo('hat', () => new THREE.ConeGeometry(0.1, 0.28, 10)), this.mat(new THREE.MeshStandardMaterial({ color: '#4dc0f2', roughness: 0.5 })), 0, 0.28, -0.06);
    this.extras = { blanket, bow, crown, hat, rugMat, bowMat };
    for (const o of [blanket, bow, crown, hat]) o.visible = false;
    if (look.unicorn) {
      const horn = add(this.head, geo('horn', () => new THREE.ConeGeometry(0.045, 0.36, 10)), this.mat(new THREE.MeshStandardMaterial({ color: '#f7e7b0', roughness: 0.3, metalness: 0.4 })), 0, 0.22, 0.12);
      horn.rotation.x = 0.5;
    }
    this.setOutfit(look.outfit);
    // body type: overall size, leg length and width (feet stay on the ground)
    const P = PROPORTIONS[typeOf(look)];
    this.body.scale.set(P.size * P.width, P.size, P.size);
    for (const l of this.legs) l.hip.scale.y = P.legs;
    this.lift = -(1 - P.legs) * 1.1 * P.size;
    this.tail.rotation.x -= P.tail;
  }

  private lift = 0;
  private coatMats: THREE.MeshStandardMaterial[] = [];

  setShiny(on: boolean): void {
    for (const m of this.coatMats) {
      m.roughness = on ? 0.22 : 0.5;
      m.envMapIntensity = on ? 1.6 : 1;
    }
  }

  private extras: { blanket: THREE.Mesh; bow: THREE.Mesh; crown: THREE.Mesh; hat: THREE.Mesh; rugMat: THREE.MeshStandardMaterial; bowMat: THREE.MeshStandardMaterial } | null = null;
  private outfit: Outfit = {};
  private tackOn = false;

  private trick = '';
  private trickT = 0;
  moment: Moment | '' = '';
  private momentT = 0;
  private sleepK = 0;

  setMoment(m: Moment | ''): void {
    if (m === this.moment) return;
    this.moment = m;
    this.momentT = 0;
  }

  /** simple model: lie down, shake, buck and nuzzle by bending the body / leg / neck groups */
  private applyMoment(dt: number): void {
    this.sleepK += ((this.moment === 'sleep' ? 1 : 0) - this.sleepK) * Math.min(1, dt * 1.6);
    if (this.sleepK > 0.001) {
      const k = this.sleepK;
      this.body.position.y -= 0.62 * k;
      this.legs.forEach((leg) => {
        leg.hip.rotation.x = THREE.MathUtils.lerp(leg.hip.rotation.x, leg.front ? -1.25 : 1.1, k);
        leg.knee.rotation.x = THREE.MathUtils.lerp(leg.knee.rotation.x, leg.front ? 2.3 : -2.0, k);
      });
      this.neck.rotation.x += 0.35 * k;
      this.body.position.y += Math.sin(this.t * 1.6) * 0.008 * k; // slow breathing
    }
    if (!this.moment || this.moment === 'sleep') return;
    this.momentT += dt;
    const len = MOMENT_SECONDS[this.moment];
    const t = this.momentT / len;
    if (this.moment !== 'nuzzle' && t >= 1) {
      this.moment = '';
      return;
    }
    const env = Math.sin(Math.min(1, t) * Math.PI);
    if (this.moment === 'shake') this.body.rotation.z = Math.sin(this.momentT * 34) * 0.1 * env;
    else if (this.moment === 'play') this.body.rotation.x += 0.28 * env;
    else if (this.moment === 'nuzzle') {
      const k = Math.min(1, this.momentT * 2);
      this.neck.rotation.y = 0.45 * k + Math.sin(this.momentT * 3) * 0.06;
      this.neck.rotation.x += 0.25 * k;
    }
  }

  doTrick(name: string): void {
    this.trick = name;
    this.trickT = 0;
  }

  /** simple model: tricks by turning the body / neck groups */
  private applyTrick(dt: number): void {
    if (!this.trick) return;
    this.trickT += dt;
    const len = this.trick === 'spin' ? 1.9 : 2.4;
    const t = this.trickT / len;
    if (t >= 1) {
      this.trick = '';
      this.body.rotation.y = 0;
      return;
    }
    const env = Math.sin(Math.min(1, t * 1.25) * Math.PI);
    if (this.trick === 'spin') this.body.rotation.y = t * t * (3 - 2 * t) * Math.PI * 2;
    else if (this.trick === 'bow') this.neck.rotation.x += 0.6 * env;
    else if (this.trick === 'nod') this.neck.rotation.x += 0.3 * Math.max(0, Math.sin(t * Math.PI * 8)) * env;
    else if (this.trick === 'wave') this.legs[0].hip.rotation.x = -1.0 * env + 0.3 * Math.sin(t * 30) * env;
  }

  setOutfit(o: Outfit | undefined): void {
    this.outfit = { ...(o ?? {}) };
    const e = this.extras;
    if (!e) return;
    e.crown.visible = !!this.outfit.crown;
    e.hat.visible = !!this.outfit.hat;
    e.bow.visible = !!this.outfit.bow;
    if (this.outfit.bow) e.bowMat.color.set(this.outfit.bow);
    if (this.outfit.blanket) e.rugMat.color.set(this.outfit.blanket);
    this.setTack(this.tackOn);
  }

  private mat<T extends THREE.Material>(m: T): T {
    this.mats.push(m);
    return m;
  }

  setTack(visible: boolean): void {
    this.tackOn = visible;
    this.tack.visible = visible || !!this.outfit.tack;
    if (this.extras) this.extras.blanket.visible = !!this.outfit.blanket && !this.tack.visible;
  }

  /** dt: real seconds, scale: sim speed multiplier (0 = paused). */
  update(dt: number, gait: Gait, scale: number): void {
    const sdt = dt * scale;
    this.t += sdt;
    const moving = gait !== 'idle';
    if (moving) this.gaitBlend = gait;
    const G = GAITS[this.gaitBlend];
    const targetAmp = moving ? 1 : 0;
    this.amp += (targetAmp - this.amp) * Math.min(1, sdt * 5);
    if (this.amp < 0.002 && !moving) this.amp = 0;

    const speed = SPEEDS[gait] || SPEEDS[this.gaitBlend] * this.amp;
    const freq = speed / G.stride;
    const prev = this.phase;
    this.phase = (this.phase + freq * sdt) % 1;

    const a = this.amp;
    // legs
    this.legs.forEach((leg, i) => {
      const p = (this.phase + G.phases[i]) % 1;
      const lp = (prev + G.phases[i]) % 1;
      let hipAng: number;
      let kneeAng: number;
      if (p < G.duty) {
        // stance: hoof planted, leg sweeps backwards
        const s = p / G.duty;
        hipAng = G.swing * (0.5 - s);
        kneeAng = 0.04;
      } else {
        // swing: leg returns forward with flexed knee
        const s = (p - G.duty) / (1 - G.duty);
        hipAng = G.swing * (-0.5 + s) + Math.sin(s * Math.PI) * 0.05;
        kneeAng = Math.sin(s * Math.PI) * (leg.front ? 1.25 : 0.95) * (0.6 + G.swing * 0.6);
      }
      // hind legs sit further back and the hock flexes forward-up
      leg.hip.rotation.x = -hipAng * a + (leg.front ? 0 : 0.06);
      leg.knee.rotation.x = (leg.front ? kneeAng : -kneeAng * 0.6) * a + (leg.front ? 0 : -0.1);
      if (a > 0.3 && lp > p && this.onFootfall) {
        // phase wrapped past touchdown
        this.onFootfall(i, leg.front);
      }
    });

    if (this.jump > 0) {
      const t = this.jump;
      const tuck = Math.sin(t * Math.PI);
      this.legs.forEach((leg) => {
        if (leg.front) {
          leg.hip.rotation.x = -0.25 - 0.75 * tuck;
          leg.knee.rotation.x = 0.4 + 1.6 * tuck;
        } else {
          leg.hip.rotation.x = 0.35 + 0.35 * Math.cos(t * Math.PI);
          leg.knee.rotation.x = -0.2 - 0.6 * tuck;
        }
      });
    }

    // body motion
    const ph = this.phase * Math.PI * 2;
    const bobFreq = this.gaitBlend === 'canter' ? 1 : 2;
    this.body.position.y = this.lift - Math.abs(Math.sin(ph * bobFreq * 0.5)) * G.bob * a * 1.4 + G.bob * a * 0.6;
    this.body.rotation.x = Math.sin(ph) * G.pitch * a;
    if (this.jump > 0) this.body.rotation.x = -0.38 * Math.cos(this.jump * Math.PI);

    // neck/head: bob when moving, slow idle behaviour otherwise
    const idleNod = Math.sin(this.t * 0.7) * 0.05 + Math.max(0, Math.sin(this.t * 0.13)) * 0.25;
    const moveNod = Math.sin(ph * (this.gaitBlend === 'walk' ? 2 : 1)) * (this.gaitBlend === 'canter' ? 0.12 : 0.06);
    this.grazeK += ((this.graze && a < 0.3 ? 1 : 0) - this.grazeK) * Math.min(1, sdt * 2);
    this.neck.rotation.x = moveNod * a + idleNod * (1 - a) * (1 - this.grazeK) + (this.gaitBlend === 'canter' ? 0.12 : 0.05) * a + this.grazeK * (1.15 + Math.sin(this.t * 6) * 0.03);
    this.head.rotation.x = -this.neck.rotation.x * 0.5;
    this.head.rotation.y = Math.sin(this.t * 0.31) * 0.15 * (1 - a);

    // tail swish
    this.tail.rotation.z = Math.sin(this.t * 1.7) * 0.18 * (1 - a * 0.6) + Math.sin(this.t * 0.4) * 0.08;
    this.tail.rotation.x = -0.2 * a + Math.sin(ph) * 0.15 * a;
    if (this.moment !== 'nuzzle') this.neck.rotation.y *= 0.85;
    if (this.moment !== 'shake') this.body.rotation.z *= 0.8;
    if (moving && this.moment && this.moment !== 'sleep') this.moment = '';
    this.applyTrick(dt);
    this.applyMoment(sdt > 0 ? sdt : dt * 0.25);
  }

  /** Approximate world position of a hoof (for dust). */
  hoofWorld(leg: number, out: THREE.Vector3): THREE.Vector3 {
    const l = this.legs[leg];
    out.set(0, -0.5, 0);
    l.knee.localToWorld(out);
    out.y = 0.05;
    return out;
  }

  dispose(): void {
    for (const m of this.mats) m.dispose();
  }
}
