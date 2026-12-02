import * as THREE from 'three';
import type { Ctx } from '../core/context';
import { careHorse } from '../core/actions';
import type { Horse } from '../core/types';
import { footprintCenter, localToWorld, rotY } from '../grid/grid';
import { DEFS, stallLayout } from '../structures/defs';
import type { CameraRig } from '../render/camera';
import { esc, ICONS } from './icons';
import { S } from './strings';
import { speak } from './speech';

export interface CareHost {
  ctx: Ctx;
  rig: CameraRig;
  canvas: HTMLCanvasElement;
  root(): HTMLElement;
  setSpeed(s: 0 | 1 | 3): void;
  /** horse rendered at full animation speed while paused, optional munch animation */
  setCareHorse(id: number): void;
  munch(id: number, treat: string): void;
  horseScale(id: number): number;
  sfx(name: string, x?: number, z?: number): void;
  confetti(): void;
  sparkle(x: number, y: number, z: number, big?: boolean): void;
  structureGroup(id: number): THREE.Object3D | undefined;
}

type Mode = 'pet' | 'brush' | 'feed';

/** Close-up camera distance (the rig tilts to 30 degrees this close). */
const CARE_DIST = 9.5;

interface Spot {
  local: THREE.Vector3;
  el: HTMLElement;
  dirt: number;
}

/**
 * Horse care mini-games for young players: Pet (stroke the horse), Brush (rub mud spots away) and
 * Treats (drag a carrot or apple to the mouth). Big targets, no way to fail; each ends with praise.
 * The farm pauses while you play, then everything carries on.
 */
export class CareGame {
  private layer: HTMLElement | null = null;
  private horse: Horse | null = null;
  private mode: Mode = 'pet';
  private progress: Record<Mode, number> = { pet: 0, brush: 0, feed: 0 };
  private done: Record<Mode, boolean> = { pet: false, brush: false, feed: false };
  private spots: Spot[] = [];
  private prevSpeed: 0 | 1 | 3 = 1;
  private prevView = { dist: 60, yaw: 0, minDist: 14 };
  private down = false;
  private last: { x: number; y: number } | null = null;
  private petAcc = 0;
  private drag: HTMLElement | null = null;
  private dragKind = '';
  private raf = 0;
  private v = new THREE.Vector3();
  private hidden: THREE.Object3D[] = [];

  constructor(private host: CareHost) {}

  get active(): boolean {
    return !!this.layer;
  }

  open(h: Horse): void {
    if (this.layer) this.close();
    const st = this.host.ctx.state;
    this.horse = h;
    this.prevSpeed = st.speed;
    this.host.setSpeed(0);
    // bring a stabled horse out onto the walkway so it can be seen and reached
    if (h.task === 'resting') {
      const s = st.structures.find((x) => x.id === h.stableId);
      const lay = s ? stallLayout(s.kind) : null;
      if (s && lay) {
        // out in front of the barn, clear of the overhang posts
        const p = localToWorld(s, lay.x[h.stall] ?? 0, lay.walkZ + 2.3);
        h.x = p.x;
        h.z = p.z;
        h.heading = rotY(s.rot) + Math.PI / 2;
      }
    }
    const rig = this.host.rig;
    this.prevView = { dist: rig.distance, yaw: rig.yaw, minDist: rig.minDist };
    rig.minDist = 6.5;
    rig.lift = 1.4;
    rig.follow = () => (this.horse ? { x: this.horse.x, z: this.horse.z } : null);
    // camera on the horse's left (local -X): for a stabled horse that is the open front side
    const yaw = h.heading - Math.PI / 2;
    rig.rotateTo(yaw);
    rig.setZoom(CARE_DIST, true);
    this.hideOccluders(h, yaw);
    this.host.setCareHorse(h.id);
    this.progress = { pet: 0, brush: 0, feed: 0 };
    this.done = { pet: false, brush: false, feed: false };
    this.buildUI();
    this.setMode('pet');
    const loop = (): void => {
      this.raf = requestAnimationFrame(loop);
      this.frame();
    };
    this.raf = requestAnimationFrame(loop);
  }

  close(): void {
    cancelAnimationFrame(this.raf);
    this.layer?.remove();
    this.layer = null;
    this.host.root().classList.remove('caring');
    const rig = this.host.rig;
    rig.follow = null;
    rig.lift = 0;
    rig.minDist = this.prevView.minDist;
    for (const o of this.hidden) o.visible = true;
    this.hidden = [];
    rig.setZoom(Math.max(rig.minDist, 26));
    this.host.setCareHorse(0);
    this.host.setSpeed(this.prevSpeed || 1);
    this.horse = null;
  }

