import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { CANTER_SPEED, TROT_SPEED, WALK_SPEED } from '../core/constants';
import type { Gait, Outfit } from '../core/types';
import type { CharacterAsset } from '../assets/assets';
import { MOMENT_SECONDS, type HorseLook, type HorseRig, type Moment } from './horseModel';
import { addRim, rimFor } from '../render/rim';
import { PROPORTIONS, typeOf } from './breeds';
import { mergeSkinned, disposeOwned } from '../render/colorMerge';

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

/** Shared clock for the unicorn shimmer (advanced by the horse view). */
export const horseFx = { uTime: { value: 0 } };

/** Chain an extra onBeforeCompile patch onto a material (keeps earlier patches). */
function chain(mat: THREE.Material, key: string, fn: (shader: THREE.WebGLProgramParametersWithUniforms) => void): void {
  const prev = mat.onBeforeCompile.bind(mat);
  const prevKey = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    fn(shader);
  };
  mat.customProgramCacheKey = () => `${prevKey()}|${key}`;
  mat.needsUpdate = true;
}

const POS_VARYING = (name: string) => (shader: THREE.WebGLProgramParametersWithUniforms): void => {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\nvarying vec3 ${name};`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>\n${name} = position;`);
};

/** Pastel rainbow along the mane and tail (object space, no UVs needed). */
function addRainbow(mat: THREE.MeshStandardMaterial): void {
  mat.color.set('#ffffff');
  chain(mat, 'rainbow', (shader) => {
    POS_VARYING('vRbPos')(shader);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vRbPos;').replace(
      '#include <map_fragment>',
      `#include <map_fragment>
{
  float hue = fract(vRbPos.y * 0.75 + vRbPos.z * 0.45);
  vec3 rb = clamp(abs(mod(hue * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
  diffuseColor.rgb = mix(rb, vec3(1.0), 0.38);
}`,
    );
  });
}

/**
 * White markings on the realistic horse's coat, painted in its bind-pose (object) space so they stay put while
 * it moves: socks on the lower legs (all four, or just the hind ones) and a blaze / star down the face.
 */
function addMarkings(mat: THREE.MeshStandardMaterial, socks: number, blaze: boolean, star: boolean): void {
  chain(mat, `mark${socks}${blaze ? 'b' : ''}${star ? 's' : ''}`, (shader) => {
    POS_VARYING('vMkPos')(shader);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vMkPos;').replace(
      '#include <map_fragment>',
      `#include <map_fragment>
{
  float m = 0.0;
  ${socks ? `
  // socks: white from the hoof up to just above the fetlock (hind only when socks == 1)
  float legs = ${socks >= 2 ? '1.0' : 'step(vMkPos.z, 0.1)'};
  m = max(m, legs * (1.0 - smoothstep(0.3, 0.36, vMkPos.y)));` : ''}
  ${blaze ? `
  // blaze: a stripe down the front of the face
  float bx = 1.0 - smoothstep(0.035, 0.055, abs(vMkPos.x - 0.05));
  m = max(m, bx * step(1.5, vMkPos.z) * step(1.25, vMkPos.y));` : ''}
  ${star && !blaze ? `
  // star: a small patch on the forehead
  float sd = length(vec2(vMkPos.x - 0.05, (vMkPos.y - 1.78) * 0.8));
  m = max(m, (1.0 - smoothstep(0.045, 0.065, sd)) * step(1.45, vMkPos.z));` : ''}
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.91, 0.87), m);
}`,
    );
  });
}

