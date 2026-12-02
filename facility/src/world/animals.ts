import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Ctx } from '../core/context';
import type { FriendKind, Structure } from '../core/types';
import { inBounds, localToWorld, worldToGrid } from '../grid/grid';
import { assets, type AnimalAsset } from '../assets/assets';
import { FRIEND_AREA } from '../structures/friends';
import { heightAt } from './terrain';
import { disposeOwned, mergeSkinned } from '../render/colorMerge';

export type Species = 'chicken' | 'goat' | 'bunny' | 'duck';
export const HOME_OF: Record<FriendKind, { species: Species; count: number }> = {
  coop: { species: 'chicken', count: 4 },
  goatpen: { species: 'goat', count: 2 },
  hutch: { species: 'bunny', count: 3 },
  duckpond: { species: 'duck', count: 3 },
};
/** how far from home each species likes to wander (metres) */
const ROAM: Record<Species, number> = { chicken: 0, goat: 0, bunny: 6, duck: 3.5 };
/** per-individual colour multipliers for the main body material */
const TINTS: Partial<Record<Species, string[]>> = {
  chicken: ['#ffffff', '#d9a066', '#f2e2c4', '#b8743c'],
  bunny: ['#ffffff', '#b9b4b0', '#f4e6d0', '#8f8580'],
  goat: ['#ffffff', '#cdb79a'],
};
const TINT_MATS = /^(feather$|goatcoat|bunny$)/i;
const SPEED: Record<Species, number> = { chicken: 0.9, goat: 1.1, bunny: 1.6, duck: 0.6 };

// ------------------------------------------------------------------ placeholder models
/** Tiny toy-style placeholder: a few primitives merged into one vertex-coloured mesh (1 draw call). */
function placeholder(species: Species): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, col: string, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1): void => {
    g.scale(sx, sy, sz);
    g.translate(x, y, z);
    const c = new THREE.Color(col);
    const n = g.getAttribute('position').count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    if (g.index) g = g.toNonIndexed();
    parts.push(g);
  };
  const S = (r: number): THREE.BufferGeometry => new THREE.SphereGeometry(r, 10, 8);
  const C = (r: number, h: number): THREE.BufferGeometry => new THREE.ConeGeometry(r, h, 8);
  const legs = (col: string, xs: number[], zs: number[], h: number, r = 0.035): void => {
    for (const x of xs) for (const z of zs) add(new THREE.CylinderGeometry(r, r, h, 6), col, x, h / 2, z);
  };
  if (species === 'chicken') {
    add(S(0.2), '#fbf6ec', 0, 0.3, 0, 1, 0.9, 1.2);
    add(S(0.12), '#fbf6ec', 0, 0.48, 0.18);
    add(C(0.04, 0.1).rotateX(Math.PI / 2), '#f2a826', 0, 0.47, 0.32);
    add(S(0.05), '#e23b3b', 0, 0.6, 0.18, 0.6, 1, 1.2);
    add(C(0.1, 0.2).rotateX(-Math.PI / 2.6), '#efe6d2', 0, 0.36, -0.25);
    legs('#f2a826', [-0.07, 0.07], [0], 0.14, 0.02);
  } else if (species === 'duck') {
    add(S(0.2), '#ffffff', 0, 0.22, 0, 1, 0.8, 1.35);
    add(S(0.12), '#ffffff', 0, 0.42, 0.2);
    add(S(0.06), '#f29a26', 0, 0.4, 0.33, 1, 0.5, 1.4);
    add(C(0.08, 0.14).rotateX(-Math.PI / 2.4), '#f4f4f4', 0, 0.28, -0.28);
    legs('#f29a26', [-0.07, 0.07], [0], 0.08, 0.02);
  } else if (species === 'bunny') {
    add(S(0.18), '#d9c4a8', 0, 0.2, -0.04, 1, 0.9, 1.25);
    add(S(0.12), '#d9c4a8', 0, 0.34, 0.16);
    for (const x of [-0.05, 0.05]) add(S(0.04), '#e8d6be', x, 0.52, 0.12, 0.7, 2.6, 0.5);
    add(S(0.06), '#ffffff', 0, 0.24, -0.26);
    add(S(0.02), '#ff8fb1', 0, 0.35, 0.28);
  } else {
    add(new THREE.CapsuleGeometry(0.22, 0.5, 4, 8).rotateX(Math.PI / 2), '#efe9dc', 0, 0.62, 0);
    add(S(0.15), '#efe9dc', 0, 0.86, 0.42, 0.9, 1, 1.25);
    for (const x of [-0.07, 0.07]) add(C(0.03, 0.18).rotateX(-0.5), '#7d6a58', x, 1.02, 0.36);
    add(S(0.05), '#efe9dc', 0, 0.7, 0.58, 1, 1.6, 1);
    legs('#d8cfc0', [-0.12, 0.12], [-0.22, 0.22], 0.42, 0.045);
  }
  return mergeGeometries(parts)!;
}

