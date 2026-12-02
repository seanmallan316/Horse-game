import * as THREE from 'three';
import type { Gait } from '../core/types';
import { CANTER_SPEED, TROT_SPEED, WALK_SPEED } from '../core/constants';

export interface HorseLook {
  coat: string;
  mane: string;
  socks: boolean;
  blaze: boolean;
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
export class HorseModel {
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

  constructor(look: HorseLook) {
    const coat = this.mat(new THREE.MeshStandardMaterial({ color: look.coat, roughness: 0.5, metalness: 0.05 }));
    const mane = this.mat(new THREE.MeshStandardMaterial({ color: look.mane, roughness: 0.85 }));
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

    // barrel
    const barrel = add(this.body, geo('barrel', () => new THREE.CapsuleGeometry(0.33, 0.95, 6, 12).rotateX(Math.PI / 2)), coat, 0, 1.22, -0.02);
    barrel.scale.set(0.86, 1.04, 1);
    // hindquarters and shoulders
    const hq = add(this.body, geo('hq', () => new THREE.SphereGeometry(0.37, 12, 10)), coat, 0, 1.27, -0.62);
    hq.scale.set(0.95, 1.0, 1.05);
    const sh = add(this.body, geo('sh', () => new THREE.SphereGeometry(0.34, 12, 10)), coat, 0, 1.24, 0.55);
    sh.scale.set(0.9, 1.05, 1);
    // chest
    add(this.body, geo('chest', () => new THREE.SphereGeometry(0.27, 10, 8)), coat, 0, 1.08, 0.72);

    // neck
    this.neck.position.set(0, 1.42, 0.72);
    this.body.add(this.neck);
    const neckMesh = add(this.neck, geo('neck', () => new THREE.CylinderGeometry(0.15, 0.25, 0.9, 10).translate(0, 0.45, 0)), coat);
    neckMesh.rotation.x = 0.68;
    neckMesh.scale.set(0.8, 1, 1.15);
    // mane along the crest
    const maneMesh = add(this.neck, geo('mane', () => new THREE.BoxGeometry(0.07, 0.9, 0.12).translate(0, 0.45, 0)), mane, 0, 0.06, -0.12);
    maneMesh.rotation.x = 0.68;
    // forelock / head
    this.head.position.set(0, 0.68, 0.6);
    this.neck.add(this.head);
    const skull = add(this.head, geo('skull', () => new THREE.CylinderGeometry(0.15, 0.1, 0.62, 9).translate(0, -0.31, 0)), coat);
    skull.rotation.x = -0.93;
    skull.scale.set(0.85, 1, 1.15);
    const muzzle = add(this.head, geo('muzzle', () => new THREE.SphereGeometry(0.11, 9, 7)), muzzleMat, 0, -0.37, 0.5);
    muzzle.scale.set(0.95, 0.9, 1.1);
    if (look.blaze) {
      const blaze = add(this.head, geo('blaze', () => new THREE.BoxGeometry(0.06, 0.02, 0.5)), white, 0, 0.0, 0.25);
      blaze.rotation.x = 0.64;
      blaze.position.set(0, -0.09, 0.33);
    }
    for (const s of [-1, 1]) {
      add(this.head, geo('eye', () => new THREE.SphereGeometry(0.03, 6, 5)), dark, s * 0.11, 0.02, 0.1);
      const ear = add(this.head, geo('ear', () => new THREE.ConeGeometry(0.045, 0.16, 5)), coat, s * 0.07, 0.15, -0.02);
      ear.rotation.z = -s * 0.25;
      ear.rotation.x = -0.15;
    }
    const forelock = add(this.head, geo('forelock', () => new THREE.BoxGeometry(0.08, 0.16, 0.05)), mane, 0, 0.08, 0.06);
    forelock.rotation.x = 0.4;
    // bridle noseband + cheek piece
    const nose = add(this.head, geo('nose', () => new THREE.TorusGeometry(0.115, 0.014, 5, 12)), leather, 0, -0.27, 0.36);
    nose.rotation.x = 0.64;
    nose.scale.set(1, 1.15, 1);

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
      hip.position.set(side * 0.19, front ? 1.08 : 1.12, front ? 0.56 : -0.64);
      this.body.add(hip);
      const upperLen = front ? 0.5 : 0.54;
      const upper = add(
        hip,
        geo(front ? 'fu' : 'hu', () => new THREE.CylinderGeometry(front ? 0.085 : 0.11, front ? 0.07 : 0.075, upperLen, 8).translate(0, -upperLen / 2, 0)),
        coat,
      );
      if (!front) upper.scale.set(1, 1, 1.4);
      const knee = new THREE.Group();
      knee.position.y = -upperLen;
      hip.add(knee);
      const lowerLen = front ? 0.5 : 0.48;
      add(
        knee,
        geo('lower' + lowerLen, () => new THREE.CylinderGeometry(0.048, 0.043, lowerLen, 7).translate(0, -lowerLen / 2, 0)),
        look.socks ? white : coat,
      );
      add(knee, geo('fetlock', () => new THREE.SphereGeometry(0.058, 7, 5)), look.socks ? white : coat, 0, -lowerLen + 0.02, 0);
      const hoofMesh = add(knee, geo('hoof', () => new THREE.CylinderGeometry(0.055, 0.07, 0.09, 8)), hoof, 0, -lowerLen - 0.03, 0.01);
      hoofMesh.scale.z = 1.15;
      this.legs.push({ hip, knee, front, side, offset: 0, lastPhase: 0 });
      void i;
    });