/** Pearly coat: a soft shifting pastel sheen at grazing angles. */
function addPearl(mat: THREE.MeshStandardMaterial): void {
  chain(mat, 'pearl', (shader) => {
    shader.uniforms.uFxTime = horseFx.uTime;
    POS_VARYING('vPlPos')(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPlPos;\nuniform float uFxTime;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
{
  float f = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 1.8);
  float hue = fract(vPlPos.y * 0.6 + vPlPos.z * 0.35 + uFxTime * 0.05);
  vec3 rb = clamp(abs(mod(hue * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
  totalEmissiveRadiance += mix(rb, vec3(1.0), 0.25) * f * 0.09;
}`,
      );
  });
}

/** Mud painted on the coat: per-vertex amount (erased by brushing) shaped by object-space noise. */
function addMud(mat: THREE.MeshStandardMaterial): void {
  chain(mat, 'mud', (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aMud;\nvarying float vMud;\nvarying vec3 vMudPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMud = aMud;\nvMudPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying float vMud;
varying vec3 vMudPos;
float mHash(vec3 p){ return fract(sin(dot(p, vec3(17.1, 113.7, 51.3))) * 43758.5453); }
float mNoise(vec3 p){
  vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(mHash(i), mHash(i + vec3(1,0,0)), f.x), mix(mHash(i + vec3(0,1,0)), mHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(mHash(i + vec3(0,0,1)), mHash(i + vec3(1,0,1)), f.x), mix(mHash(i + vec3(0,1,1)), mHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
{
  float n1 = mNoise(vMudPos * 8.0);
  float n2 = mNoise(vMudPos * 24.0);
  float mv = vMud + (n1 - 0.5) * 0.38 + (n2 - 0.5) * 0.16;
  float mm = smoothstep(0.4, 0.52, mv) * step(0.02, vMud);
  vec3 mudC = mix(vec3(0.055, 0.032, 0.016), vec3(0.12, 0.072, 0.036), mNoise(vMudPos * 40.0));
  diffuseColor.rgb = mix(diffuseColor.rgb, mudC, mm * 0.96);
  roughnessFactor = mix(roughnessFactor, 1.0, mm);
}`,
      );
  });
}

/**
 * Scale an accessory's (shared, bind-space) geometry about its own centre, once per asset,
 * so it reads better from the farm camera without moving off the head.
 */
function enlargeOnce(node: THREE.Object3D, k: number): void {
  const meshes: THREE.Mesh[] = [];
  node.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
  });
  if (!meshes.length || meshes[0].geometry.userData.enlarged) return;
  const box = new THREE.Box3();
  for (const m of meshes) {
    m.geometry.computeBoundingBox();
    box.union(m.geometry.boundingBox!);
  }
  const c = box.getCenter(new THREE.Vector3());
  for (const m of meshes) {
    const g = m.geometry;
    g.translate(-c.x, -c.y, -c.z);
    g.scale(k, k, k);
    g.translate(c.x, c.y + (k - 1) * (c.y - box.min.y) * 0.5, c.z);
    g.userData.enlarged = true;
    g.computeBoundingSphere();
  }
}

interface MudState {
  mesh: THREE.SkinnedMesh;
  attr: THREE.BufferAttribute;
  verts: number[];
  total: number;
}

/** Realistic horse rig (Equinox Realms): the toy rig's logical bone names mapped to its bones. */
const REAL_BONES: Record<string, string> = {
  Head: 'head',
  Neck_02: 'neck',
  Root: 'body',
  Tail_01: 'tail1',
  Tail_02: 'tail2',
  F_Thigh_02_L: 'u_lf',
  F_Shin_L: 'l_lf',
};
/** the realistic horse is a full 16-hand horse: a touch smaller so it fits the stalls next to people */
const REAL_SCALE = 0.9;
/** gallop: ride mode at full speed (m/s) */
export const GALLOP_SPEED = 9.2;

