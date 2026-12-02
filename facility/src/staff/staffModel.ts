import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { StaffRole } from '../core/types';
import { assets, type CharacterAsset } from '../assets/assets';
import { mergeSkinned, disposeOwned } from '../render/colorMerge';

/** Common interface for procedural and authored (GLB) people. */
export interface PersonRig {
  readonly root: THREE.Group;
  /** a gesture shown while standing still ('wave' or 'cheer'), null for none */
  pose: 'wave' | 'cheer' | null;
  update(dt: number, walking: boolean, working: boolean, carrying?: boolean): void;
  dispose(): void;
}

/** Extra looks for crowds (show day): hair, skin, which hat/ponytail parts, waving, child size. */
export interface PersonLook {
  hair?: string;
  skin?: string;
  parts?: string[];
  wave?: boolean;
  /** sitting astride (riding a horse) */
  ride?: boolean;
  kid?: boolean;
}

interface Outfit {
  top: string;
  legs: string;
  boots: string;
  hat: string;
  skin: string;
}

const OUTFITS: Record<StaffRole, Outfit> = {
  groom: { top: '#3e6b3a', legs: '#c8b48a', boots: '#3a2a1c', hat: '#2f4a32', skin: '#d9a882' },
  trainer: { top: '#1f2d4a', legs: '#efe9da', boots: '#16100c', hat: '#141821', skin: '#c99772' },
  vet: { top: '#f2f2ee', legs: '#3d6f8f', boots: '#2a2a2e', hat: '#3d6f8f', skin: '#a8754f' },
};