    // training tack (saddle pad + saddle), toggled by the view
    const padMesh = add(this.tack, geo('pad', () => new THREE.BoxGeometry(0.76, 0.04, 0.62)), pad, 0, 1.56, 0.12);
    padMesh.scale.set(1, 1, 1);
    add(this.tack, geo('saddle', () => new THREE.BoxGeometry(0.5, 0.1, 0.46)), leather, 0, 1.6, 0.12);
    add(this.tack, geo('girth', () => new THREE.BoxGeometry(0.72, 0.06, 0.1)), leather, 0, 1.2, 0.18).scale.set(1, 1, 1);
    this.tack.visible = false;
    this.body.add(this.tack);
  }

  private mat<T extends THREE.Material>(m: T): T {
    this.mats.push(m);
    return m;
  }

  setTack(visible: boolean): void {
    this.tack.visible = visible;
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

    // body motion
    const ph = this.phase * Math.PI * 2;
    const bobFreq = this.gaitBlend === 'canter' ? 1 : 2;
    this.body.position.y = -Math.abs(Math.sin(ph * bobFreq * 0.5)) * G.bob * a * 1.4 + G.bob * a * 0.6;
    this.body.rotation.x = Math.sin(ph) * G.pitch * a;

    // neck/head: bob when moving, slow idle behaviour otherwise
    const idleNod = Math.sin(this.t * 0.7) * 0.05 + Math.max(0, Math.sin(this.t * 0.13)) * 0.25;
    const moveNod = Math.sin(ph * (this.gaitBlend === 'walk' ? 2 : 1)) * (this.gaitBlend === 'canter' ? 0.12 : 0.06);
    this.neck.rotation.x = moveNod * a + idleNod * (1 - a) + (this.gaitBlend === 'canter' ? 0.12 : 0.05) * a;
    this.head.rotation.x = -this.neck.rotation.x * 0.5;
    this.head.rotation.y = Math.sin(this.t * 0.31) * 0.15 * (1 - a);

    // tail swish
    this.tail.rotation.z = Math.sin(this.t * 1.7) * 0.18 * (1 - a * 0.6) + Math.sin(this.t * 0.4) * 0.08;
    this.tail.rotation.x = -0.2 * a + Math.sin(ph) * 0.15 * a;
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