/** Simple dress-up pieces for a rig without authored accessories, placed in model space (metres). */
function buildAccessories(model: THREE.Object3D, mats: THREE.Material[]): Map<string, THREE.Object3D> {
  const out = new Map<string, THREE.Object3D>();
  const bones = new Map<string, THREE.Bone>();
  model.updateMatrixWorld(true);
  model.traverse((o) => {
    if ((o as THREE.Bone).isBone) bones.set(o.name, o as THREE.Bone);
  });
  const inv = new THREE.Matrix4().copy(model.matrixWorld).invert();
  const at = (name: string): THREE.Vector3 | null => {
    const b = bones.get(name);
    return b ? b.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv) : null;
  };
  const mat = (color: string, opts: Partial<THREE.MeshStandardMaterialParameters> = {}): THREE.MeshStandardMaterial => {
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...opts });
    mats.push(m);
    return m;
  };
  const attach = (key: string, obj: THREE.Object3D, bone: string): void => {
    const b = bones.get(bone);
    if (!b) return;
    obj.visible = false;
    obj.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = true;
    });
    model.add(obj);
    obj.updateMatrixWorld(true);
    b.attach(obj);
    out.set(key, obj);
  };
  const head = at('Head');
  const neck = at('Neck_02');
  const withers = at('Bone');
  const hips = at('Bone_001');
  if (head) {
    // unicorn horn: on the forehead, leaning forward
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.36, 12), mat('#f7e9ff', { emissive: '#7a5a9a', emissiveIntensity: 0.25, roughness: 0.3 }));
    horn.position.copy(head).add(new THREE.Vector3(0, 0.1, 0.2));
    horn.rotation.x = 0.75;
    attach('acc_horn', horn, 'Head');
    // flower crown on the poll
    const crown = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.025, 6, 18), mat('#5aa84a'));
    ring.rotation.x = Math.PI / 2;
    crown.add(ring);
    const petals = ['#ff7aa2', '#ffd34d', '#ffffff', '#b388ff', '#ff9a4d', '#7ad3ff'];
    for (let i = 0; i < 6; i++) {
      const f = new THREE.Mesh(new THREE.SphereGeometry(0.042, 8, 6), mat(petals[i], { emissive: petals[i], emissiveIntensity: 0.18 }));
      const a = (i / 6) * Math.PI * 2;
      f.position.set(Math.cos(a) * 0.13, 0.02, Math.sin(a) * 0.13);
      crown.add(f);
    }
    crown.position.copy(head).add(new THREE.Vector3(0, 0.12, 0.02));
    crown.rotation.x = -0.35;
    attach('acc_flower_crown', crown, 'Head');
    // party hat
    const hat = new THREE.Group();
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.28, 16), mat('#ff5c8a'));
    cone.position.y = 0.14;
    const pom = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), mat('#ffd34d'));
    pom.position.y = 0.3;
    hat.add(cone, pom);
    hat.position.copy(head).add(new THREE.Vector3(0, 0.1, 0.0));
    hat.rotation.x = -0.25;
    attach('acc_party_hat', hat, 'Head');
  }
  if (neck) {
    // a bow tied in the mane
    const bow = new THREE.Group();
    const bm = mat('#ff5c8a');
    bm.userData.tint = 'bow';
    for (const sx of [-1, 1]) {
      const loop = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.14, 10), bm);
      loop.rotation.z = (sx * Math.PI) / 2;
      loop.position.x = sx * 0.07;
      bow.add(loop);
    }
    bow.add(new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), bm));
    bow.position.copy(neck).add(new THREE.Vector3(0, 0.2, -0.08));
    attach('acc_bow', bow, 'Neck_02');
  }
  if (withers && hips) {
    // a warm blanket over the back (a half shell from withers to hips)
    const len = Math.abs(withers.z - hips.z) + 0.4;
    const geo = new THREE.CylinderGeometry(0.34, 0.34, len, 18, 1, true, -Math.PI / 2, Math.PI);
    geo.rotateX(Math.PI / 2);
    const rm = mat('#c8463c', { side: THREE.DoubleSide, roughness: 0.9 });
    rm.userData.tint = 'rug';
    const rug = new THREE.Mesh(geo, rm);
    rug.position.set((withers.x + hips.x) / 2, (withers.y + hips.y) / 2 - 0.1, (withers.z + hips.z) / 2);
    rug.scale.set(1, 0.75, 1);
    attach('acc_blanket', rug, 'Bone_001');
    // saddle for rides and training (a seat and a pad)
    const tack = new THREE.Group();
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.62, 16, 1, true, -Math.PI / 2, Math.PI), mat('#f3ead7', { side: THREE.DoubleSide, roughness: 0.95 }));
    pad.rotation.x = Math.PI / 2;
    pad.scale.set(1, 1, 0.72);
    const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.46, 16, 1, true, -Math.PI / 2, Math.PI), mat('#6b3a1e', { side: THREE.DoubleSide, roughness: 0.55 }));
    seat.rotation.x = Math.PI / 2;
    seat.scale.set(1, 1, 0.78);
    seat.position.y = 0.03;
    tack.add(pad, seat);
    tack.position.set(withers.x, withers.y - 0.08, withers.z - 0.38);
    attach('tack', tack, 'Bone_001');
  }
  return out;
}