const geoCache = new Map<Species, THREE.BufferGeometry>();
let phMat: THREE.MeshStandardMaterial | null = null;

type Pt = [number, number];

/** Where things are inside a home (local metres, +Z = front). From the GLB manifest when loaded. */
interface Layout {
  hx: number;
  hz: number;
  /** swimming water: centre, radii (already shrunk to stay inside the rim) and surface height */
  pond?: { cx: number; cz: number; rx: number; rz: number; y: number };
  /** square ducks keep out of while swimming */
  avoid?: { x0: number; x1: number; z0: number; z1: number };
  /** foot of the ramp, and the spot inside the house where the animal "disappears" for the night */
  door?: Pt;
  house?: Pt;
  /** [x, z, topY] places goats can climb */
  perches: [number, number, number][];
  /** a log tunnel bunnies hop through */
  tunnel?: Pt;
  /** where eggs are laid */
  eggs: Pt[];
}

function layoutOf(home: Structure): Layout {
  const kind = home.kind as FriendKind;
  const area = FRIEND_AREA[kind];
  const meta = assets.structures.has(kind) ? assets.structureMeta.get(kind) : undefined;
  const L: Layout = { hx: area.hx, hz: area.hz, perches: [], eggs: [] };
  const eggsNear = (x: number, z: number): Pt[] => [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [x + (k % 3) * 0.17, z + Math.floor(k / 3) * 0.17] as Pt);
  if (kind === 'coop') {
    const door = (meta?.doorway as Pt | undefined) ?? [-0.8, 0.1];
    L.door = door;
    L.house = meta ? [0.3, -0.95] : [-0.8, -0.85];
    // eggs in a nest of straw beside the henhouse doorway
    L.eggs = meta ? eggsNear(door[0] + 0.45, door[1] - 0.2) : eggsNear(0.55, 0.4);
  } else if (kind === 'hutch') {
    const door = (meta?.doorway as Pt | undefined) ?? [-0.6, -0.35];
    L.door = door;
    L.house = meta ? [door[0], -1.05] : [-0.6, -1.1];
    if (meta) L.tunnel = [-1.0, 0.95];
  } else if (kind === 'goatpen') {
    L.perches = (meta?.perches as [number, number, number][] | undefined) ?? [
      [1.3, -1.3, 0.5],
      [1.6, -1.35, 0.95],
      [-0.6, 1.6, 0.5],
    ];
    L.door = meta ? [-1.25, -0.6] : [-1.6, -1.1];
  } else if (kind === 'duckpond') {
    const w = meta?.water as { y: number; rx: number; rz: number; cx: number; cz: number } | undefined;
    L.pond = w ? { cx: w.cx, cz: w.cz, rx: w.rx * 0.82, rz: w.rz * 0.82, y: w.y } : { cx: 0, cz: 0, rx: 1.75, rz: 1.75, y: 0.06 };
    const dh = meta?.duckHouse as Pt | undefined;
    if (dh) {
      L.avoid = { x0: dh[0] - 0.5, x1: dh[0] + 0.5, z0: dh[1] - 0.45, z1: dh[1] + 0.45 };
      L.house = dh;
    } else L.house = [2.1, -2.2];
  }
  return L;
}