const geoCache = new Map<string, THREE.BufferGeometry>();
const geo = (k: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry => {
  let g = geoCache.get(k);
  if (!g) geoCache.set(k, (g = make()));
  return g;
};

/**
 * Procedural low-poly person (~1.75 m) with a role-specific outfit and prop:
 * grooms carry a bucket, trainers a helmet and whip, vets a white coat and bag.
 */
export class StaffModel implements PersonRig {
  readonly root = new THREE.Group();
  private legs: THREE.Group[] = [];
  private arms: THREE.Group[] = [];
  private torso = new THREE.Group();
  private phase = Math.random();
  private amp = 0;
  private mats: THREE.Material[] = [];

  constructor(role: StaffRole, seed: number, shirt?: string) {
    const o = { ...OUTFITS[role], ...(shirt ? { top: shirt } : {}) };
    const skinTones = ['#e0b08c', '#c99772', '#a8754f', '#7a4f33', '#f0c8a8'];
    const m = (c: string, r = 0.75): THREE.MeshStandardMaterial => {
      const mat = new THREE.MeshStandardMaterial({ color: c, roughness: r });
      this.mats.push(mat);
      return mat;
    };
    const top = m(o.top);
    const legsM = m(o.legs);
    const boots = m(o.boots, 0.4);
    const skin = m(skinTones[seed % skinTones.length], 0.7);
    const hat = m(o.hat, 0.4);
    const add = (p: THREE.Object3D, g: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh => {
      const mesh = new THREE.Mesh(g, mat);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      p.add(mesh);
      return mesh;
    };

    for (const s of [-1, 1]) {
      const hip = new THREE.Group();
      hip.position.set(s * 0.1, 0.9, 0);
      this.root.add(hip);
      add(hip, geo('thigh', () => new THREE.CylinderGeometry(0.075, 0.065, 0.45, 7).translate(0, -0.225, 0)), legsM);
      add(hip, geo('shin', () => new THREE.CylinderGeometry(0.062, 0.055, 0.42, 7).translate(0, -0.66, 0)), role === 'trainer' ? boots : legsM);
      add(hip, geo('boot', () => new THREE.BoxGeometry(0.11, 0.08, 0.22)), boots, 0, -0.86, 0.04);
      this.legs.push(hip);
    }
    this.root.add(this.torso);
    this.torso.position.y = 0.9;
    const body = add(this.torso, geo('torso', () => new THREE.CapsuleGeometry(0.17, 0.36, 4, 8).translate(0, 0.3, 0)), top);
    body.scale.set(1, 1, 0.72);
    if (role === 'vet') {
      // long white coat skirt
      add(this.torso, geo('coat', () => new THREE.CylinderGeometry(0.19, 0.24, 0.45, 9).translate(0, -0.05, 0)), top);
    }
    add(this.torso, geo('neck', () => new THREE.CylinderGeometry(0.05, 0.06, 0.08, 6)), skin, 0, 0.68, 0);
    add(this.torso, geo('head', () => new THREE.SphereGeometry(0.11, 10, 8)), skin, 0, 0.8, 0);
    if (role === 'trainer') {
      add(this.torso, geo('helmet', () => new THREE.SphereGeometry(0.125, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2)), hat, 0, 0.83, 0);
      add(this.torso, geo('peak', () => new THREE.BoxGeometry(0.16, 0.015, 0.08)), hat, 0, 0.83, 0.12);
    } else if (role === 'groom') {
      add(this.torso, geo('cap', () => new THREE.CylinderGeometry(0.115, 0.115, 0.06, 10)), hat, 0, 0.89, 0);
      add(this.torso, geo('brim', () => new THREE.BoxGeometry(0.16, 0.015, 0.1)), hat, 0, 0.87, 0.12);
    } else {
      add(this.torso, geo('hair', () => new THREE.SphereGeometry(0.115, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2.2)), m('#2b1d14'), 0, 0.82, -0.01);
      add(this.torso, geo('stetho', () => new THREE.TorusGeometry(0.09, 0.012, 4, 12, Math.PI)), m('#202020', 0.3), 0, 0.6, 0.08).rotation.z = Math.PI;
    }
    for (const s of [-1, 1]) {
      const sh = new THREE.Group();
      sh.position.set(s * 0.22, 0.56, 0);
      this.torso.add(sh);
      add(sh, geo('arm', () => new THREE.CylinderGeometry(0.05, 0.045, 0.55, 6).translate(0, -0.27, 0)), top);
      add(sh, geo('hand', () => new THREE.SphereGeometry(0.045, 6, 5)), skin, 0, -0.57, 0);
      this.arms.push(sh);
    }
    // props in the right hand
    const hand = this.arms[1];
    if (role === 'groom') {
      add(hand, geo('bucket', () => new THREE.CylinderGeometry(0.11, 0.085, 0.2, 10)), m('#c0392b', 0.5), 0, -0.68, 0);
    } else if (role === 'trainer') {
      const whip = add(hand, geo('whip', () => new THREE.CylinderGeometry(0.008, 0.008, 0.9, 4)), boots, 0, -0.55, 0.3);
      whip.rotation.x = 1.0;
    } else {
      add(hand, geo('bag', () => new THREE.BoxGeometry(0.28, 0.18, 0.12)), m('#4a2a14', 0.5), 0, -0.66, 0);
    }
    this.root.scale.setScalar(0.96 + (seed % 5) * 0.02);
  }

  /** walking: whether moving; working: small gestures. dt in sim seconds. */
  private seated = false;
  pose: 'wave' | 'cheer' | null = null;

  /** Riding pose for the simple model: legs forward and apart. */
  sitAstride(): void {
    this.seated = true;
    this.legs[0].rotation.set(-1.35, 0, 0.4);
    this.legs[1].rotation.set(-1.35, 0, -0.4);
  }

  update(dt: number, walking: boolean, working: boolean): void {
    if (this.seated) return;
    if (this.pose && !walking) {
      // simple model: right arm up waving (both arms for a cheer)
      this.phase = (this.phase + dt * 1.6) % 1;
      const w = Math.sin(this.phase * Math.PI * 2);
      this.arms[1].rotation.set(0, 0, 2.6 + w * 0.3);
      this.arms[0].rotation.set(0, 0, this.pose === 'cheer' ? -2.6 - w * 0.3 : 0);
      this.legs[0].rotation.x = this.legs[1].rotation.x = 0;
      return;
    }
    this.arms[0].rotation.z = this.arms[1].rotation.z = 0;
    this.amp += ((walking ? 1 : 0) - this.amp) * Math.min(1, dt * 6);
    if (walking) this.phase = (this.phase + dt * 1.15) % 1;
    const s = Math.sin(this.phase * Math.PI * 2);
    this.legs[0].rotation.x = s * 0.55 * this.amp;
    this.legs[1].rotation.x = -s * 0.55 * this.amp;
    this.arms[0].rotation.x = -s * 0.45 * this.amp;
    this.arms[1].rotation.x = s * 0.35 * this.amp;
    this.torso.position.y = 0.9 + Math.abs(Math.cos(this.phase * Math.PI * 2)) * 0.03 * this.amp;
    if (working && !walking) {
      this.phase = (this.phase + dt * 0.6) % 1;
      this.arms[1].rotation.x = -0.6 + Math.sin(this.phase * Math.PI * 2) * 0.5;
      this.arms[0].rotation.x = -0.3 + Math.cos(this.phase * Math.PI * 2) * 0.3;
      this.torso.rotation.x = 0.15 + Math.sin(this.phase * Math.PI * 2) * 0.08;
    } else this.torso.rotation.x *= 0.9;
  }

  dispose(): void {
    for (const m of this.mats) m.dispose();
  }
}

const WAVE_Q = new THREE.Quaternion();
const RIDE_Q = new THREE.Quaternion();
const RIDE_X = new THREE.Vector3(1, 0, 0);
const RIDE_Z = new THREE.Vector3(0, 0, 1);
const WAVE_AXIS = new THREE.Vector3(0, 0, 1);
const HAIR = ['#2b1d14', '#6b4226', '#c9a25a', '#1a1412', '#8a3b1c'];
const SKIN = ['#e0b08c', '#c99772', '#a8754f', '#7a4f33', '#f0c8a8'];

/** Skinned authored person (person.glb) with role tints and idle/walk/carry/brush clips. */
export class GltfPerson implements PersonRig {
  readonly root = new THREE.Group();
  private mixer: THREE.AnimationMixer;
  private actions = new Map<string, THREE.AnimationAction>();
  private current: THREE.AnimationAction | null = null;
  private currentName = '';
  private mats: THREE.Material[] = [];
  private bucket: THREE.Object3D | null = null;
  private brush: THREE.Object3D | null = null;
  private arms: { bone: THREE.Object3D; rest: THREE.Quaternion; side: number }[] = [];
  private legs: { bone: THREE.Object3D; rest: THREE.Quaternion; name: string }[] = [];
  private wave = false;
  private ride = false;
  private waveT = Math.random() * 10;
  pose: 'wave' | 'cheer' | null = null;

  constructor(asset: CharacterAsset, role: StaffRole, seed: number, shirt?: string, look: PersonLook = {}) {
    const o = { ...OUTFITS[role], ...(shirt ? { top: shirt } : {}) };
    const model = cloneSkinned(asset.scene);
    this.root.add(model);
    model.traverse((n) => {
      // outfit variants: everything hidden by default, then shown per role
      const nm = n.name.toLowerCase();
      const ROLE_PARTS: Record<StaffRole, string[]> = { groom: ['hat'], trainer: ['cap'], vet: ['vet_coat', 'ponytail'] };
      if (['hat', 'cap', 'vet_coat', 'ponytail'].includes(nm)) n.visible = (look.parts ?? ROLE_PARTS[role]).includes(nm);
      if (nm === 'uarm_l' || nm === 'uarm_r') this.arms.push({ bone: n, rest: n.quaternion.clone(), side: nm === 'uarm_l' ? 1 : -1 });
      if (['uleg_l', 'uleg_r', 'lleg_l', 'lleg_r'].includes(nm)) this.legs.push({ bone: n, rest: n.quaternion.clone(), name: nm });
      if (nm === 'prop_bucket') {
        this.bucket = n;
        n.visible = false;
      }
      if (nm === 'prop_brush') {
        this.brush = n;
        n.visible = false;
      }
      const m = n as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      m.frustumCulled = false;
      const list = ([] as THREE.Material[]).concat(m.material).map((mat) => {
        const c = mat.clone() as THREE.MeshStandardMaterial;
        const name = mat.name.toLowerCase();
        if (name.startsWith('shirt')) c.color.set(o.top);
        else if (name.startsWith('pants')) c.color.set(o.legs);
        else if (name.startsWith('skin')) c.color.set(look.skin ?? SKIN[seed % SKIN.length]);
        else if (name.startsWith('hair')) c.color.set(look.hair ?? HAIR[(seed * 7) % HAIR.length]);
        else if (name.startsWith('hat')) c.color.set(o.hat);
        this.mats.push(c);
        return c;
      });
      m.material = Array.isArray(m.material) ? list : list[0];
    });
    // one draw call for the body instead of one per colour (accessories stay separate for toggling)
    mergeSkinned(model);
    this.mixer = new THREE.AnimationMixer(model);
    for (const clip of asset.animations) this.actions.set(clip.name.toLowerCase(), this.mixer.clipAction(clip));
    this.play('idle');
    this.wave = !!look.wave;
    this.ride = !!look.ride;
    this.root.scale.setScalar(look.kid ? 0.65 : 0.96 + (seed % 5) * 0.02);
  }

  private play(name: string): void {
    if (name === this.currentName) return;
    const next = this.actions.get(name) ?? this.actions.get('idle');
    if (!next) return;
    next.reset().play();
    if (this.current) this.current.crossFadeTo(next, 0.25, false);
    this.current = next;
    this.currentName = name;
  }

  update(dt: number, walking: boolean, working: boolean, carrying = false): void {
    const carry = walking && carrying && this.actions.has('carry');
    const brushing = !walking && working;
    // authored clips when the model has them: seated riding, waving, cheering
    const rideClip = this.ride && this.actions.has('ride');
    const gesture = !walking && !this.ride ? this.pose ?? (this.wave && this.actions.has('wave') ? 'wave' : null) : null;
    const gestureClip = gesture && this.actions.has(gesture) ? gesture : null;
    this.play(rideClip ? 'ride' : gestureClip ?? (carry ? 'carry' : walking ? 'walk' : brushing ? 'brush' : 'idle'));
    if (this.bucket) this.bucket.visible = carry;
    if (this.brush) this.brush.visible = brushing;
    for (const a of this.arms) a.bone.quaternion.copy(a.rest);
    for (const l of this.legs) l.bone.quaternion.copy(l.rest);
    this.mixer.update(dt);
    if (this.ride && !rideClip) {
      // no "ride" clip: astride by bending the leg bones (thighs forward and apart, knees down)
      for (const l of this.legs) {
        const side = l.name.endsWith('_l') ? 1 : -1;
        if (l.name.startsWith('u')) {
          RIDE_Q.setFromAxisAngle(RIDE_X, -1.35);
          l.bone.quaternion.premultiply(RIDE_Q);
          RIDE_Q.setFromAxisAngle(RIDE_Z, 0.42 * side);
          l.bone.quaternion.premultiply(RIDE_Q);
        } else {
          RIDE_Q.setFromAxisAngle(RIDE_X, 1.25);
          l.bone.quaternion.multiply(RIDE_Q);
        }
      }
    }
    if ((this.wave || this.pose) && !walking && !gestureClip && !this.ride) {
      // cheer: one arm (or both) up, waving side to side
      this.waveT += dt;
      for (const a of this.arms) {
        if (a.side > 0 && Math.sin(this.waveT * 0.7) < 0.3) continue;
        const ang = (2.5 + Math.sin(this.waveT * 7 + a.side) * 0.28) * a.side;
        WAVE_Q.setFromAxisAngle(WAVE_AXIS, ang);
        a.bone.quaternion.premultiply(WAVE_Q);
      }
    }
  }

  dispose(): void {
    this.mixer.stopAllAction();
    for (const m of this.mats) m.dispose();
    disposeOwned(this.root);
  }
}

/** Authored person if available, else the procedural one. */
export function createPersonRig(role: StaffRole, seed: number, shirt?: string, look?: PersonLook): PersonRig {
  if (assets.person) return new GltfPerson(assets.person, role, seed, shirt, look);
  const m = new StaffModel(role, seed, shirt);
  if (look?.kid) m.root.scale.setScalar(0.65);
  if (look?.ride) m.sitAstride();
  return m;
}
