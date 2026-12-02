import * as THREE from 'three';
import type { Ctx } from '../core/context';
import { careHorse } from '../core/actions';
import { favouriteTreat, TREATS, type Treat } from '../core/bond';
import type { Horse } from '../core/types';
import { footprintCenter, localToWorld, rotY } from '../grid/grid';
import { DEFS, stallLayout } from '../structures/defs';
import type { CameraRig } from '../render/camera';
import type { HorseRig } from '../horses/horseModel';
import { GltfHorse } from '../horses/gltfHorse';
import { dressHorse, isUnlocked, isWearing, lockText, SWATCH_NAMES, SWATCHES, WARDROBE, type WardrobeItem } from '../horses/wardrobe';
import { esc, ICONS } from './icons';
import { knownTricks } from '../horses/tricks';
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
  /** little mud and water flecks while brushing */
  flecks(x: number, y: number, z: number): void;
  structureGroup(id: number): THREE.Object3D | undefined;
  horseRig(id: number): HorseRig | null;
  calm(): boolean;
}

type Mode = 'pet' | 'brush' | 'feed' | 'dress';
type GameMode = Exclude<Mode, 'dress'>;

/** Close-up camera distance (the rig tilts to 30 degrees this close). */
const CARE_DIST = 9.5;

/** Fallback mud (procedural horse only): screen-space blobs tied to points on the horse. */
interface Spot {
  local: THREE.Vector3;
  el: HTMLElement;
  dirt: number;
}

const ITEM_ICON: Record<WardrobeItem, string> = { tack: 'saddle', bow: 'bow', crown: 'crown', blanket: 'blanket', hat: 'partyhat' };

/**
 * Horse care mini-games for young players: Pet (stroke the horse), Brush (rub the mud off the
 * coat), Treats (drag a carrot or apple to the mouth) and Dress up (a wardrobe with the horse
 * slowly turning). Big targets, no way to fail; each game ends with praise. Works with mouse,
 * touch and keyboard. The farm pauses while you play, then everything carries on.
 */
export class CareGame {
  private layer: HTMLElement | null = null;
  private horse: Horse | null = null;
  private mode: Mode = 'pet';
  private progress: Record<GameMode, number> = { pet: 0, brush: 0, feed: 0 };
  private done: Record<GameMode, boolean> = { pet: false, brush: false, feed: false };
  private spots: Spot[] = [];
  private prevSpeed: 0 | 1 | 3 = 1;
  private down = false;
  private last: { x: number; y: number } | null = null;
  /** brush points gathered since the last frame (a few raycasts per frame at most) */
  private pending: { x: number; y: number; d: number }[] = [];
  private petAcc = 0;
  private drag: HTMLElement | null = null;
  private dragKind = '';
  private raf = 0;
  private v = new THREE.Vector3();
  private ray = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private hidden: THREE.Object3D[] = [];
  private coatMud: GltfHorse | null = null;
  private baseHeading = 0;
  private lastT = 0;
  private tintFor: WardrobeItem = 'bow';
  private fleckT = 0;
  private dist = CARE_DIST;

  constructor(private host: CareHost) {}

  get active(): boolean {
    return !!this.layer;
  }