const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _q3 = new THREE.Quaternion();
const _v1 = new THREE.Vector3();
const AX_Y = new THREE.Vector3(0, 1, 0);
const AX_Z = new THREE.Vector3(0, 0, 1);
const AX_X = new THREE.Vector3(1, 0, 0);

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
  private acc = new Map<string, THREE.Object3D>();
  private tint = new Map<string, THREE.MeshStandardMaterial>();
  private outfit: Outfit = {};
  private tackOn = false;
  private unicorn: boolean;
  private bodyMesh: THREE.SkinnedMesh | null = null;
  private coatMat: THREE.MeshStandardMaterial | null = null;
  private mud: MudState | null = null;
  private bones = new Map<string, { bone: THREE.Bone; rest: THREE.Quaternion }>();
  private trickName = '';
  private legBones: THREE.Bone[] = [];
  private ankles: THREE.Bone[] = [];
  private prop = PROPORTIONS.riding;
  private trickT = 0;
  moment: Moment | '' = '';
  private momentT = 0;
  /** realistic (Equinox Realms) horse rig rather than the toy one */
  private real = false;
  /** ride mode at full speed: use the gallop clip */
  gallop = false;
  private fid = { t: Math.random() * 10, swish: 0, swishAt: 2 + Math.random() * 4, turn: 0, turnDir: 1, turnAt: 3 + Math.random() * 5 };

  constructor(asset: CharacterAsset, look: HorseLook) {
    const model = cloneSkinned(asset.scene);
    this.model = model;
    this.root.add(model);
    model.traverse((o) => {
      if ((o as THREE.Bone).isBone && o.name === 'Head') this.real = true;
    });
    this.stride = { ...DEFAULT_STRIDE, ...asset.strideMetres };
    this.unicorn = !!look.unicorn;
    model.traverse((o) => {
      const n = o.name.toLowerCase();
      if (n === 'tack') this.tack = o;
      // dress-up accessories start hidden; the wardrobe (and the unicorn horn) show them
      // (only the top node is hidden: multi-material items have one child mesh per material)
      if (n.startsWith('acc_') && o.parent && !o.parent.name.toLowerCase().startsWith('acc_')) {
        o.visible = false;
        this.acc.set(n.replace(/_\d+$/, ''), o);
      }
      if ((o as THREE.Bone).isBone && /^(u|l)_/.test(n)) this.legBones.push(o as THREE.Bone);
      if ((o as THREE.Bone).isBone && ['head', 'neck', 'tail1', 'tail2', 'body', 'u_lf', 'l_lf'].includes(n)) this.bones.set(n, { bone: o as THREE.Bone, rest: o.quaternion.clone() });
      if (this.real && (o as THREE.Bone).isBone && REAL_BONES[o.name]) this.bones.set(REAL_BONES[o.name], { bone: o as THREE.Bone, rest: o.quaternion.clone() });
      if (this.real && (o as THREE.Bone).isBone && /^[FB]_Ankle_/.test(o.name)) this.ankles.push(o as THREE.Bone);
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
          c.color.set(this.unicorn ? '#d6cede' : look.coat);
          if (look.pattern === 'dapple' && !this.unicorn) addDapple(c);
          addRim(c, look.pattern === 'dapple' || this.unicorn ? 0.12 : rimFor(look.coat));
          if (this.unicorn) addPearl(c);
          if (this.real && !this.unicorn && (look.socks || look.blaze || look.star)) {
            let k = 0;
            for (const ch of look.coat + look.mane) k = (k * 31 + ch.charCodeAt(0)) >>> 0;
            addMarkings(c, look.socks ? (k % 2 ? 2 : 1) : 0, !!look.blaze, !!look.star);
          }
          // the main body (a multi-material glTF mesh is split into one mesh per material)
          if ((m as THREE.SkinnedMesh).isSkinnedMesh && !this.coatMat && !Array.isArray(m.material)) {
            this.coatMat = c;
            this.bodyMesh = m as THREE.SkinnedMesh;
          }
        } else if (name.startsWith('mane') || name === 'hair') {
          this.maneMats.push(c);
          c.color.set(look.mane);
          if (this.real && !this.unicorn) {
            // the realistic mane and tail: a little darker and glossier so they read as hair, not cloth
            c.color.multiplyScalar(0.72);
            c.roughness = 0.42;
            c.metalness = 0;
            c.side = THREE.DoubleSide;
          }
          if (this.unicorn) addRainbow(c);
          else addRim(c, rimFor(look.mane) * 0.7);
        } else if (name === 'bow' || name === 'rug') this.tint.set(name, c);
        else if (name.startsWith('petal') || name === 'leaf') {
          // flower crown: brighter so it reads from the farm camera
          c.color.offsetHSL(0, 0.15, name === 'leaf' ? 0 : 0.02);
          c.emissive.copy(c.color).multiplyScalar(0.28);
        }
        else if (this.unicorn && name === 'muzzle') c.color.set('#e8d9e6');
        this.mats.push(c);
        return c;
      });
      m.material = Array.isArray(m.material) ? list : list[0];
    });
    // no authored accessories / tack (the realistic horse): simple pieces riding on its bones
    if (this.real && !this.acc.size) {
      const made = buildAccessories(model, this.mats);
      for (const [k, o] of made) {
        if (k === 'tack') this.tack = o;
        else this.acc.set(k, o);
        o.traverse((x) => {
          const mm = (x as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
          const t = mm?.userData?.tint as string | undefined;
          if (t) this.tint.set(t, mm!);
        });
      }
    }
    if (this.tack) this.tack.visible = false;
    // muzzle, eyes and hooves share one draw call (tinted accessories keep their own materials)
    if (!this.real) mergeSkinned(model, (m) => /^acc_/i.test(m.name) || /^acc_/i.test(m.parent?.name ?? ''));
    const crown = this.acc.get('acc_flower_crown');
    if (crown) enlargeOnce(crown, 1.45);
    this.setOutfit(look.outfit);
    this.mixer = new THREE.AnimationMixer(model);
    for (const clip of asset.animations) this.actions.set(clip.name.toLowerCase(), this.mixer.clipAction(clip));
    // one-shot life moments hold their last frame until we crossfade back to idle
    for (const n of ['shake', 'play', 'rear']) {
      const a = this.actions.get(n);
      if (a) {
        a.setLoop(THREE.LoopOnce, 1);
        a.clampWhenFinished = true;
      }
    }
    this.play('idle', 0);
    this.applyBreed(look);
  }

  setMoment(m: Moment | ''): void {
    if (m === this.moment) return;
    this.moment = m;
    this.momentT = 0;
  }

  /** length of a moment's clip (seconds) */
  private momentLen(m: Moment): number {
    return this.actions.get(this.clipFor(m))?.getClip().duration || MOMENT_SECONDS[m];
  }

  /** clip that plays a moment on this rig ('' = none: use the bone fallback) */
  private clipFor(m: Moment): string {
    if (this.actions.has(m)) return m;
    if (m === 'play' && this.actions.has('rear')) return 'rear';
    return '';
  }

  /** bone-level stand-ins when the GLB has no clip for a moment */
  private momentFallback(): void {
    const m = this.moment;
    if (!m || this.clipFor(m)) return;
    const t = this.momentT;
    const env = Math.sin(Math.min(1, t / MOMENT_SECONDS[m]) * Math.PI);
    if (m === 'shake') this.turnBone('body', AX_Z, Math.sin(t * 34) * 0.09 * env);
    else if (m === 'nuzzle') {
      const k = Math.min(1, t * 2);
      this.turnBone('neck', AX_Y, 0.4 * k);
      this.turnBone('head', AX_Y, 0.25 * k);
    }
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

  private shiny = false;
  private maneMats: THREE.MeshStandardMaterial[] = [];

  setShiny(on: boolean): void {
    if (on === this.shiny) return;
    this.shiny = on;
    for (const m of [this.coatMat, ...this.maneMats]) {
      if (!m) continue;
      m.userData.baseRough ??= m.roughness;
      m.roughness = on ? 0.2 : (m.userData.baseRough as number);
      m.envMapIntensity = on ? 1.7 : 1;
      m.metalness = on ? 0.08 : 0;
    }
  }

  setTack(v: boolean): void {
    this.tackOn = v;
    this.refreshAcc();
  }

  setOutfit(o: Outfit | undefined): void {
    this.outfit = { ...(o ?? {}) };
    if (this.outfit.bow) this.tint.get('bow')?.color.set(this.outfit.bow);
    if (this.outfit.blanket) this.tint.get('rug')?.color.set(this.outfit.blanket);
    this.refreshAcc();
  }

  private refreshAcc(): void {
    const o = this.outfit;
    const tack = this.tackOn || !!o.tack;
    if (this.tack) this.tack.visible = tack;
    const show = (n: string, v: boolean): void => {
      const node = this.acc.get(n);
      if (node) node.visible = v;
    };
    show('acc_horn', this.unicorn);
    show('acc_flower_crown', !!o.crown);
    show('acc_bow', !!o.bow);
    show('acc_party_hat', !!o.hat);
    // a saddle and a blanket would poke through each other: the saddle wins while riding
    show('acc_blanket', !!o.blanket && !tack);
  }

  // ---------------------------------------------------------------- mud (care mini-game)
  /** Paint a few mud patches on one side of the coat (side: -1 = the horse's local -X side). */
  startMud(side: number, seed = Math.random()): boolean {
    const mesh = this.bodyMesh;
    const mat = this.coatMat;
    if (!mesh || !mat) return false;
    if (!this.mud) {
      mesh.geometry = mesh.geometry.clone();
      const n = mesh.geometry.getAttribute('position').count;
      const attr = new THREE.BufferAttribute(new Float32Array(n), 1);
      attr.setUsage(THREE.DynamicDrawUsage);
      mesh.geometry.setAttribute('aMud', attr);
      addMud(mat);
      // vertices that belong to the coat material
      const matIndex = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).indexOf(mat);
      const index = mesh.geometry.getIndex();
      const set = new Set<number>();
      for (const g of mesh.geometry.groups.length ? mesh.geometry.groups : [{ start: 0, count: index ? index.count : n, materialIndex: 0 }]) {
        if ((g.materialIndex ?? 0) !== Math.max(0, matIndex)) continue;
        for (let i = g.start; i < g.start + g.count; i++) set.add(index ? index.getX(i) : i);
      }
      this.mud = { mesh, attr, verts: [...set], total: 1 };
    }
    const m = this.mud;
    const pos = mesh.geometry.getAttribute('position');
    let r = seed * 1e6;
    const rnd = (): number => ((r = (r * 16807) % 2147483647) / 2147483647 + 1) % 1;
    const cands = m.verts.filter((i) => pos.getX(i) * side > 0.1 && pos.getY(i) > 0.6 && pos.getY(i) < 1.7);
    const centers: THREE.Vector3[] = [];
    for (let tries = 0; centers.length < 6 && tries < 300 && cands.length; tries++) {
      const i = cands[Math.floor(rnd() * cands.length)];
      const p = new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i));
      if (centers.every((c) => c.distanceTo(p) > 0.42)) centers.push(p);
    }
    const radii = centers.map(() => 0.2 + rnd() * 0.07);
    const arr = m.attr.array as Float32Array;
    arr.fill(0);
    let total = 0;
    for (const i of m.verts) {
      _v1.set(pos.getX(i), pos.getY(i), pos.getZ(i));
      let v = 0;
      centers.forEach((c, k) => {
        const d = c.distanceTo(_v1);
        v = Math.max(v, 1 - THREE.MathUtils.smoothstep(d, radii[k] * 0.5, radii[k]));
      });
      arr[i] = v;
      total += v;
    }
    m.total = Math.max(1e-3, total);
    m.attr.needsUpdate = true;
    return centers.length > 0;
  }

  /** Brush where the ray hits the coat. Returns the world hit point (for little flecks) or null. */
  brushMud(ray: THREE.Raycaster, strength: number): THREE.Vector3 | null {
    const m = this.mud;
    if (!m) return null;
    const hit = ray.intersectObject(m.mesh, false)[0];
    if (!hit || !hit.face) return null;
    const pos = m.mesh.geometry.getAttribute('position');
    const b = hit.barycoord ?? new THREE.Vector3(1 / 3, 1 / 3, 1 / 3);
    const { a, b: ib, c } = hit.face;
    const local = new THREE.Vector3(
      pos.getX(a) * b.x + pos.getX(ib) * b.y + pos.getX(c) * b.z,
      pos.getY(a) * b.x + pos.getY(ib) * b.y + pos.getY(c) * b.z,
      pos.getZ(a) * b.x + pos.getZ(ib) * b.y + pos.getZ(c) * b.z,
    );
    const arr = m.attr.array as Float32Array;
    const R = 0.2;
    let touched = false;
    for (const i of m.verts) {
      if (arr[i] <= 0) continue;
      _v1.set(pos.getX(i), pos.getY(i), pos.getZ(i));
      const d = _v1.distanceTo(local);
      if (d > R) continue;
      arr[i] = Math.max(0, arr[i] - strength * (1 - d / R));
      touched = true;
    }
    if (touched) m.attr.needsUpdate = true;
    return hit.point.clone();
  }

  /** Keyboard brushing: scrub around the muddiest vertex. Returns its world position. */
  brushMost(strength: number): THREE.Vector3 | null {
    const m = this.mud;
    if (!m) return null;
    const arr = m.attr.array as Float32Array;
    let best = -1;
    for (const i of m.verts) if (best < 0 || arr[i] > arr[best]) best = i;
    if (best < 0 || arr[best] <= 0) return null;
    const pos = m.mesh.geometry.getAttribute('position');
    const local = new THREE.Vector3(pos.getX(best), pos.getY(best), pos.getZ(best));
    const R = 0.24;
    for (const i of m.verts) {
      if (arr[i] <= 0) continue;
      _v1.set(pos.getX(i), pos.getY(i), pos.getZ(i));
      const d = _v1.distanceTo(local);
      if (d < R) arr[i] = Math.max(0, arr[i] - strength * Math.min(1, 1.6 * (1 - d / R)));
    }
    m.attr.needsUpdate = true;
    return m.mesh.localToWorld(local);
  }

  /** 0 = clean, 1 = as muddy as at the start. */
  mudLeft(): number {
    const m = this.mud;
    if (!m) return 0;
    const arr = m.attr.array as Float32Array;
    let t = 0;
    for (const i of m.verts) t += arr[i];
    return t / m.total;
  }

  clearMud(): void {
    if (!this.mud) return;
    (this.mud.attr.array as Float32Array).fill(0);
    this.mud.attr.needsUpdate = true;
  }

  // ---------------------------------------------------------------- body types
  /** Pony / draft / Arabian proportions by scaling bones of the shared rig; feet put back on the ground. */
  private applyBreed(look: HorseLook): void {
    const P = PROPORTIONS[typeOf(look)];
    this.prop = P;
    if (this.real) {
      // realistic rig: ponies smaller, drafts bigger (and wider), no per-bone stretching
      this.model.scale.set(REAL_SCALE * P.size * (P.width > 1.15 ? 1.06 : 1), REAL_SCALE * P.size, REAL_SCALE * P.size);
      this.applyExtras(look, P);
      return;
    }
    if (P === PROPORTIONS.riding) return;
    const body = this.bodyMesh;
    const lowest = (): number => {
      if (!body) return 0;
      this.mixer.update(0);
      this.scaleBones();
      this.model.updateMatrixWorld(true);
      body.computeBoundingBox();
      return body.boundingBox!.min.y;
    };
    const before = lowest();
    this.model.scale.setScalar(P.size);
    const after = lowest();
    this.model.position.y = (before - after) * P.size;
    this.applyExtras(look, P);
  }

  /** draft feathers and a fluffy pony mane */
  private applyExtras(look: HorseLook, P: (typeof PROPORTIONS)[keyof typeof PROPORTIONS]): void {
    const bone = (n: string): THREE.Object3D | undefined => this.bones.get(n)?.bone;
    if (P.feathers && this.real) {
      const mat = new THREE.MeshStandardMaterial({ color: '#f1ebe0', roughness: 1 });
      this.mats.push(mat);
      const geo = new THREE.SphereGeometry(0.075, 8, 6);
      for (const b of this.ankles) {
        const t = new THREE.Mesh(geo, mat);
        t.scale.set(1.3, 1.6, 1.3);
        t.castShadow = true;
        b.add(t);
      }
    } else if (P.feathers) {
      // feathery white tufts above each hoof
      const mat = new THREE.MeshStandardMaterial({ color: '#f1ebe0', roughness: 1 });
      this.mats.push(mat);
      const geo = new THREE.SphereGeometry(0.085, 8, 6);
      for (const b of this.legBones) {
        if (!b.name.toLowerCase().startsWith('l_')) continue;
        const t = new THREE.Mesh(geo, mat);
        t.position.set(0, 0.4, 0);
        t.scale.set(1.15, 1.5, 1.15);
        t.castShadow = true;
        b.add(t);
      }
    }
    if (P.fluffy && bone('neck') && !this.real) {
      // a fluffy pony forelock and a bushier mane
      const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(look.mane).multiplyScalar(1.15), roughness: 0.9 });
      this.mats.push(mat);
      const geo = new THREE.SphereGeometry(0.075, 8, 6);
      for (let i = 0; i < 5; i++) {
        const t = new THREE.Mesh(geo, mat);
        t.position.set(0, 0.1 + i * 0.12, -0.13 + i * 0.01);
        t.scale.set(0.8, 1.2, 1.1);
        bone('neck')!.add(t);
      }
    }
  }

  /** Re-apply the body-type bone scales (the clips key bone scale every frame). */
  private scaleBones(): void {
    const P = this.prop;
    if (P === PROPORTIONS.riding || this.real) return;
    const body = this.bones.get('body')?.bone;
    if (body) body.scale.x = P.width;
    for (const b of this.legBones) if (b.name.toLowerCase().startsWith('u_')) b.scale.y = P.legs;
    if (P.tail) this.turnBone('tail1', AX_X, -P.tail);
  }

  // ---------------------------------------------------------------- tricks
  /** Play a trick on top of the idle pose: bow, spin, wave (a front hoof), nod. */
  doTrick(name: string): void {
    this.trickName = name;
    this.trickT = 0;
  }

  private static TRICK_LEN: Record<string, number> = { bow: 2.6, spin: 1.9, wave: 2.6, nod: 2.0 };

  private applyTrick(dt: number): void {
    if (!this.trickName) return;
    const len = GltfHorse.TRICK_LEN[this.trickName] ?? 2;
    this.trickT += dt;
    const t = this.trickT / len;
    if (t >= 1) {
      this.trickName = '';
      this.model.rotation.y = 0;
      return;
    }
    const env = Math.sin(Math.min(1, t * 1.25) * Math.PI); // in, hold, out
    const ease = t * t * (3 - 2 * t);
    switch (this.trickName) {
      case 'bow':
        this.turnBone('body', AX_X, -0.14 * env);
        this.turnBone('neck', AX_X, 0.75 * env);
        this.turnBone('head', AX_X, 0.35 * env);
        break;
      case 'nod':
        this.turnBone('neck', AX_X, (0.12 + 0.28 * Math.max(0, Math.sin(t * Math.PI * 8))) * env);
        this.turnBone('head', AX_X, 0.2 * Math.sin(t * Math.PI * 8) * env);
        break;
      case 'wave':
        this.turnBone('body', AX_X, 0.1 * env);
        this.turnBone('u_lf', AX_X, (-1.05 + 0.3 * Math.sin(t * Math.PI * 10)) * env);
        this.turnBone('l_lf', AX_X, 0.9 * env);
        this.turnBone('neck', AX_Y, 0.2 * env);
        break;
      case 'spin':
        this.model.rotation.y = ease * Math.PI * 2;
        break;
    }
  }

  // ---------------------------------------------------------------- idle fidgets
  /** Rotate a bone about a model-space axis (on top of whatever the clip set this frame). */
  private turnBone(name: string, axis: THREE.Vector3, ang: number): void {
    const b = this.bones.get(name)?.bone;
    if (!b || !b.parent || Math.abs(ang) < 1e-4) return;
    b.parent.getWorldQuaternion(_q1);
    this.model.getWorldQuaternion(_q2);
    _q1.premultiply(_q2.invert()); // parent orientation in model space
    _q3.setFromAxisAngle(axis, ang);
    _q2.copy(_q1).invert().multiply(_q3).multiply(_q1);
    b.quaternion.premultiply(_q2);
  }

  private fidget(dt: number, idle: boolean): void {
    const f = this.fid;
    f.t += dt;
    // tail: gentle sway always, a proper swish now and then while standing
    if (idle && f.t > f.swishAt) {
      f.swish = 1;
      f.swishAt = f.t + 3 + Math.random() * 5;
    }
    f.swish = Math.max(0, f.swish - dt * 0.9);
    const sw = Math.sin(f.t * 1.3) * 0.06 + (f.swish > 0 ? Math.sin((1 - f.swish) * Math.PI * 4) * 0.42 * f.swish : 0);
    this.turnBone('tail1', AX_Y, sw);
    this.turnBone('tail2', AX_Y, sw * 0.6);
    if (!idle) return;
    // a quick look to one side (ears follow the head)
    if (f.t > f.turnAt) {
      f.turn = 1;
      f.turnDir = Math.random() < 0.5 ? -1 : 1;
      f.turnAt = f.t + 4 + Math.random() * 6;
    }
    f.turn = Math.max(0, f.turn - dt * 0.7);
    const k = Math.sin(f.turn * Math.PI);
    this.turnBone('neck', AX_Y, k * 0.16 * f.turnDir);
    this.turnBone('head', AX_Y, k * 0.14 * f.turnDir);
    // slow weight shift from one hind leg to the other
    this.turnBone('body', AX_Z, Math.sin(f.t * 0.45) * 0.018);
  }

  update(dt: number, gait: Gait, scale: number): void {
    for (const b of this.bones.values()) b.bone.quaternion.copy(b.rest);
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
    // life moments only while standing still; walking off ends shake / play / nuzzle
    if (gait !== 'idle' && this.moment && this.moment !== 'sleep') this.moment = '';
    const m = gait === 'idle' ? this.moment : '';
    if (m) {
      this.momentT += dt * Math.max(scale, 0.25);
      if ((m === 'shake' || m === 'play') && this.momentT >= this.momentLen(m)) this.moment = '';
    }
    const mClip = m && this.moment ? this.clipFor(m) : '';
    const sleepless = m === 'sleep' && !mClip; // no clip: doze standing, head low (graze pose held)
    const run = gait === 'canter' && this.gallop && this.actions.has('gallop') ? 'gallop' : gait;
    const want = gait === 'idle' ? (mClip || ((this.graze || sleepless) && this.actions.has('graze') ? 'graze' : 'idle')) : run;
    if (want !== this.currentName || gait !== this.gaitNow) {
      this.gaitNow = gait;
      // lying down and getting up are slow; everything else blends quickly
      this.play(want, want === 'sleep' || this.currentName === 'sleep' ? 1.2 : 0.3);
    }
    if (this.current) {
      this.current.paused = false;
      if (gait !== 'idle') {
        const dur = this.current.getClip().duration || 1;
        // one clip cycle covers one stride: rate = ground speed / stride length * cycle length
        const galloping = run === 'gallop';
        const stride = galloping ? (this.stride as Record<string, number>).gallop ?? 6.67 : this.stride[gait];
        this.current.timeScale = ((galloping ? GALLOP_SPEED : SPEED[gait]) / stride) * dur;
      } else if (sleepless && this.currentName === 'graze') {
        // hold the graze clip at ~40%: head low, dozing
        this.current.time = this.current.getClip().duration * 0.4;
        this.current.timeScale = 0;
      } else this.current.timeScale = 1;
    }
    this.mixer.update(dt * Math.max(scale, m === 'sleep' ? 0.5 : 0));
    this.scaleBones();
    if (scale > 0 && !this.trickName && !m) this.fidget(dt * Math.min(scale, 1.5), gait === 'idle' && !this.graze);
    this.momentFallback();
    this.applyTrick(dt);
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
    disposeOwned(this.root);
  }
}
