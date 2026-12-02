import * as THREE from 'three';
import { HALF } from '../core/constants';
import { mulberry32 } from '../core/rng';
import type { Trophy } from '../core/types';
import { assets, cloneWithMaterials, type VegetationAsset } from '../assets/assets';
import { registerStructureMaterials } from '../structures/materials';
import { heightAt } from './terrain';
import { mergeByColour } from '../render/colorMerge';

interface Pet {
  kind: 'dog' | 'cat';
  obj: THREE.Object3D;
  inner: THREE.Object3D;
  target: THREE.Vector2;
  wait: number;
  bounce: number;
  speed: number;
  /** visiting a barn: walk the route in, stay a while, walk it back out */
  route: { x: number; z: number }[] | null;
  routeIdx: number;
  visit: 'none' | 'in' | 'stay' | 'out';
}

interface Flyer {
  obj: THREE.Object3D;
  center: THREE.Vector3;
  radius: number;
  phase: number;
  speed: number;
  bird: boolean;
}

const H = HALF + 3.2; // hedge line

/**
 * Decorations around (never on) the buildable grid: entrance sign, mailbox, lamp posts, bunting,
 * pond with picnic spot, windmill, pumpkin patch, rocks & mushrooms, a trophy display that fills up
 * as you win, wandering pets you can poke, and a few fluttering butterflies / circling birds.
 * Everything is optional: missing models are simply skipped.
 */
export class WorldDecor {
  readonly group = new THREE.Group();
  private spin: THREE.Object3D | null = null;
  private pets: Pet[] = [];
  private flyers: Flyer[] = [];
  private trophyShelf = new THREE.Group();
  private time = 0;
  private rand = mulberry32(4242);
  /** route from a point to a spot inside one of the barns (null when there is no barn) */
  barnRoute: ((x: number, z: number) => { x: number; z: number }[] | null) | null = null;
  /** a pet has wandered into a barn */
  onVisit: ((kind: 'dog' | 'cat', x: number, z: number) => void) | null = null;