  open(h: Horse, mode: 'pet' | 'dress' = 'pet'): void {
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
    this.baseHeading = h.heading;
    const rig = this.host.rig;
    rig.beginCloseUp(6.5);
    // on tall phone screens look a little lower so the horse sits above the bottom controls
    rig.lift = this.host.canvas.clientWidth < this.host.canvas.clientHeight * 0.8 ? 0.3 : 1.4;
    rig.follow = () => (this.horse ? { x: this.horse.x, z: this.horse.z } : null);
    // camera on the horse's left (local -X): for a stabled horse that is the open front side
    const yaw = h.heading - Math.PI / 2;
    rig.rotateTo(yaw);
    // narrow portrait screens (phones) need to step back to fit the whole horse
    const aspect = this.host.canvas.clientWidth / Math.max(1, this.host.canvas.clientHeight);
    // fit the horse (about 3.4 m nose to tail) across narrow portrait screens, using the camera's real field of view
    const hTan = Math.tan(THREE.MathUtils.degToRad(rig.camera.fov / 2)) * aspect;
    this.dist = Math.max(CARE_DIST * (aspect < 1 ? 0.8 : 1), 1.75 / hTan);
    rig.setZoom(this.dist, true);
    this.hideOccluders(h, yaw);
    this.host.setCareHorse(h.id);
    this.progress = { pet: 0, brush: 0, feed: 0 };
    this.done = { pet: false, brush: false, feed: false };
    this.buildUI();
    this.setMode(mode);
    window.addEventListener('keydown', this.onKey);
    this.lastT = performance.now();
    const loop = (): void => {
      this.raf = requestAnimationFrame(loop);
      this.frame();
    };
    this.raf = requestAnimationFrame(loop);
    // keyboard players start on the first mode button
    (this.layer?.querySelector('.care-mode.on') as HTMLElement | null)?.focus({ preventScroll: true });
  }

  close(): void {
    cancelAnimationFrame(this.raf);
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    this.coatMud?.clearMud();
    this.coatMud = null;
    if (this.horse) this.horse.heading = this.baseHeading;
    this.layer?.remove();
    this.layer = null;
    this.host.root().classList.remove('caring');
    const rig = this.host.rig;
    for (const o of this.hidden) o.visible = true;
    this.hidden = [];
    // back to the farm overview where the player was
    rig.endCloseUp();
    this.host.setCareHorse(0);
    this.host.setSpeed(this.prevSpeed || 1);
    this.horse = null;
  }