interface Animal {
  species: Species;
  home: Structure;
  layout: Layout;
  index: number;
  root: THREE.Group;
  inner: THREE.Object3D;
  mixer: THREE.AnimationMixer | null;
  actions: Map<string, THREE.AnimationAction>;
  clip: string;
  asset: AnimalAsset | null;
  x: number;
  z: number;
  heading: number;
  target: THREE.Vector2;
  wait: number;
  mode: 'idle' | 'walk' | 'peck' | 'hop' | 'climb' | 'bed' | 'sleep';
  /** in bed for the night (hidden inside the coop / hutch) */
  inside: boolean;
  bedStep: number;
  t: number;
  bounce: number;
  /** current perch height (goats) */
  perchY: number;
}

const FIREFLIES_PER_SPOT = 14;

/**
 * The farm friends: chickens, goats, bunnies and ducks living around their homes. Uses the authored
 * GLBs (manifest "animal": true) when present, otherwise small toy placeholders, and the homes'
 * layout (doorways, perches, water) from the manifest. Wanders with simple steering that avoids
 * buildings; at dusk hens and bunnies go to bed inside and ducks doze on the water. Positions are
 * saved (`GameState.animals`).
 */
const BLOB: Record<string, number> = { chicken: 0.34, duck: 0.36, bunny: 0.36, goat: 0.62 };

export class AnimalView {
  readonly group = new THREE.Group();
  private animals: Animal[] = [];
  private homes = new Set<number>();
  private eggs: THREE.InstancedMesh;
  private eggSpots = new Map<number, THREE.Vector3[]>();
  private tmpM = new THREE.Matrix4();
  private tmpV = new THREE.Vector3();
  private flowers: THREE.Vector2[] = [];
  private fireflies: THREE.Points;
  private ffUniforms = { uTime: { value: 0 }, uOn: { value: 0 } };

