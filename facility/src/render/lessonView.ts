import * as THREE from 'three';
import type { Ctx } from '../core/context';
import { HALF } from '../core/constants';
import type { Vec2 } from '../core/types';
import { navigate } from '../grid/navigation';
import type { HorseRig } from '../horses/horseModel';
import { createPersonRig, type PersonRig } from '../staff/staffModel';
import { WALK_MINUTES } from '../sim/lessons';
import { heightAt } from '../world/terrain';

const SHIRTS = ['#ff7aa2', '#42a5f5', '#ffc53d', '#8bd46a', '#b388ff'];
const HAIR = ['#3b2516', '#d8b26a', '#1d1410', '#a8652e'];
const SKIN = ['#f6d3b8', '#b77b52', '#eab894', '#6a412a'];

interface Kid {
  walker: PersonRig;
  rider: PersonRig;
  offset: number;
}

/**
 * Shows the little visitors for riding lessons: they walk in from the road to the riding ring,
 * one rides the lesson horse while the other watches and waves, then they walk home waving.
 * Purely visual: everything is derived from `state.lesson` and the clock.
 */
export class LessonView {
  readonly group = new THREE.Group();
  private kids: Kid[] = [];
  private route: Vec2[] = [];
  private len: number[] = [];
  private key = '';
  private mounted: HorseRig | null = null;

  constructor(private ctx: Ctx, private horseRig: (id: number) => HorseRig | null) {}

  private build(): void {
    const L = this.ctx.state.lesson!;
    this.clear();
    const arena = this.ctx.state.structures.find((s) => s.kind === 'arena');
    const from = { x: (Math.random() - 0.5) * 3, z: HALF + 9 };
    let r: Vec2[] = [from];
    if (arena) r = [from, ...navigate(this.ctx, from, undefined, arena, { x: 0, z: 0 }).slice(0, -2)];
    this.route = r;
    this.len = [0];
    for (let i = 1; i < r.length; i++) this.len.push(this.len[i - 1] + Math.hypot(r[i].x - r[i - 1].x, r[i].z - r[i - 1].z));
    for (let i = 0; i < L.kids; i++) {
      const seed = L.day * 3 + i;
      const look = { kid: true, skin: SKIN[seed % SKIN.length], hair: HAIR[(seed * 3) % HAIR.length], parts: i ? ['ponytail'] : ['cap'], wave: true };
      const walker = createPersonRig('groom', 20 + seed, SHIRTS[seed % SHIRTS.length], look);
      const rider = createPersonRig('groom', 20 + seed, SHIRTS[seed % SHIRTS.length], { ...look, ride: true, wave: false });
      rider.root.visible = false;
      this.group.add(walker.root);
      this.kids.push({ walker, rider, offset: i * 1.1 });
    }
  }

  private clear(): void {
    for (const k of this.kids) {
      k.walker.root.removeFromParent();
      k.rider.root.removeFromParent();
      k.walker.dispose();
      k.rider.dispose();
    }
    this.kids = [];
    this.mounted = null;
  }

  /** Point along the walking route at distance d (clamped). */
  private at(d: number): { p: Vec2; dir: number } {
    const r = this.route;
    const total = this.len[this.len.length - 1] ?? 0;
    d = Math.max(0, Math.min(total, d));
    for (let i = 1; i < r.length; i++) {
      if (this.len[i] >= d) {
        const t = (d - this.len[i - 1]) / Math.max(1e-6, this.len[i] - this.len[i - 1]);
        return { p: { x: r[i - 1].x + (r[i].x - r[i - 1].x) * t, z: r[i - 1].z + (r[i].z - r[i - 1].z) * t }, dir: Math.atan2(r[i].x - r[i - 1].x, r[i].z - r[i - 1].z) };
      }
    }
    return { p: r[r.length - 1] ?? { x: 0, z: 0 }, dir: 0 };
  }

  blobs(push: import('./blobShadows').BlobPush): void {
    for (const k of this.kids) {
      const w = k.walker.root;
      if (w.visible) push(w.position.x, w.position.y, w.position.z, 0.5, 0.5, 0);
    }
  }

  update(dt: number): void {
    const L = this.ctx.state.lesson;
    if (!L) {
      if (this.kids.length) this.clear();
      this.key = '';
      return;
    }
    const key = `${L.day}`;
    if (key !== this.key) {
      this.key = key;
      this.build();
    }
    const total = this.len[this.len.length - 1] ?? 0;
    const elapsed = this.ctx.state.minutes - L.since;
    const h = this.ctx.state.horses.find((x) => x.id === L.horseId);
    const riding = L.phase === 'ride' && h?.task === 'training';
    this.kids.forEach((k, i) => {
      let d = total - k.offset;
      let walking = false;
      if (L.phase === 'arrive') {
        d = Math.min(total - k.offset, (elapsed / WALK_MINUTES) * (total + 2) - k.offset);
        walking = d < total - k.offset - 0.05;
      } else if (L.phase === 'leave') {
        // a moment of waving goodbye at the gate, then off home
        const t = Math.max(0, elapsed / WALK_MINUTES - 0.2) / 0.8;
        d = (total - k.offset) * (1 - t);
        walking = t > 0 && t < 1;
      }
      const { p, dir } = this.at(Math.max(0, d));
      const w = k.walker.root;
      const onHorse = riding && i === 0;
      w.visible = !onHorse && d > 0.05;
      w.position.set(p.x + (i ? 0.6 : 0), heightAt(p.x, p.z), p.z + (i ? 0.4 : 0));
      w.rotation.y = walking ? (L.phase === 'leave' ? dir + Math.PI : dir) : dir + Math.PI * 0.75;
      k.walker.update(dt, walking, false);
      // the first child hops on the lesson horse while it works in the ring
      if (i === 0) {
        const rig = onHorse && h ? this.horseRig(h.id) : null;
        if (rig !== this.mounted) {
          k.rider.root.removeFromParent();
          if (rig) {
            k.rider.root.position.set(0, 0.86, -0.1);
            rig.root.add(k.rider.root);
          }
          this.mounted = rig;
        }
        k.rider.root.visible = !!rig;
        if (rig) k.rider.update(dt, false, false);
      }
    });
  }
}
