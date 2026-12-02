import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { CANTER_SPEED, TROT_SPEED, WALK_SPEED } from '../core/constants';
import type { Gait } from '../core/types';
import type { CharacterAsset } from '../assets/assets';
import type { HorseLook, HorseRig } from './horseModel';
import { addRim, rimFor } from '../render/rim';

const DEFAULT_STRIDE = { walk: 1.75, trot: 2.6, canter: 3.5 };
const SPEED: Record<Exclude<Gait, 'idle'>, number> = { walk: WALK_SPEED, trot: TROT_SPEED, canter: CANTER_SPEED };
/** Leg footfall phase offsets LF, RF, LH, RH per locomotion clip cycle. */
const PHASES: Record<Exclude<Gait, 'idle'>, number[]> = {
  walk: [0.25, 0.75, 0.0, 0.5],
  trot: [0.0, 0.5, 0.5, 0.0],
  canter: [0.62, 0.36, 0.36, 0.0],
};
const LEG_OFFSETS = [
  new THREE.Vector3(-0.17, 0, 0.6),
  new THREE.Vector3(0.17, 0, 0.6),
  new THREE.Vector3(-0.17, 0, -0.6),
  new THREE.Vector3(0.17, 0, -0.6),
];

/** Object-space procedural dapples for the Coat material (no UVs needed). */
function addDapple(mat: THREE.MeshStandardMaterial): void {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDapPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDapPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vDapPos;
float dHash(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float dCell(vec3 p){
  vec3 i = floor(p); vec3 f = fract(p); float d = 1.0;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
    vec3 o = vec3(float(x), float(y), float(z));
    vec3 r = o + vec3(dHash(i + o), dHash(i + o + 7.1), dHash(i + o + 3.3)) - f;
    d = min(d, dot(r, r));
  }
  return sqrt(d);
}`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
{
  float c = dCell(vDapPos * 7.0);
  float ring = smoothstep(0.18, 0.42, c);
  diffuseColor.rgb = mix(vec3(0.93, 0.92, 0.89), diffuseColor.rgb * 0.72, ring);
}`,
      );
  };
  mat.customProgramCacheKey = () => 'dapple';
}

/**
 * Skinned authored horse (horse.glb) driven like the procedural HorseModel:
 * gait -> crossfaded clip with playback rate synced to ground speed via strideMetres.
 */
export class GltfHorse implements HorseRig {
  readonly root = new THREE.Group();
  onFootfall: ((leg: number, front: boolean) => void) | null = null;
  jump = 0;
  graze = false;
  private model: THREE.Object3D;
  private mixer: THREE.AnimationMixer;
  private actions = new Map<string, THREE.AnimationAction>();
  private current: THREE.AnimationAction | null = null;
  private currentName = '';
  private tack: THREE.Object3D | null = null;
  private lastPhase = 0;
  private gaitNow: Gait = 'idle';
  private mats: THREE.Material[] = [];
  private stride: Record<'walk' | 'trot' | 'canter', number>;

  constructor(asset: CharacterAsset, look: HorseLook) {
    const model = cloneSkinned(asset.scene);
    this.model = model;
    this.root.add(model);
    this.stride = { ...DEFAULT_STRIDE, ...asset.strideMetres };
    model.traverse((o) => {
      const n = o.name.toLowerCase();
      if (n === 'tack') this.tack = o;
      // dress-up accessories (horn, flower crown, bow, blanket, party hat) stay hidden for now
      if (n.startsWith('acc_')) o.visible = false;
      if (n.startsWith('mark_')) {
        if (n === 'mark_blaze') o.visible = !!look.blaze;
        else if (n === 'mark_star') o.visible = !!look.star && !look.blaze;
        else if (n.startsWith('mark_sock')) o.visible = !!look.socks;
      }
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      m.receiveShadow = true;
      m.frustumCulled = false;
      const list = ([] as THREE.Material[]).concat(m.material).map((mat) => {
        const name = mat.name.toLowerCase();
        const c = mat.clone() as THREE.MeshStandardMaterial;
        if (name.startsWith('coat')) {
          c.color.set(look.coat);
          if (look.pattern === 'dapple') addDapple(c);
          addRim(c, look.pattern === 'dapple' ? 0.12 : rimFor(look.coat));
        } else if (name.startsWith('mane')) {
          c.color.set(look.mane);
          addRim(c, rimFor(look.mane) * 0.7);
        }
        this.mats.push(c);
        return c;
      });
      m.material = Array.isArray(m.material) ? list : list[0];
    });
    if (this.tack) this.tack.visible = false;
    this.mixer = new THREE.AnimationMixer(model);
    for (const clip of asset.animations) this.actions.set(clip.name.toLowerCase(), this.mixer.clipAction(clip));
    this.play('idle', 0);
  }

  private play(name: string, fade: number): void {
    if (name === this.currentName) return;
    const next = this.actions.get(name) ?? this.actions.get('idle') ?? null;
    if (!next) return;
    next.reset();
    next.enabled = true;
    next.setEffectiveWeight(1);
    next.play();
    if (this.current && fade > 0) this.current.crossFadeTo(next, fade, false);
    else this.current?.stop();
    this.current = next;
    this.currentName = name;
  }

  setTack(v: boolean): void {
    if (this.tack) this.tack.visible = v;
  }

  update(dt: number, gait: Gait, scale: number): void {
    const jumpClip = this.actions.get('jump');
    if (this.jump > 0 && jumpClip) {
      this.play('jump', 0.12);
      jumpClip.paused = true;
      jumpClip.time = this.jump * jumpClip.getClip().duration;
      this.mixer.update(0);
      this.model.rotation.x = -0.3 * Math.cos(this.jump * Math.PI);
      return;
    }
    this.model.rotation.x *= 0.8;
    const want = gait === 'idle' ? (this.graze && this.actions.has('graze') ? 'graze' : 'idle') : gait;
    if (want !== this.currentName || gait !== this.gaitNow) {
      this.gaitNow = gait;
      this.play(want, 0.3);
    }
    if (this.current) {
      this.current.paused = false;
      if (gait !== 'idle') {
        const dur = this.current.getClip().duration || 1;
        // one clip cycle covers one stride: rate = ground speed / stride length * cycle length
        this.current.timeScale = (SPEED[gait] / this.stride[gait]) * dur;
      } else this.current.timeScale = 1;
    }
    this.mixer.update(dt * scale);
    if (gait !== 'idle' && this.current && this.onFootfall) {
      const dur = this.current.getClip().duration || 1;
      const phase = (this.current.time % dur) / dur;
      PHASES[gait].forEach((off, i) => {
        const a = (this.lastPhase + 1 - off) % 1;
        const b = (phase + 1 - off) % 1;
        if (b < a) this.onFootfall!(i, i < 2);
      });
      this.lastPhase = phase;
    }
  }

  hoofWorld(leg: number, out: THREE.Vector3): THREE.Vector3 {
    out.copy(LEG_OFFSETS[leg]);
    this.root.localToWorld(out);
    out.y = 0.05;
    return out;
  }

  dispose(): void {
    this.mixer.stopAllAction();
    for (const m of this.mats) m.dispose();
  }
}
