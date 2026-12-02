import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Ctx } from '../core/context';
import type { FriendKind, Structure } from '../core/types';
import { inBounds, localToWorld, worldToGrid } from '../grid/grid';
import { assets, type AnimalAsset } from '../assets/assets';
import { FRIEND_AREA } from '../structures/friends';
import { heightAt } from './terrain';
import { mergeSkinned } from '../render/colorMerge';

export type Species = 'chicken' | 'goat' | 'bunny' | 'duck';
export const HOME_OF: Record<FriendKind, { species: Species; count: number }> = {
  coop: { species: 'chicken', count: 4 },
  goatpen: { species: 'goat', count: 2 },
  hutch: { species: 'bunny', count: 3 },
  duckpond: { species: 'duck', count: 3 },
};
/** how far from home each species likes to wander (metres) */
const ROAM: Record<Species, number> = { chicken: 4.5, goat: 0, bunny: 7, duck: 4.5 };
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

interface Animal {
  species: Species;
  home: Structure;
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
  mode: 'idle' | 'walk' | 'peck' | 'hop' | 'swim' | 'climb';
  t: number;
  bounce: number;
}

/**
 * The farm friends: chickens, goats, bunnies and ducks living around their homes. Purely visual
 * (positions are not saved). Uses the authored GLB (manifest entries with "animal": true) when
 * present, otherwise a small toy placeholder. Wanders with simple steering that avoids buildings.
 */
export class AnimalView {
  readonly group = new THREE.Group();
  private animals: Animal[] = [];
  private homes = new Set<number>();
  private eggs: THREE.InstancedMesh;
  private eggSpots = new Map<number, THREE.Vector3[]>();
  private tmpM = new THREE.Matrix4();
  private flowers: THREE.Vector2[] = [];