  constructor() {
    const lamps: THREE.Object3D[] = [];
    const place = (name: string, x: number, z: number, ry = 0, s = 1): THREE.Object3D | null => {
      const src = assets.prop(name as VegetationAsset);
      if (!src) return null;
      const o = cloneWithMaterials(src);
      o.position.set(x, heightAt(x, z), z);
      o.rotation.y = ry;
      o.scale.setScalar(s);
      o.traverse((n) => {
        if (n.name.toLowerCase().startsWith('lamp')) lamps.push(n);
        if (n.name === 'spin') this.spin = n;
      });
      this.group.add(o);
      return o;
    };
    // entrance road on the south side
    place('welcome_sign', -4.6, H + 4.5, 0);
    place('mailbox', 4.4, H + 3.6, -0.3);
    place('lamp_post', -3.3, H + 9, 0);
    place('lamp_post', 3.3, H + 9, 0);
    place('bunting', 0, H + 0.4, 0, 1.2);
    place('flowers', -6.5, H + 2.2, 0.4);
    place('flowers', 6.8, H + 2.4, 2.1);
    // picnic spot by the pond
    place('pond', -27, H + 15, 0.3, 1.3);
    place('picnic_table', -18.5, H + 11, 0.5);
    place('bench', -33, H + 10, -0.7);
    place('rocks', -23, H + 21, 1.1);
    place('mushrooms', -36, H + 18, 0);
    // farm corner details
    place('windmill', 30, -H - 16, -0.5, 1.1);
    place('pumpkin_patch', 21, H + 11, 0.2);
    place('wheelbarrow', 18, H + 8, 1.9);
    place('water_trough', -H + 1.4, -8, Math.PI / 2);
    place('hay_bale', -H + 1.4, -11.5, 0.2);
    place('lamp_post', -H + 1.5, 6, 0);
    place('lamp_post', H - 1.5, 6, 0);
    for (let i = 0; i < 10; i++) {
      const a = this.rand() * Math.PI * 2;
      const r = H + 9 + this.rand() * 40;
      place(i % 2 ? 'rocks' : 'mushrooms', Math.cos(a) * r, Math.sin(a) * r, this.rand() * 6, 0.7 + this.rand() * 0.6);
    }
    if (lamps.length) registerStructureMaterials([], lamps);
    // all the still scenery above shares a few vertex-coloured meshes (the windmill sails keep turning)
    const keep = new Set<THREE.Object3D>(lamps);
    mergeByColour(this.group, (o) => keep.has(o) || o === this.spin || o.name.toLowerCase().startsWith('lamp'));

    // trophy display next to the entrance
    this.trophyShelf.position.set(9.5, 0, H + 5);
    if (place('picnic_table', 9.5, H + 5, 0)) this.group.add(this.trophyShelf);

    // pets
    for (const kind of ['dog', 'cat'] as const) {
      const src = assets.prop(kind);
      if (!src) continue;
      const inner = cloneWithMaterials(src);
      const obj = new THREE.Group();
      obj.add(inner);
      obj.scale.setScalar(1.35);
      // generous invisible tap target so small fingers can hit the pet
      const hit = new THREE.Mesh(new THREE.SphereGeometry(0.75, 8, 6), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
      hit.position.y = 0.45;
      obj.add(hit);
      obj.position.set(kind === 'dog' ? -2 : 2, 0, H + 6);
      obj.traverse((n) => (n.userData.pet = kind));
      this.group.add(obj);
      this.pets.push({ kind, obj, inner, target: new THREE.Vector2(obj.position.x, obj.position.z), wait: 1, bounce: 0, speed: kind === 'dog' ? 1.6 : 0.9, route: null, routeIdx: 0, visit: 'none' });
    }

    // fluttering butterflies and circling birds (authored models, CPU-animated, only a few)
    const bf = assets.prop('butterfly');
    for (let i = 0; bf && i < 7; i++) {
      const o = cloneWithMaterials(bf);
      this.group.add(o);
      this.flyers.push({ obj: o, center: new THREE.Vector3((this.rand() - 0.5) * 2 * (H + 6), 1, H + 2 + this.rand() * 12), radius: 1.5 + this.rand() * 3, phase: this.rand() * 10, speed: 0.6 + this.rand() * 0.6, bird: false });
    }
    const bd = assets.prop('bird');
    for (let i = 0; bd && i < 4; i++) {
      const o = cloneWithMaterials(bd);
      this.group.add(o);
      this.flyers.push({ obj: o, center: new THREE.Vector3((this.rand() - 0.5) * 60, 22 + this.rand() * 8, (this.rand() - 0.5) * 60), radius: 18 + this.rand() * 14, phase: this.rand() * 10, speed: 0.15 + this.rand() * 0.1, bird: true });
    }
  }

  /** Show up to six of the latest podium finishes on the display table. */
  setTrophies(list: Trophy[]): void {
    this.trophyShelf.clear();
    const cup = assets.prop('trophy');
    const ros = assets.prop('rosette') ?? cup;
    list.slice(0, 6).forEach((t, i) => {
      const src = t.placing === 1 ? cup : ros;
      if (!src) return;
      const o = cloneWithMaterials(src);
      o.position.set(-1.0 + (i % 3) * 1.0, 0.78, (Math.floor(i / 3) - 0.5) * 0.45);
      this.trophyShelf.add(o);
    });
  }

  /** Returns true if a pet was hit (it bounces and the caller shows a bubble). */
  poke(ray: THREE.Raycaster): { kind: 'dog' | 'cat'; pos: THREE.Vector3 } | null {
    if (!this.pets.length) return null;
    const hits = ray.intersectObjects(this.pets.map((p) => p.obj), true);
    if (!hits.length) return null;
    const kind = hits[0].object.userData.pet as 'dog' | 'cat';
    const pet = this.pets.find((p) => p.kind === kind);
    if (!pet) return null;
    pet.bounce = 1;
    pet.wait = 1.5;
    return { kind, pos: pet.obj.position.clone().add(new THREE.Vector3(0, 1.2, 0)) };
  }

  update(dt: number, wind: number, daylight: number): void {
    this.time += dt;
    if (this.spin) this.spin.rotation.z += dt * (0.6 + wind * 2.2);
    for (const p of this.pets) {
      const pos = p.obj.position;
      if (p.wait > 0) {
        p.wait -= dt;
        if (p.wait <= 0) {
          if (p.visit === 'stay' && p.route) {
            // time to go home: walk the same way back out
            p.route = p.route.slice().reverse();
            p.route.push({ x: (this.rand() - 0.5) * 20, z: H + 4 + this.rand() * 6 });
            p.routeIdx = 0;
            p.visit = 'out';
          } else if (p.visit === 'none' && this.barnRoute && this.rand() < 0.3) {
            // now and then the farm cat or dog pops into a barn to say hello to the horses
            const r = this.barnRoute(pos.x, pos.z);
            if (r && r.length) {
              p.route = r;
              p.routeIdx = 0;
              p.visit = 'in';
            }
          }
          if (p.visit === 'none') {
            // wander around the entrance area and the picnic spot (outside the build grid)
            p.target.set((this.rand() - 0.5) * 40, H + 2.5 + this.rand() * 12);
          }
        }
      } else if (p.route && (p.visit === 'in' || p.visit === 'out')) {
        const wp = p.route[p.routeIdx];
        const dx = wp.x - pos.x;
        const dz = wp.z - pos.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.25) {
          p.routeIdx++;
          if (p.routeIdx >= p.route.length) {
            if (p.visit === 'in') {
              p.visit = 'stay';
              p.wait = 8 + this.rand() * 10;
              this.onVisit?.(p.kind, pos.x, pos.z);
            } else {
              p.visit = 'none';
              p.route = null;
              p.wait = 2 + this.rand() * 4;
            }
          }
        } else {
          const step = Math.min(d, p.speed * dt);
          pos.x += (dx / d) * step;
          pos.z += (dz / d) * step;
          p.obj.rotation.y = Math.atan2(dx, dz);
        }
      } else {
        const dx = p.target.x - pos.x;
        const dz = p.target.y - pos.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.2) p.wait = 2 + this.rand() * 5;
        else {
          const step = Math.min(d, p.speed * dt);
          pos.x += (dx / d) * step;
          pos.z += (dz / d) * step;
          p.obj.rotation.y = Math.atan2(dx, dz);
        }
      }
      const moving = p.wait <= 0 && p.visit !== 'stay';
      pos.y = heightAt(pos.x, pos.z) + (moving ? Math.abs(Math.sin(this.time * (p.kind === 'dog' ? 11 : 8))) * 0.05 : 0);
      if (p.bounce > 0) {
        p.bounce = Math.max(0, p.bounce - dt * 1.6);
        const k = p.bounce;
        p.inner.position.y = Math.abs(Math.sin(k * Math.PI * 3)) * 0.5 * k;
        p.inner.scale.set(1 + 0.15 * k * Math.sin(k * 20), 1 - 0.12 * k * Math.sin(k * 20), 1 + 0.15 * k * Math.sin(k * 20));
      } else {
        p.inner.position.y = 0;
        p.inner.scale.setScalar(1);
      }
    }
    for (const f of this.flyers) {
      f.obj.visible = daylight > 0.3;
      const t = this.time * f.speed + f.phase;
      const x = f.center.x + Math.cos(t) * f.radius;
      const z = f.center.z + Math.sin(t * (f.bird ? 1 : 1.3)) * f.radius;
      const y = f.bird ? f.center.y + Math.sin(t * 2) : heightAt(x, z) + f.center.y + Math.abs(Math.sin(this.time * 9 + f.phase)) * 0.25;
      f.obj.rotation.y = Math.atan2(x - f.obj.position.x, z - f.obj.position.z);
      f.obj.position.set(x, y, z);
      const flap = f.bird ? 1 : 0.75 + 0.25 * Math.abs(Math.sin(this.time * 18 + f.phase));
      f.obj.scale.set(flap, 1, 1);
    }
  }
}