  constructor(private ctx: Ctx) {
    this.eggs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.075, 10, 8).scale(1, 1.3, 1), new THREE.MeshStandardMaterial({ color: '#fff4dc', roughness: 0.5 }), 64);
    this.eggs.count = 0;
    this.eggs.castShadow = true;
    this.group.add(this.eggs);
    this.fireflies = new THREE.Points(
      new THREE.BufferGeometry(),
      new THREE.ShaderMaterial({
        uniforms: this.ffUniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: `
          attribute float aSeed; uniform float uTime; uniform float uOn; varying float vA;
          void main() {
            vec3 p = position;
            p.x += sin(uTime * 0.5 + aSeed) * 0.9;
            p.z += cos(uTime * 0.4 + aSeed * 1.7) * 0.9;
            p.y += sin(uTime * 0.8 + aSeed * 2.3) * 0.3;
            float blink = pow(max(0.0, sin(uTime * (1.4 + fract(aSeed) * 1.6) + aSeed)), 5.0);
            vA = blink * uOn;
            vec4 mv = modelViewMatrix * vec4(p, 1.0);
            gl_PointSize = clamp((0.14 + blink * 0.26) * 900.0 / -mv.z, 1.5, 14.0);
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: `
          varying float vA;
          void main() {
            float d = length(gl_PointCoord - 0.5);
            float a = smoothstep(0.5, 0.0, d) * vA;
            if (a < 0.01) discard;
            gl_FragColor = vec4(vec3(1.0, 0.95, 0.45) * 1.6, a);
          }`,
      }),
    );
    this.fireflies.frustumCulled = false;
    this.fireflies.visible = false;
    this.group.add(this.fireflies);
    ctx.bus.on('structuresChanged', () => this.sync());
    this.sync();
  }

  get count(): number {
    return this.animals.length;
  }

  private sync(): void {
    const st = this.ctx.state;
    const alive = new Set<number>();
    for (const s of st.structures) {
      const home = HOME_OF[s.kind as FriendKind];
      if (!home) continue;
      alive.add(s.id);
      if (this.homes.has(s.id)) continue;
      this.homes.add(s.id);
      const layout = layoutOf(s);
      for (let i = 0; i < home.count; i++) this.animals.push(this.spawn(home.species, s, layout, i));
      if (s.kind === 'coop')
        this.eggSpots.set(
          s.id,
          layout.eggs.map(([x, z]) => {
            const p = localToWorld(s, x, z);
            return new THREE.Vector3(p.x, 0.1, p.z);
          }),
        );
    }
    for (const id of [...this.homes]) {
      if (alive.has(id)) continue;
      this.homes.delete(id);
      this.eggSpots.delete(id);
      for (const a of this.animals.filter((x) => x.home.id === id)) {
        this.group.remove(a.root);
        a.mixer?.stopAllAction();
        disposeOwned(a.root);
      }
      this.animals = this.animals.filter((x) => x.home.id !== id);
      if (st.animals) delete st.animals[id];
    }
    this.flowers = st.structures.filter((s) => s.kind === 'flowerbed').map((s) => {
      const p = localToWorld(s, 0, 0);
      return new THREE.Vector2(p.x, p.z);
    });
    for (const a of this.animals) a.home = st.structures.find((s) => s.id === a.home.id) ?? a.home;
    // fireflies dance over the ponds and the flower beds on summer nights
    const spots: THREE.Vector3[] = [];
    for (const s of st.structures) {
      if (s.kind !== 'duckpond' && s.kind !== 'flowerbed') continue;
      const c = localToWorld(s, 0, 0);
      spots.push(new THREE.Vector3(c.x, 0, c.z));
    }
    const n = Math.min(400, spots.length * FIREFLIES_PER_SPOT);
    const pos = new Float32Array(n * 3);
    const seed = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const c = spots[Math.floor(i / FIREFLIES_PER_SPOT)];
      const a = Math.random() * Math.PI * 2;
      const r = 1 + Math.random() * 2.6;
      pos.set([c.x + Math.cos(a) * r, 0.4 + Math.random() * 1.6, c.z + Math.sin(a) * r], i * 3);
      seed[i] = Math.random() * 100;
    }
    const g = this.fireflies.geometry;
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    g.setDrawRange(0, n);
  }

  private spawn(species: Species, home: Structure, layout: Layout, i: number): Animal {
    const asset = assets.animals.get(species) ?? null;
    const root = new THREE.Group();
    let inner: THREE.Object3D;
    let mixer: THREE.AnimationMixer | null = null;
    const actions = new Map<string, THREE.AnimationAction>();
    if (asset) {
      inner = cloneSkinned(asset.scene);
      // a little variety: brown or speckled hens, grey or cream bunnies, darker goats
      const tint = TINTS[species]?.[(i + home.id) % (TINTS[species]?.length ?? 1)];
      inner.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.castShadow = true;
        m.frustumCulled = false;
        if (!tint) return;
        m.material = ([] as THREE.Material[]).concat(m.material).map((mat) => {
          if (!TINT_MATS.test(mat.name)) return mat;
          const c = mat.clone() as THREE.MeshStandardMaterial;
          c.userData.owned = true;
          c.color.multiply(new THREE.Color(tint));
          return c;
        }) as unknown as THREE.Material;
        if (Array.isArray(m.material) && m.material.length === 1) m.material = m.material[0];
      });
      mergeSkinned(inner);
      mixer = new THREE.AnimationMixer(inner);
      for (const c of asset.animations) actions.set(c.name.toLowerCase(), mixer.clipAction(c));
    } else {
      let g = geoCache.get(species);
      if (!g) geoCache.set(species, (g = placeholder(species)));
      phMat ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });
      const mesh = new THREE.Mesh(g, phMat);
      mesh.castShadow = true;
      inner = mesh;
    }
    root.add(inner);
    root.traverse((o) => (o.userData.animal = species));
    // a big invisible tap target, so small fingers can catch even a little chick
    const hit = new THREE.Mesh(new THREE.SphereGeometry(species === 'goat' ? 1.0 : 0.75, 8, 6), new THREE.MeshBasicMaterial({ visible: false }));
    hit.geometry.userData.owned = true;
    (hit.material as THREE.Material).userData.owned = true;
    hit.position.y = 0.35;
    hit.userData.animal = species;
    root.add(hit);
    // back where it was last time (saved), else somewhere at home
    const saved = this.ctx.state.animals?.[home.id]?.[i];
    const p = saved ? new THREE.Vector2(saved.x, saved.z) : this.homePoint(home, layout, species, i * 1.7 + home.id);
    const a: Animal = {
      species, home, layout, index: i, root, inner, mixer, actions, clip: '', asset,
      x: p.x, z: p.y, heading: saved?.h ?? Math.random() * Math.PI * 2, target: p.clone(), wait: Math.random() * 3, mode: 'idle',
      inside: !!saved?.in, bedStep: 0, t: Math.random() * 10, bounce: 0, perchY: 0,
    };
    root.visible = !a.inside;
    root.userData.animalRef = a;
    this.group.add(root);
    return a;
  }

  /** Keep each animal's position (and whether it is in bed) in the save. */
  save(): void {
    const out: Record<number, { x: number; z: number; h: number; in?: boolean }[]> = {};
    for (const a of this.animals) {
      (out[a.home.id] ??= [])[a.index] = { x: Math.round(a.x * 100) / 100, z: Math.round(a.z * 100) / 100, h: Math.round(a.heading * 100) / 100, ...(a.inside ? { in: true } : {}) };
    }
    this.ctx.state.animals = out;
  }

  private local(home: Structure, p: Pt): THREE.Vector2 {
    const w = localToWorld(home, p[0], p[1]);
    return new THREE.Vector2(w.x, w.z);
  }

  /** A random point where this animal likes to be. */
  private homePoint(home: Structure, L: Layout, species: Species, seed = Math.random() * 1000): THREE.Vector2 {
    const r = (n: number): number => {
      const v = Math.sin(seed * 12.9898 + n * 78.233) * 43758.5453;
      return v - Math.floor(v);
    };
    if (species === 'bunny') {
      if (this.flowers.length && r(1) < 0.45) {
        const f = this.flowers[Math.floor(r(2) * this.flowers.length)];
        const c = localToWorld(home, 0, 0);
        if (Math.hypot(f.x - c.x, f.y - c.z) < ROAM.bunny + 4) return new THREE.Vector2(f.x + (r(3) - 0.5) * 1.6, f.y + (r(4) - 0.5) * 1.6);
      }
      // through the log tunnel and back again
      if (L.tunnel && r(10) < 0.3) return this.local(home, [L.tunnel[0] + (r(11) < 0.5 ? -0.6 : 0.6), L.tunnel[1]]);
    }
    if (species === 'duck' && L.pond && r(12) < 0.65) {
      // somewhere on the water, but not in the duck house
      for (let k = 0; k < 6; k++) {
        const a = r(13 + k) * Math.PI * 2;
        const d = Math.sqrt(r(20 + k));
        const x = L.pond.cx + Math.cos(a) * L.pond.rx * d;
        const z = L.pond.cz + Math.sin(a) * L.pond.rz * d;
        if (!L.avoid || x < L.avoid.x0 || x > L.avoid.x1 || z < L.avoid.z0 || z > L.avoid.z1) return this.local(home, [x, z]);
      }
    }
    const roam = ROAM[species];
    if (roam > 0 && r(5) < 0.45) {
      const c = localToWorld(home, 0, 0);
      const ang = r(6) * Math.PI * 2;
      const d = 2.8 + r(7) * roam;
      return new THREE.Vector2(c.x + Math.cos(ang) * d, c.z + Math.sin(ang) * d);
    }
    return this.local(home, [(r(8) * 2 - 1) * L.hx, (r(9) * 2 - 1) * L.hz]);
  }

  private onPond(a: Animal): boolean {
    const P = a.layout.pond;
    if (!P) return false;
    const c = localToWorld(a.home, P.cx, P.cz);
    // test in the home's local frame (ellipse)
    const dx = a.x - c.x;
    const dz = a.z - c.z;
    const rot = (a.home.rot * Math.PI) / 2;
    const lx = dx * Math.cos(rot) - dz * Math.sin(rot);
    const lz = dx * Math.sin(rot) + dz * Math.cos(rot);
    return (lx / (P.rx / 0.82)) ** 2 + (lz / (P.rz / 0.82)) ** 2 < 1;
  }

  /** Is (x, z) blocked for this animal (another building; its own home is fine)? */
  private blocked(a: Animal, x: number, z: number): boolean {
    const c = worldToGrid(x, z);
    if (!inBounds(c.gx, c.gz)) return Math.abs(x) > 60 || Math.abs(z) > 60;
    const id = this.ctx.grid.structureAt(c.gx, c.gz);
    if (!id || id === a.home.id) return false;
    const s = this.ctx.state.structures.find((v) => v.id === id);
    return !!s && s.kind !== 'paddock' && s.kind !== 'flowerbed';
  }

  private pronk(a: Animal): void {
    const act = a.actions.get('hop');
    if (!act || !a.mixer) return;
    act.setLoop(THREE.LoopOnce, 1);
    act.clampWhenFinished = false;
    a.clip = '';
    this.play(a, 'hop');
  }

  private play(a: Animal, name: string): void {
    if (!a.mixer || a.clip === name) return;
    const next = a.actions.get(name) ?? a.actions.get('idle');
    if (!next) return;
    next.reset().play();
    const cur = a.actions.get(a.clip);
    if (cur && cur !== next) cur.crossFadeTo(next, 0.25, false);
    a.clip = name;
  }

  /** Decide what to do next (called when an animal has finished waiting). */
  private nextTarget(a: Animal, night: boolean): void {
    const L = a.layout;
    // bed time: hens and bunnies walk to the ramp, then up into the house
    if (night && L.door && L.house && (a.species === 'chicken' || a.species === 'bunny')) {
      a.mode = 'bed';
      a.bedStep = 0;
      a.target.copy(this.local(a.home, L.door));
      return;
    }
    if (night && a.species === 'duck' && L.pond) {
      if (this.onPond(a)) {
        a.mode = 'sleep';
        a.wait = 20 + Math.random() * 20;
        return;
      }
      a.target.copy(this.homePoint(a.home, L, 'duck', Math.random() * 1000));
      a.mode = 'walk';
      return;
    }
    const r = Math.random();
    if (a.species === 'goat' && L.perches.length && r < 0.35) {
      const p = L.perches[Math.floor(Math.random() * L.perches.length)];
      a.target.copy(this.local(a.home, [p[0], p[1]]));
      a.mode = 'climb';
      return;
    }
    // ducks sometimes waddle up to their house and back
    if (a.species === 'duck' && L.house && r < 0.12) {
      a.target.copy(this.local(a.home, [L.house[0], L.house[1] + 0.7]));
      a.mode = 'walk';
      return;
    }
    a.target.copy(this.homePoint(a.home, L, a.species));
    a.mode = 'walk';
  }

  /** dt real seconds; running = farm not paused; hour of day and whether it is summer */
  /** contact shadows (skipped while swimming or tucked up in bed) */
  blobs(push: import('../render/blobShadows').BlobPush): void {
    for (const a of this.animals) {
      if (a.inside || !a.root.visible || this.onPond(a)) continue;
      const r = BLOB[a.species] ?? 0.4;
      push(a.x, heightAt(a.x, a.z) + (a.species === 'goat' ? a.perchY : 0), a.z, r, r * 1.25, a.heading);
    }
  }

  update(dt: number, running: boolean, hour = 12, summer = false): void {
    const step = running ? dt : 0;
    const night = hour >= 19.75 || hour < 6.25;
    this.ffUniforms.uTime.value += dt;
    const ffOn = summer && (hour >= 20.5 || hour < 5) ? 1 : 0;
    this.ffUniforms.uOn.value += (ffOn - this.ffUniforms.uOn.value) * Math.min(1, dt);
    this.fireflies.visible = this.ffUniforms.uOn.value > 0.02;
    for (const a of this.animals) {
      a.t += dt;
      const sp = SPEED[a.species];
      // good morning: out of bed and down the ramp
      if (a.inside) {
        if (night || !running) continue;
        a.inside = false;
        a.root.visible = true;
        const d = this.local(a.home, a.layout.door ?? [0, 0]);
        a.x = d.x;
        a.z = d.y;
        a.wait = Math.random() * 4;
        a.mode = 'idle';
      }
      if (a.mode === 'sleep' && !night) {
        a.mode = 'idle';
        a.wait = 1;
      }
      if (night && (a.mode === 'idle' || a.mode === 'peck') && a.wait > 3 && a.species !== 'goat') a.wait = 3;
      if (a.wait > 0) {
        a.wait -= step;
        if (a.wait <= 0) this.nextTarget(a, night);
      } else if (a.mode === 'walk' || a.mode === 'climb' || a.mode === 'bed') {
        const dx = a.target.x - a.x;
        const dz = a.target.y - a.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.15) {
          if (a.mode === 'bed') {
            if (a.bedStep === 0 && a.layout.house) {
              a.bedStep = 1;
              a.target.copy(this.local(a.home, a.layout.house));
            } else {
              a.inside = true;
              a.root.visible = false;
              a.mode = 'idle';
            }
            continue;
          }
          a.wait = 2 + Math.random() * 5;
          if (a.mode === 'climb') {
            a.mode = 'hop';
            this.pronk(a);
          } else a.mode = a.species === 'chicken' && Math.random() < 0.6 ? 'peck' : 'idle';
        } else {
          const want = Math.atan2(dx, dz);
          let da = want - a.heading;
          da = Math.atan2(Math.sin(da), Math.cos(da));
          a.heading += da * Math.min(1, step * 6);
          const v = Math.min(d, sp * step);
          const nx = a.x + Math.sin(a.heading) * v;
          const nz = a.z + Math.cos(a.heading) * v;
          if (a.mode !== 'bed' && this.blocked(a, nx + Math.sin(a.heading) * 0.4, nz + Math.cos(a.heading) * 0.4)) {
            a.target.copy(this.homePoint(a.home, a.layout, a.species));
            a.heading += Math.PI * 0.5;
          } else {
            a.x = nx;
            a.z = nz;
          }
        }
      }
      const moving = a.wait <= 0 && running && a.mode !== 'sleep' && a.mode !== 'idle' && a.mode !== 'peck' && a.mode !== 'hop';
      const L = a.layout;
      let y = heightAt(a.x, a.z);
      const onWater = this.onPond(a);
      // swimming: the authored duck floats with its root ~9 cm under the water surface
      if (onWater && L.pond) y = a.mixer ? L.pond.y - 0.09 : L.pond.y - 0.04;
      // walking up the ramp into the house
      if (a.mode === 'bed' && a.bedStep === 1) y += 0.35;
      // goats standing on a perch
      if (a.species === 'goat' && L.perches.length) {
        let top = 0;
        for (const p of L.perches) {
          const w = localToWorld(a.home, p[0], p[1]);
          if (Math.hypot(a.x - w.x, a.z - w.z) < 0.4) top = Math.max(top, p[2]);
        }
        a.perchY += (top - a.perchY) * Math.min(1, dt * 6);
        y += a.perchY;
      }
      // placeholder bunnies hop as they go (the authored bunny has its own hop clip)
      const hopY = moving && a.species === 'bunny' && !a.mixer ? Math.abs(Math.sin(a.t * 7)) * 0.22 : 0;
      // sleeping ducks: a slow, low bob
      const bob = a.mode === 'sleep' ? Math.sin(a.t * 0.8) * 0.01 : 0;
      a.root.position.set(a.x, y + hopY + bob, a.z);
      a.root.rotation.y = a.heading;
      if (a.bounce > 0) {
        a.bounce = Math.max(0, a.bounce - dt * 1.8);
        a.root.position.y += Math.abs(Math.sin(a.bounce * Math.PI * 3)) * 0.35 * a.bounce;
      }
      if (a.mixer) {
        const pronking = a.clip === 'hop' && a.species === 'goat' && (a.actions.get('hop')?.isRunning() ?? false);
        const name = pronking ? 'hop' : a.mode === 'sleep' ? 'idle' : onWater && a.actions.has('swim') ? 'swim' : moving ? (a.actions.has('walk') ? 'walk' : 'hop') : a.mode === 'peck' && a.actions.has('peck') ? 'peck' : 'idle';
        this.play(a, name);
        const act = a.actions.get(a.clip);
        if (act && moving && (name === 'walk' || (name === 'hop' && a.species !== 'goat') || name === 'swim')) {
          // one clip cycle covers one stride: cycles per second = speed / stride (feet stay planted)
          const stride = a.asset?.strideMetres[name] ?? 0.4;
          act.timeScale = (sp / stride) * act.getClip().duration;
        } else if (act) act.timeScale = a.mode === 'sleep' ? 0.05 : name === 'swim' ? 0.4 : 1;
        a.mixer.update(dt);
        // a dozing duck tucks its head down a little
        a.inner.rotation.x = a.mode === 'sleep' ? 0.18 : 0;
      } else {
        // placeholder life: waddle when walking, little pecks when idle
        a.inner.rotation.z = moving ? Math.sin(a.t * 10) * 0.08 : 0;
        a.inner.rotation.x = a.mode === 'peck' && !moving ? Math.max(0, Math.sin(a.t * 5)) * 0.6 : a.mode === 'sleep' ? 0.25 : 0;
        a.inner.position.y = onWater ? Math.sin(a.t * 2) * 0.02 : 0;
      }
    }
    // eggs waiting in the coops
    let n = 0;
    for (const s of this.ctx.state.structures) {
      if (s.kind !== 'coop' || !s.eggs) continue;
      const spots = this.eggSpots.get(s.id);
      if (!spots) continue;
      for (let k = 0; k < Math.min(s.eggs, spots.length) && n < 64; k++) {
        this.tmpM.makeRotationY(k * 1.3).setPosition(spots[k]);
        this.eggs.setMatrixAt(n++, this.tmpM);
      }
    }
    this.eggs.count = n;
    this.eggs.instanceMatrix.needsUpdate = true;
    this.eggs.computeBoundingSphere();
  }

  /** What was tapped: an animal (bounces), the eggs of a coop, or nothing. */
  pick(ray: THREE.Raycaster): { animal?: Species; eggsOf?: number; pos: THREE.Vector3 } | null {
    if (this.eggs.count) {
      const hit = ray.intersectObject(this.eggs, false)[0];
      if (hit) {
        for (const [id, spots] of this.eggSpots) if (spots.some((p) => p.distanceTo(hit.point) < 0.6)) return { eggsOf: id, pos: hit.point.clone() };
      }
    }
    const hits = ray.intersectObjects(this.animals.filter((a) => !a.inside).map((a) => a.root), true);
    if (!hits.length) return null;
    let o: THREE.Object3D | null = hits[0].object;
    while (o && !o.userData.animalRef) o = o.parent;
    const a = o?.userData.animalRef as Animal | undefined;
    return a ? this.poke(a) : null;
  }

  /** Touch: the animal (or eggs) nearest to a tap within `px` screen pixels. */
  pickNear(x: number, y: number, px: number, camera: THREE.Camera, rect: DOMRect): { animal?: Species; eggsOf?: number; pos: THREE.Vector3 } | null {
    const scr = (p: THREE.Vector3): number => {
      const v = this.tmpV.copy(p).project(camera);
      if (v.z > 1) return 1e9;
      return Math.hypot(rect.left + ((v.x + 1) / 2) * rect.width - x, rect.top + ((1 - v.y) / 2) * rect.height - y);
    };
    let best: Animal | null = null;
    let bd = px;
    for (const a of this.animals) {
      if (a.inside) continue;
      const d = scr(a.root.position.clone().setY(a.root.position.y + 0.3));
      if (d < bd) {
        bd = d;
        best = a;
      }
    }
    for (const [id, spots] of this.eggSpots) {
      const coop = this.ctx.state.structures.find((s) => s.id === id);
      if (!coop?.eggs) continue;
      const d = scr(spots[0]);
      if (d < bd * 0.8) return { eggsOf: id, pos: spots[0].clone() };
    }
    return best ? this.poke(best) : null;
  }

  private poke(a: Animal): { animal: Species; pos: THREE.Vector3 } {
    a.bounce = 1;
    a.wait = Math.max(a.wait, 1.5);
    return { animal: a.species, pos: a.root.position.clone().add(new THREE.Vector3(0, 0.9, 0)) };
  }
}