  constructor(private ctx: Ctx) {
    this.eggs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.075, 10, 8).scale(1, 1.3, 1), new THREE.MeshStandardMaterial({ color: '#fff4dc', roughness: 0.5 }), 64);
    this.eggs.count = 0;
    this.eggs.castShadow = true;
    this.group.add(this.eggs);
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
      for (let i = 0; i < home.count; i++) this.animals.push(this.spawn(home.species, s, i));
      if (s.kind === 'coop') this.eggSpots.set(s.id, [0, 1, 2, 3, 4, 5, 6, 7].map((k) => {
        const p = localToWorld(s, 0.55 + (k % 3) * 0.22, 0.4 + Math.floor(k / 3) * 0.22);
        return new THREE.Vector3(p.x, 0.17, p.z);
      }));
    }
    for (const id of [...this.homes]) {
      if (alive.has(id)) continue;
      this.homes.delete(id);
      this.eggSpots.delete(id);
      for (const a of this.animals.filter((x) => x.home.id === id)) this.group.remove(a.root);
      this.animals = this.animals.filter((x) => x.home.id !== id);
    }
    this.flowers = st.structures.filter((s) => s.kind === 'flowerbed').map((s) => {
      const p = localToWorld(s, 0, 0);
      return new THREE.Vector2(p.x, p.z);
    });
    for (const a of this.animals) a.home = st.structures.find((s) => s.id === a.home.id) ?? a.home;
  }

  private spawn(species: Species, home: Structure, i: number): Animal {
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
    // a generous invisible tap target
    const hit = new THREE.Mesh(new THREE.SphereGeometry(species === 'goat' ? 0.7 : 0.45, 8, 6), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.y = 0.35;
    hit.userData.animal = species;
    root.add(hit);
    const p = this.homePoint(home, species, i * 1.7 + home.id);
    const a: Animal = {
      species, home, root, inner, mixer, actions, clip: '', asset,
      x: p.x, z: p.y, heading: Math.random() * Math.PI * 2, target: p.clone(), wait: Math.random() * 3, mode: 'idle', t: Math.random() * 10, bounce: 0,
    };
    root.userData.animalRef = a;
    this.group.add(root);
    return a;
  }

  /** A random point where this animal likes to be. */
  private homePoint(home: Structure, species: Species, seed = Math.random() * 1000): THREE.Vector2 {
    const area = FRIEND_AREA[home.kind as FriendKind];
    const r = (n: number): number => {
      const v = Math.sin(seed * 12.9898 + n * 78.233) * 43758.5453;
      return v - Math.floor(v);
    };
    if (species === 'bunny' && this.flowers.length && r(1) < 0.6) {
      const f = this.flowers[Math.floor(r(2) * this.flowers.length)];
      const c = localToWorld(home, 0, 0);
      if (Math.hypot(f.x - c.x, f.y - c.z) < ROAM.bunny + 4) return new THREE.Vector2(f.x + (r(3) - 0.5) * 1.6, f.y + (r(4) - 0.5) * 1.6);
    }
    const roam = ROAM[species];
    if (roam > 0 && r(5) < 0.5) {
      const c = localToWorld(home, 0, 0);
      const ang = r(6) * Math.PI * 2;
      const d = 2.5 + r(7) * roam;
      return new THREE.Vector2(c.x + Math.cos(ang) * d, c.z + Math.sin(ang) * d);
    }
    const p = localToWorld(home, (r(8) * 2 - 1) * area.hx, (r(9) * 2 - 1) * area.hz);
    return new THREE.Vector2(p.x, p.z);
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

  update(dt: number, running: boolean): void {
    const step = running ? dt : 0;
    for (const a of this.animals) {
      a.t += dt;
      const sp = SPEED[a.species];
      if (a.wait > 0) {
        a.wait -= step;
        if (a.wait <= 0) {
          const r = Math.random();
          // goats sometimes climb onto their hay bales
          if (a.species === 'goat' && r < 0.3) {
            const p = localToWorld(a.home, 1.45, -1.33);
            a.target.set(p.x, p.z);
            a.mode = 'climb';
          } else {
            a.target.copy(this.homePoint(a.home, a.species));
            a.mode = 'walk';
          }
        }
      } else if (a.mode === 'walk' || a.mode === 'climb') {
        const dx = a.target.x - a.x;
        const dz = a.target.y - a.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.15) {
          a.wait = 2 + Math.random() * 5;
          if (a.mode === 'climb') {
            // a happy goat pronk on top of the hay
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
          if (this.blocked(a, nx + Math.sin(a.heading) * 0.4, nz + Math.cos(a.heading) * 0.4)) {
            // steer round it: pick somewhere else
            a.target.copy(this.homePoint(a.home, a.species));
            a.heading += Math.PI * 0.5;
          } else {
            a.x = nx;
            a.z = nz;
          }
        }
      }
      const moving = a.wait <= 0 && running;
      // water: ducks swim on the pond
      const area = FRIEND_AREA[a.home.kind as FriendKind];
      let y = heightAt(a.x, a.z);
      let onWater = false;
      if (area.pond) {
        const c = localToWorld(a.home, 0, 0);
        onWater = Math.hypot(a.x - c.x, a.z - c.z) < area.pond;
        // swimming: the authored duck floats with its root ~9 cm under the water surface
        if (onWater) y = a.mixer ? 0.06 - 0.09 : 0;
      }
      // goats on the hay
      if (a.species === 'goat') {
        const hb = localToWorld(a.home, 1.45, -1.33);
        if (Math.hypot(a.x - hb.x, a.z - hb.z) < 0.55) y += 0.95;
      }
      // placeholder bunnies hop as they go (the authored bunny has its own hop clip)
      const hopY = moving && a.species === 'bunny' && !a.mixer ? Math.abs(Math.sin(a.t * 7)) * 0.22 : 0;
      a.root.position.set(a.x, y + hopY, a.z);
      a.root.rotation.y = a.heading;
      if (a.bounce > 0) {
        a.bounce = Math.max(0, a.bounce - dt * 1.8);
        a.root.position.y += Math.abs(Math.sin(a.bounce * Math.PI * 3)) * 0.35 * a.bounce;
      }
      if (a.mixer) {
        const pronking = a.clip === 'hop' && a.species === 'goat' && (a.actions.get('hop')?.isRunning() ?? false);
        const name = pronking ? 'hop' : onWater && a.actions.has('swim') ? 'swim' : moving ? (a.actions.has('walk') ? 'walk' : 'hop') : a.mode === 'peck' && a.actions.has('peck') ? 'peck' : 'idle';
        this.play(a, name);
        const act = a.actions.get(a.clip);
        if (act && moving && (name === 'walk' || (name === 'hop' && a.species !== 'goat') || name === 'swim')) {
          // one clip cycle covers one stride: cycles per second = speed / stride (feet stay planted)
          const stride = a.asset?.strideMetres[name] ?? 0.4;
          act.timeScale = (sp / stride) * act.getClip().duration;
        } else if (act) act.timeScale = 1;
        a.mixer.update(dt);
      } else {
        // placeholder life: waddle when walking, little pecks when idle
        a.inner.rotation.z = moving ? Math.sin(a.t * 10) * 0.08 : 0;
        a.inner.rotation.x = a.mode === 'peck' && !moving ? Math.max(0, Math.sin(a.t * 5)) * 0.6 : 0;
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
    const hits = ray.intersectObjects(this.animals.map((a) => a.root), true);
    if (!hits.length) return null;
    let o: THREE.Object3D | null = hits[0].object;
    while (o && !o.userData.animalRef) o = o.parent;
    const a = o?.userData.animalRef as Animal | undefined;
    if (!a) return null;
    a.bounce = 1;
    a.wait = Math.max(a.wait, 1.5);
    return { animal: a.species, pos: a.root.position.clone().add(new THREE.Vector3(0, 0.9, 0)) };
  }
}