  /** Hide small decorations (lamps, benches...) standing between the close-up camera and the horse. */
  private hideOccluders(h: Horse, yaw: number): void {
    const flat = Math.cos(THREE.MathUtils.degToRad(30)) * CARE_DIST;
    const cx = h.x + Math.sin(yaw) * flat;
    const cz = h.z + Math.cos(yaw) * flat;
    const dx = cx - h.x;
    const dz = cz - h.z;
    const len2 = dx * dx + dz * dz;
    for (const s of this.host.ctx.state.structures) {
      if (!DEFS[s.kind].decor) continue;
      const c = footprintCenter(s.kind, s.gx, s.gz, s.rot);
      const t = THREE.MathUtils.clamp(((c.x - h.x) * dx + (c.z - h.z) * dz) / len2, 0, 1);
      if (t < 0.08) continue;
      const d = Math.hypot(h.x + dx * t - c.x, h.z + dz * t - c.z);
      if (d > 1.7) continue;
      const g = this.host.structureGroup(s.id);
      if (g && g.visible) {
        g.visible = false;
        this.hidden.push(g);
      }
    }
  }

  // ---------------------------------------------------------------- UI
  private buildUI(): void {
    const h = this.horse!;
    const C = S.cuddle;
    const L = document.createElement('div');
    L.className = 'care-layer';
    L.innerHTML = `
      <div class="care-top"><h2>${ICONS.heart}<span>${esc(C.title(h.name))}</span></h2>
        <button class="btn" data-c="speak" title="${S.speak.button}">${ICONS.sound}</button>
        <button class="btn primary big" data-c="close">${C.done}</button></div>
      <div class="care-hint"></div>
      <div class="care-stage"></div>
      <div class="care-tray hidden">
        ${[0, 1, 2].map((i) => `<div class="treat" data-t="${i % 2 ? 'apple' : 'carrot'}">${i % 2 ? APPLE : ICONS.carrot}</div>`).join('')}
      </div>
      <div class="care-modes">
        ${(['pet', 'brush', 'feed'] as Mode[])
          .map(
            (m) =>
              `<button class="care-mode" data-m="${m}">${m === 'pet' ? ICONS.heart : m === 'brush' ? BRUSH : ICONS.carrot}<span>${m === 'pet' ? C.pet : m === 'brush' ? C.brush : C.feed}</span><i class="meter"><b></b></i><em class="tick">✓</em></button>`,
          )
          .join('')}
      </div>
      <div class="care-cursor hidden">${BRUSH}</div>`;
    this.host.root().appendChild(L);
    this.host.root().classList.add('caring');
    this.layer = L;
    L.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-c],[data-m]');
      if (!t) return;
      if (t.dataset.c === 'close') this.close();
      else if (t.dataset.c === 'speak') speak(`${C.title(h.name)}. ${(L.querySelector('.care-hint') as HTMLElement).textContent}`);
      else if (t.dataset.m) this.setMode(t.dataset.m as Mode);
    });
    const stage = L.querySelector('.care-stage') as HTMLElement;
    stage.addEventListener('pointerdown', (e) => this.onDown(e));
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    L.querySelectorAll<HTMLElement>('.treat').forEach((t) =>
      t.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.drag = t.cloneNode(true) as HTMLElement;
        this.drag.classList.add('dragging');
        this.dragKind = t.dataset.t ?? 'carrot';
        L.appendChild(this.drag);
        this.moveDrag(e.clientX, e.clientY);
        t.classList.add('used');
      }),
    );
  }

  private setMode(m: Mode): void {
    this.mode = m;
    const L = this.layer!;
    const C = S.cuddle;
    L.querySelectorAll<HTMLElement>('.care-mode').forEach((b) => b.classList.toggle('on', b.dataset.m === m));
    (L.querySelector('.care-hint') as HTMLElement).textContent = m === 'pet' ? C.petHint : m === 'brush' ? C.brushHint : C.feedHint;
    L.querySelector('.care-tray')!.classList.toggle('hidden', m !== 'feed');
    L.querySelector('.care-cursor')!.classList.toggle('hidden', m !== 'brush');
    L.querySelectorAll('.treat').forEach((t) => t.classList.remove('used'));
    for (const s of this.spots) s.el.remove();
    this.spots = [];
    if (m === 'brush' && !this.done.brush) this.makeSpots();
    if (this.host.ctx.state && (window as unknown as { __readAloud?: boolean }).__readAloud) speak((L.querySelector('.care-hint') as HTMLElement).textContent ?? '');
  }

  private makeSpots(): void {
    const pts = [
      [-0.36, 1.25, 0.35],
      [-0.38, 1.15, -0.15],
      [-0.36, 1.3, -0.55],
      [-0.3, 0.95, 0.2],
      [-0.32, 1.45, 0.05],
      [-0.25, 0.55, 0.55],
      [-0.25, 0.5, -0.6],
    ];
    const stage = this.layer!.querySelector('.care-stage') as HTMLElement;
    for (const [x, y, z] of pts) {
      const el = document.createElement('div');
      el.className = 'mud';
      el.style.setProperty('--r', `${Math.random() * 360}deg`);
      stage.appendChild(el);
      this.spots.push({ local: new THREE.Vector3(x, y, z), el, dirt: 1 });
    }
  }

  // ---------------------------------------------------------------- input
  private onDown(e: PointerEvent): void {
    this.down = true;
    this.last = { x: e.clientX, y: e.clientY };
  }

  private onMove = (e: PointerEvent): void => {
    if (!this.layer) return;
    const cursor = this.layer.querySelector('.care-cursor') as HTMLElement;
    cursor.style.left = `${e.clientX}px`;
    cursor.style.top = `${e.clientY}px`;
    if (this.drag) {
      this.moveDrag(e.clientX, e.clientY);
      return;
    }
    if (!this.down || !this.last) return;
    const d = Math.hypot(e.clientX - this.last.x, e.clientY - this.last.y);
    this.last = { x: e.clientX, y: e.clientY };
    if (this.mode === 'pet') this.pet(e.clientX, e.clientY, d);
    else if (this.mode === 'brush') this.brush(e.clientX, e.clientY, d);
  };

  private onUp = (e: PointerEvent): void => {
    this.down = false;
    this.last = null;
    if (this.drag) {
      const mouth = this.screenOf(new THREE.Vector3(0, 1.62, 1.05));
      const hit = mouth && Math.hypot(e.clientX - mouth.x, e.clientY - mouth.y) < 110;
      this.drag.remove();
      this.drag = null;
      if (hit) this.feed();
      else this.layer?.querySelectorAll('.treat.used').forEach((t, i, all) => i === all.length - 1 && !this.done.feed && t.classList.remove('used'));
    }
  };

  private moveDrag(x: number, y: number): void {
    if (!this.drag) return;
    this.drag.style.left = `${x}px`;
    this.drag.style.top = `${y}px`;
  }

  // ---------------------------------------------------------------- games
  private onHorse(x: number, y: number): boolean {
    const c = this.screenOf(new THREE.Vector3(0, 1.15, 0));
    const r = this.pxPerMetre() * 1.4;
    return !!c && Math.hypot(x - c.x, y - c.y) < r;
  }

  private pet(x: number, y: number, d: number): void {
    if (this.done.pet || !this.onHorse(x, y)) return;
    this.petAcc += d;
    if (this.petAcc > 55) {
      this.petAcc = 0;
      this.floatIcon(ICONS.heart, x, y);
    }
    const before = this.progress.pet;
    this.progress.pet = Math.min(1, this.progress.pet + d / 1400);
    if (Math.floor(before * 3) !== Math.floor(this.progress.pet * 3)) this.host.sfx('snort', this.horse!.x, this.horse!.z);
    if (this.progress.pet >= 1) this.complete('pet');
  }

  private brush(x: number, y: number, d: number): void {
    if (this.done.brush) return;
    let left = 0;
    for (const s of this.spots) {
      if (s.dirt <= 0) continue;
      const p = this.screenOf(s.local);
      if (p && Math.hypot(x - p.x, y - p.y) < 60) {
        s.dirt -= d / 260;
        if (s.dirt <= 0) {
          s.el.classList.add('gone');
          this.floatIcon(ICONS.sparkle, p.x, p.y);
          this.host.sfx('wash', this.horse!.x, this.horse!.z);
        }
      }
      if (s.dirt > 0) left++;
    }
    this.progress.brush = 1 - left / Math.max(1, this.spots.length);
    if (left === 0) this.complete('brush');
  }

  private feed(): void {
    const h = this.horse!;
    const m = this.screenOf(new THREE.Vector3(0, 1.62, 1.05));
    this.host.sfx('chew', h.x, h.z);
    this.host.munch(h.id, this.dragKind);
    careHorse(this.host.ctx, h.id, 'treat');
    if (m) {
      this.floatText(S.cuddle.yum, m.x, m.y - 30);
      this.floatIcon(this.dragKind === 'apple' ? APPLE : ICONS.heart, m.x + 20, m.y);
    }
    this.progress.feed = Math.min(1, this.progress.feed + 1 / 3);
    if (this.progress.feed >= 0.99) setTimeout(() => this.complete('feed'), 900);
  }

  private complete(m: Mode): void {
    if (this.done[m]) return;
    this.done[m] = true;
    this.progress[m] = 1;
    const h = this.horse!;
    if (m !== 'feed') careHorse(this.host.ctx, h.id, m === 'pet' ? 'pet' : 'brush');
    this.host.sfx(m === 'feed' ? 'snort' : 'star', h.x, h.z);
    this.host.sparkle(h.x, 1.6, h.z, true);
    const praise = m === 'brush' ? S.cuddle.shiny : S.cuddle.praise[Math.floor(Math.random() * S.cuddle.praise.length)];
    const big = document.createElement('div');
    big.className = 'care-praise';
    big.innerHTML = `<div class="sticker-mini">${m === 'pet' ? ICONS.heart : m === 'brush' ? ICONS.sparkle : ICONS.carrot}</div><b>${praise}</b><span>${esc(S.cuddle.loves(h.name))}</span>`;
    this.layer?.appendChild(big);
    setTimeout(() => big.remove(), 2600);
    this.host.confetti();
    if ((window as unknown as { __readAloud?: boolean }).__readAloud) speak(`${praise} ${S.cuddle.loves(h.name)}`);
  }

  // ---------------------------------------------------------------- per frame
  private frame(): void {
    if (!this.layer || !this.horse) return;
    const stage = this.spots[0]?.el.parentElement?.getBoundingClientRect();
    for (const s of this.spots) {
      const p = this.screenOf(s.local);
      if (!p || !stage) continue;
      // screenOf gives page coordinates; the spots live inside the (inset) stage
      s.el.style.left = `${p.x - stage.left}px`;
      s.el.style.top = `${p.y - stage.top}px`;
      s.el.style.opacity = String(Math.max(0, s.dirt));
      s.el.style.width = s.el.style.height = `${this.pxPerMetre() * 0.32}px`;
    }
    this.layer.querySelectorAll<HTMLElement>('.care-mode').forEach((b) => {
      const m = b.dataset.m as Mode;
      (b.querySelector('.meter > b') as HTMLElement).style.width = `${this.progress[m] * 100}%`;
      b.classList.toggle('done', this.done[m]);
    });
  }

  private screenOf(local: THREE.Vector3): { x: number; y: number } | null {
    const h = this.horse;
    if (!h) return null;
    const sc = this.host.horseScale(h.id);
    const c = Math.cos(h.heading);
    const s = Math.sin(h.heading);
    // horse local (x right, z forward) -> world, rotation.y = heading
    this.v.set(h.x + (local.x * c + local.z * s) * sc, local.y * sc, h.z + (-local.x * s + local.z * c) * sc);
    this.v.project(this.host.rig.camera);
    if (this.v.z > 1) return null;
    const r = this.host.canvas.getBoundingClientRect();
    return { x: r.left + ((this.v.x + 1) / 2) * r.width, y: r.top + ((1 - this.v.y) / 2) * r.height };
  }

  private pxPerMetre(): number {
    const cam = this.host.rig.camera;
    const d = cam.position.distanceTo(new THREE.Vector3(this.horse!.x, 1, this.horse!.z));
    return this.host.canvas.clientHeight / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * d);
  }

  private floatIcon(svg: string, x: number, y: number): void {
    const el = document.createElement('div');
    el.className = 'float-up';
    el.innerHTML = svg;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.style.setProperty('--dx', `${(Math.random() - 0.5) * 60}px`);
    this.layer?.appendChild(el);
    setTimeout(() => el.remove(), 1400);
  }

  private floatText(t: string, x: number, y: number): void {
    const el = document.createElement('div');
    el.className = 'float-up text';
    el.textContent = t;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    this.layer?.appendChild(el);
    setTimeout(() => el.remove(), 1400);
  }
}

const BRUSH = `<svg class="ico" width="30" height="30" viewBox="0 0 32 32" stroke="#4a2f1d" stroke-width="1.6" stroke-linejoin="round"><rect x="5" y="9" width="22" height="9" rx="4" fill="#c98a4b"/><path d="M7 18v6M10 18v7M13 18v6M16 18v7M19 18v6M22 18v7M25 18v6" stroke="#5a3a22" stroke-width="2"/><ellipse cx="16" cy="12" rx="6" ry="1.6" fill="#e3b277" stroke="none"/></svg>`;
const APPLE = `<svg class="ico" width="30" height="30" viewBox="0 0 32 32" stroke="#4a2f1d" stroke-width="1.6" stroke-linejoin="round"><path d="M16 9c-4-3-11-1-11 7 0 6 4 12 8 12 2 0 2-1 3-1s1 1 3 1c4 0 8-6 8-12 0-8-7-10-11-7z" fill="#ff5c5c"/><path d="M16 9c0-3 1-5 3-6" fill="none"/><path d="M17 6c2-2 5-2 6 0-2 2-4 2-6 0z" fill="#6cc04a"/><ellipse cx="11" cy="14" rx="2" ry="3" fill="#fff" opacity=".5" stroke="none"/></svg>`;