  /** Hide small decorations (lamps, benches...) standing between the close-up camera and the horse. */
  private hideOccluders(h: Horse, yaw: number): void {
    const flat = Math.cos(THREE.MathUtils.degToRad(30)) * this.dist;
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
    const W = S.wardrobe;
    const L = document.createElement('div');
    L.className = 'care-layer';
    const modeIcon = (m: Mode): string => (m === 'pet' ? ICONS.heart : m === 'brush' ? BRUSH : m === 'feed' ? ICONS.carrot : ICONS.hanger);
    const modeName = (m: Mode): string => (m === 'pet' ? C.pet : m === 'brush' ? C.brush : m === 'feed' ? C.feed : W.button);
    L.innerHTML = `
      <div class="care-top"><h2>${h.unicorn ? ICONS.unicorn : ICONS.heart}<span>${esc(C.title(h.name))}</span></h2>
        <button class="btn" data-c="speak" title="${S.speak.button}" aria-label="${S.speak.button}">${ICONS.sound}</button>
        ${knownTricks(h).length ? `<button class="btn gold" data-c="trick">${ICONS.sparkle}${S.tricks.careBtn}</button>` : ''}
        <button class="btn primary big" data-c="close">${C.done}</button></div>
      <div class="care-hint" role="status"></div>
      <div class="care-stage" tabindex="0" role="button" aria-label="${esc(h.name)}"></div>
      <div class="care-tray hidden">
        ${TREATS.map((t) => `<button class="treat ${h.favKnown && favouriteTreat(h) === t ? 'fav' : ''}" data-t="${t}" aria-label="${S.bond.treatName[t]}">${TREAT_ICON[t]()}${h.favKnown && favouriteTreat(h) === t ? `<i class="fav-heart">${ICONS.heart}</i>` : ''}</button>`).join('')}
      </div>
      <div class="wardrobe hidden"></div>
      <div class="care-modes">
        ${(['pet', 'brush', 'feed', 'dress'] as Mode[])
          .map(
            (m) =>
              `<button class="care-mode ${m === 'dress' ? 'dress' : ''}" data-m="${m}">${modeIcon(m)}<span>${modeName(m)}</span>${m === 'dress' ? '' : '<i class="meter"><b></b></i><em class="tick">✓</em>'}</button>`,
          )
          .join('')}
      </div>
      <div class="care-cursor hidden">${BRUSH}</div>`;
    this.host.root().appendChild(L);
    this.host.root().classList.add('caring');
    this.layer = L;
    L.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-c],[data-m],[data-w],[data-sw]');
      if (!t) return;
      if (t.dataset.c === 'close') this.close();
      else if (t.dataset.c === 'trick') {
        const list = knownTricks(h);
        this.host.ctx.bus.emit('trick', { id: h.id, trick: list[Math.floor(Math.random() * list.length)] });
        this.host.sfx('nicker', h.x, h.z);
        this.host.sparkle(h.x, 1.8, h.z, true);
      }
      else if (t.dataset.c === 'speak') speak(`${C.title(h.name)}. ${(L.querySelector('.care-hint') as HTMLElement).textContent}`);
      else if (t.dataset.m) this.setMode(t.dataset.m as Mode);
      else if (t.dataset.w) this.toggleItem(t.dataset.w as WardrobeItem);
      else if (t.dataset.sw) this.pickColour(t.dataset.sw);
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
    const prev = this.mode;
    this.mode = m;
    const L = this.layer!;
    const C = S.cuddle;
    L.querySelectorAll<HTMLElement>('.care-mode').forEach((b) => {
      b.classList.toggle('on', b.dataset.m === m);
      b.setAttribute('aria-pressed', String(b.dataset.m === m));
    });
    (L.querySelector('.care-hint') as HTMLElement).textContent = m === 'pet' ? C.petHint : m === 'brush' ? C.brushHint : m === 'feed' ? C.feedHint : S.wardrobe.hint;
    L.querySelector('.care-tray')!.classList.toggle('hidden', m !== 'feed');
    L.querySelector('.care-cursor')!.classList.toggle('hidden', m !== 'brush');
    L.querySelector('.wardrobe')!.classList.toggle('hidden', m !== 'dress');
    L.querySelectorAll('.treat').forEach((t) => t.classList.remove('used'));
    for (const s of this.spots) s.el.remove();
    this.spots = [];
    if (prev === 'dress' && m !== 'dress' && this.horse) this.horse.heading = this.baseHeading;
    if (m !== 'brush') this.coatMud?.clearMud();
    if (m === 'brush' && !this.done.brush) this.makeMud();
    if (m === 'dress') this.renderWardrobe();
    if ((window as unknown as { __readAloud?: boolean }).__readAloud) speak((L.querySelector('.care-hint') as HTMLElement).textContent ?? '');
  }

  /** Mud painted on the coat (authored horse), or screen-space blobs on the procedural one. */
  private makeMud(): void {
    const h = this.horse!;
    const rig = this.host.horseRig(h.id);
    this.coatMud = null;
    if (rig instanceof GltfHorse && rig.startMud(-1)) {
      this.coatMud = rig;
      return;
    }
    const pts = [
      [-0.36, 1.25, 0.35],
      [-0.38, 1.15, -0.15],
      [-0.36, 1.3, -0.55],
      [-0.3, 0.95, 0.2],
      [-0.32, 1.45, 0.05],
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

  // ---------------------------------------------------------------- wardrobe
  private renderWardrobe(): void {
    const L = this.layer;
    const h = this.horse;
    if (!L || !h) return;
    const ctx = this.host.ctx;
    const W = S.wardrobe;
    const tintItem = WARDROBE.find((d) => d.id === this.tintFor);
    const current = this.tintFor === 'bow' ? h.outfit?.bow : h.outfit?.blanket;
    const showSwatches = !!tintItem?.tint && isWearing(h.outfit, this.tintFor);
    L.querySelector('.wardrobe')!.innerHTML = `
      <div class="wr-items">${WARDROBE.map((d) => {
        const open = isUnlocked(ctx, d.id);
        const on = isWearing(h.outfit, d.id);
        return `<button class="wr-item ${on ? 'on' : ''} ${open ? '' : 'locked'}" data-w="${d.id}" aria-pressed="${on}" ${open ? '' : 'disabled'}>
          ${ICONS[ITEM_ICON[d.id]]}<span>${W.items[d.id]}</span>${open ? `<em class="tick">✓</em>` : `<small>${ICONS.lock}${lockText(d.id)}</small>`}</button>`;
      }).join('')}</div>
      ${
        showSwatches
          ? `<div class="wr-colours"><b>${W.colour}</b><div class="swatches">${SWATCHES.map(
              (c, i) => `<button class="wr-swatch ${current === c ? 'on' : ''}" data-sw="${c}" style="--c:${c}" aria-label="${SWATCH_NAMES[i]}" title="${SWATCH_NAMES[i]}"></button>`,
            ).join('')}</div></div>`
          : ''
      }
      <p class="wr-tip">${W.showTip}</p>`;
  }

  private toggleItem(id: WardrobeItem): void {
    const h = this.horse;
    if (!h || !isUnlocked(this.host.ctx, id)) return;
    const on = !isWearing(h.outfit, id);
    // the saddle and the blanket sit in the same place: one replaces the other
    if (on && id === 'tack' && h.outfit?.blanket) dressHorse(this.host.ctx, h, 'blanket', false);
    if (on && id === 'blanket' && h.outfit?.tack) dressHorse(this.host.ctx, h, 'tack', false);
    dressHorse(this.host.ctx, h, id, on);
    if (WARDROBE.find((d) => d.id === id)?.tint) this.tintFor = id;
    this.host.sfx(on ? 'star' : 'snort', h.x, h.z);
    if (on) {
      this.host.sparkle(h.x, 1.7, h.z);
      const c = this.screenOf(new THREE.Vector3(0, 1.6, 0.3));
      if (c) this.floatText(S.wardrobe.lovely(h.name), c.x, c.y - 40);
    }
    this.renderWardrobe();
    (this.layer?.querySelector(`[data-w="${id}"]`) as HTMLElement | null)?.focus({ preventScroll: true });
  }

  private pickColour(c: string): void {
    const h = this.horse;
    if (!h) return;
    dressHorse(this.host.ctx, h, this.tintFor, true, c);
    this.host.sparkle(h.x, 1.5, h.z);
    this.renderWardrobe();
    (this.layer?.querySelector(`[data-sw="${c}"]`) as HTMLElement | null)?.focus({ preventScroll: true });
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
    const dx = e.clientX - this.last.x;
    const d = Math.hypot(dx, e.clientY - this.last.y);
    this.last = { x: e.clientX, y: e.clientY };
    if (this.mode === 'pet') this.pet(e.clientX, e.clientY, d);
    else if (this.mode === 'brush') {
      // raycasting the skinned coat is limited to a few points per frame
      const last = this.pending[this.pending.length - 1];
      if (last && this.pending.length >= 3) {
        last.x = e.clientX;
        last.y = e.clientY;
        last.d += d;
      } else this.pending.push({ x: e.clientX, y: e.clientY, d });
    } else if (this.mode === 'dress') this.spin(dx);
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

  /** Keyboard: Esc closes; Enter / Space on the horse pets, brushes or spins; Enter on a treat feeds. */
  private onKey = (e: KeyboardEvent): void => {
    if (!this.layer) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.close();
      return;
    }
    const target = e.target as HTMLElement;
    if (e.key !== 'Enter' && e.key !== ' ') return;
    if (target.classList.contains('treat')) {
      e.preventDefault();
      if (target.classList.contains('used') || this.done.feed) return;
      this.dragKind = target.dataset.t ?? 'carrot';
      target.classList.add('used');
      this.feed();
      return;
    }
    if (!target.classList.contains('care-stage')) return;
    e.preventDefault();
    const c = this.screenOf(new THREE.Vector3(0, 1.2, 0));
    if (!c) return;
    if (this.mode === 'pet') {
      this.petAcc = 60;
      this.pet(c.x + (Math.random() - 0.5) * 60, c.y + (Math.random() - 0.5) * 30, 280);
    } else if (this.mode === 'brush') this.brushKey();
    else if (this.mode === 'dress') this.spin(90);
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
    // the same amount of stroking on any screen size: about nine horse-lengths of strokes
    this.progress.pet = Math.min(1, this.progress.pet + d / Math.max(300, this.pxPerMetre() * 9));
    if (Math.floor(before * 3) !== Math.floor(this.progress.pet * 3)) this.host.sfx('snort', this.horse!.x, this.horse!.z);
    if (this.progress.pet >= 1) this.complete('pet');
  }

  /** Brush along the pointer: erase mud where the ray meets the coat. */
  private brushAt(x: number, y: number, d: number): void {
    if (this.done.brush) return;
    if (!this.coatMud) {
      this.brushSpots(x, y, d);
      return;
    }
    const r = this.host.canvas.getBoundingClientRect();
    this.ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.host.rig.camera);
    const hit = this.coatMud.brushMud(this.ray, Math.min(0.8, d / 70));
    if (hit) this.afterBrush(hit);
  }

  /** Keyboard brushing: scrub the muddiest spot that is left. */
  private brushKey(): void {
    if (this.done.brush) return;
    const h = this.horse!;
    if (!this.coatMud) {
      const s = this.spots.find((p) => p.dirt > 0);
      const p = s && this.screenOf(s.local);
      if (p) this.brushSpots(p.x, p.y, 140);
      return;
    }
    const p = this.coatMud.brushMost(1);
    this.afterBrush(p ?? new THREE.Vector3(h.x, 1.2, h.z));
  }

  private afterBrush(hit: THREE.Vector3): void {
    const h = this.horse!;
    const now = performance.now();
    if (now - this.fleckT > 70) {
      this.fleckT = now;
      this.host.flecks(hit.x, hit.y, hit.z);
    }
    const before = this.progress.brush;
    this.progress.brush = Math.min(1, (1 - this.coatMud!.mudLeft()) / 0.88);
    if (Math.floor(before * 4) !== Math.floor(this.progress.brush * 4)) this.host.sfx('wash', h.x, h.z);
    if (this.progress.brush >= 1) {
      this.coatMud!.clearMud();
      const p = this.screenOf(new THREE.Vector3(-0.3, 1.3, 0));
      if (p) this.floatIcon(ICONS.sparkle, p.x, p.y);
      this.complete('brush');
    }
  }

  private brushSpots(x: number, y: number, d: number): void {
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

  /** Dress-up turntable: drag (or Enter) turns the horse. */
  private spin(amount: number): void {
    if (!this.horse) return;
    this.horse.heading += amount * 0.008;
  }

  private feed(): void {
    const h = this.horse!;
    const m = this.screenOf(new THREE.Vector3(0, 1.62, 1.05));
    this.host.sfx('chew', h.x, h.z);
    this.host.munch(h.id, this.dragKind);
    const kind = (TREATS as string[]).includes(this.dragKind) ? (this.dragKind as Treat) : 'carrot';
    const res = careHorse(this.host.ctx, h.id, 'treat', kind);
    if (m) {
      this.floatText(res.loved ? S.bond.loves(h.name, kind) : S.cuddle.yum, m.x, m.y - 30);
      this.floatIcon(res.loved ? ICONS.heart : TREAT_ICON[kind](), m.x + 20, m.y);
      if (res.loved) this.floatIcon(ICONS.heart, m.x - 24, m.y - 8);
    }
    if (res.loved) this.host.sfx('heart_pop', h.x, h.z);
    if (res.discovered) {
      // first time: tell the kid, and mark the favourite in the tray from now on
      this.host.ctx.bus.emit('toast', { text: S.bond.loves(h.name, kind), kind: 'good' });
      if ((window as unknown as { __readAloud?: boolean }).__readAloud) speak(S.bond.loves(h.name, kind));
      const b = this.layer?.querySelector<HTMLElement>(`.treat[data-t="${kind}"]`);
      if (b && !b.classList.contains('fav')) {
        b.classList.add('fav');
        b.insertAdjacentHTML('beforeend', `<i class="fav-heart">${ICONS.heart}</i>`);
      }
    }
    this.progress.feed = Math.min(1, this.progress.feed + 1 / 3);
    if (this.progress.feed >= 0.99) setTimeout(() => this.complete('feed'), 900);
  }

  private complete(m: GameMode): void {
    if (this.done[m] || !this.horse) return;
    this.done[m] = true;
    this.progress[m] = 1;
    const h = this.horse;
    if (m !== 'feed') careHorse(this.host.ctx, h.id, m === 'pet' ? 'pet' : 'brush');
    this.host.sfx(m === 'feed' ? 'snort' : 'star', h.x, h.z);
    this.host.sparkle(h.x, 1.6, h.z, true);
    const praise = m === 'brush' ? S.cuddle.shiny : S.cuddle.praise[Math.floor(Math.random() * S.cuddle.praise.length)];
    const big = document.createElement('div');
    big.className = 'care-praise';
    big.setAttribute('role', 'status');
    big.innerHTML = `<div class="sticker-mini">${m === 'pet' ? ICONS.heart : m === 'brush' ? ICONS.sparkle : ICONS.carrot}</div><b>${praise}</b><span>${esc(S.cuddle.loves(h.name))}</span>`;
    this.layer?.appendChild(big);
    setTimeout(() => big.remove(), 2600);
    this.host.confetti();
    if ((window as unknown as { __readAloud?: boolean }).__readAloud) speak(`${praise} ${S.cuddle.loves(h.name)}`);
  }

  // ---------------------------------------------------------------- per frame
  private frame(): void {
    if (!this.layer || !this.horse) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastT) / 1000);
    this.lastT = now;
    for (const p of this.pending) this.brushAt(p.x, p.y, p.d);
    this.pending = [];
    // slow turntable in the wardrobe (paused while the player drags it)
    if (this.mode === 'dress' && !this.down) this.horse.heading += dt * (this.host.calm() ? 0.12 : 0.45);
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
      if (m === 'dress') return;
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

const BRUSH = `<svg class="ico" width="30" height="30" viewBox="0 0 32 32" stroke="#4a2f1d" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="9" width="22" height="9" rx="4" fill="#c98a4b"/><path d="M7 18v6M10 18v7M13 18v6M16 18v7M19 18v6M22 18v7M25 18v6" stroke="#5a3a22" stroke-width="2"/><ellipse cx="16" cy="12" rx="6" ry="1.6" fill="#e3b277" stroke="none"/></svg>`;
const APPLE = `<svg class="ico" width="30" height="30" viewBox="0 0 32 32" stroke="#4a2f1d" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M16 9c-4-3-11-1-11 7 0 6 4 12 8 12 2 0 2-1 3-1s1 1 3 1c4 0 8-6 8-12 0-8-7-10-11-7z" fill="#ff5c5c"/><path d="M16 9c0-3 1-5 3-6" fill="none"/><path d="M17 6c2-2 5-2 6 0-2 2-4 2-6 0z" fill="#6cc04a"/><ellipse cx="11" cy="14" rx="2" ry="3" fill="#fff" opacity=".5" stroke="none"/></svg>`;

const TREAT_ICON: Record<Treat, () => string> = { carrot: () => ICONS.carrot, apple: () => APPLE, sugar: () => ICONS.sugar };
