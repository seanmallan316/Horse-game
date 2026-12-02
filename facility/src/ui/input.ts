import * as THREE from 'three';
import { PATH_COST, TILE } from '../core/constants';
import type { Ctx } from '../core/context';
import { commitPathBatch, demolishAt, fmtMoney, placePath, placeStructure, checkConnectivity } from '../core/actions';
import type { Rot, StructureKind, ToolId } from '../core/types';
import { entranceCellFor, footprintSize, gridToWorld, inBounds, worldToGrid, type Cell } from '../grid/grid';
import type { CameraRig } from '../render/camera';
import { buildStructureMesh, placeObject } from '../render/structureView';
import { DEFS } from '../structures/defs';
import { applyGhost, ghostInvalid, ghostValid } from '../structures/materials';
import { S } from './strings';

export interface InputHost {
  ctx: Ctx;
  rig: CameraRig;
  scene: THREE.Scene;
  canvas: HTMLCanvasElement;
  gridOverlay: THREE.Object3D;
  pickHorse(ray: THREE.Raycaster): number;
  /** closest horse within `px` screen pixels of a tap, or 0 */
  horseNear(x: number, y: number, px: number): number;
  /** finger / mouse held still: show info about what is there */
  /** held still on something; return true to keep getting called while held (petting) */
  longPress(ray: THREE.Raycaster, x: number, y: number, repeat: number): boolean | void;
  selectHorse(id: number): void;
  tapHorse(id: number): void;
  structureGroup(id: number): THREE.Object3D | undefined;
  onToolChanged(t: ToolId): void;
  onHint(html: string | null): void;
  togglePause(): void;
  setSpeed(s: 0 | 1 | 3): void;
  onUserGesture(): void;
  blip(kind: 'build' | 'cash' | 'error' | 'click'): void;
}

const isBuildTool = (t: ToolId): t is StructureKind => t in DEFS;
const TALL: Partial<Record<StructureKind, number>> = { stable: 6, breeding: 6, feedbarn: 6, washbay: 3.6, dressage: 7.5 };

/** Pointer/keyboard handling: camera control + build tools with ghost previews. */
export class InputController {
  tool: ToolId = 'select';
  rot: Rot = 0;
  private ray = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private hover: Cell | null = null;
  private keys = new Set<string>();
  private ghost: THREE.Group | null = null;
  private ghostKind: StructureKind | null = null;
  private ghostValidState: boolean | null = null;
  private tileGhost: THREE.Mesh;
  private entranceMarker: THREE.Group;
  private demolishBox: THREE.Mesh;
  private dragging: 'pan' | 'paint' | null = null;
  private lastPointer = { x: 0, y: 0 };
  private downPos = { x: 0, y: 0 };
  private moved = false;
  private paintCount = 0;
  private lastPaint: Cell | null = null;
  private pointers = new Map<number, { x: number; y: number }>();
  private pinchDist = 0;
  private pinchAngle = 0;
  private longTimer = 0;
  private slipped = false;

  constructor(private host: InputHost) {
    const tg = new THREE.PlaneGeometry(TILE * 0.96, TILE * 0.96).rotateX(-Math.PI / 2);
    this.tileGhost = new THREE.Mesh(tg, ghostValid);
    this.tileGhost.renderOrder = 5;
    this.tileGhost.visible = false;
    host.scene.add(this.tileGhost);

    this.entranceMarker = new THREE.Group();
    const arrow = new THREE.Shape();
    arrow.moveTo(-0.35, 0.6);
    arrow.lineTo(0.35, 0.6);
    arrow.lineTo(0.35, -0.1);
    arrow.lineTo(0.7, -0.1);
    arrow.lineTo(0, -0.8);
    arrow.lineTo(-0.7, -0.1);
    arrow.lineTo(-0.35, -0.1);
    arrow.closePath();
    const am = new THREE.Mesh(
      new THREE.ShapeGeometry(arrow).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#e3c178', transparent: true, opacity: 0.95, depthWrite: false }),
    );
    am.renderOrder = 6;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.85, 0.98, 4, 1, Math.PI / 4).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#e3c178', transparent: true, opacity: 0.8, depthWrite: false }),
    );
    ring.renderOrder = 6;
    this.entranceMarker.add(am, ring);
    this.entranceMarker.position.y = 0.12;
    this.entranceMarker.visible = false;
    host.scene.add(this.entranceMarker);

    this.demolishBox = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), ghostInvalid);
    this.demolishBox.visible = false;
    this.demolishBox.renderOrder = 5;
    host.scene.add(this.demolishBox);

    const c = host.canvas;
    c.addEventListener('pointerdown', (e) => this.onDown(e));
    window.addEventListener('pointermove', (e) => this.onMove(e));
    window.addEventListener('pointerup', (e) => this.onUp(e));
    window.addEventListener('pointercancel', (e) => this.onUp(e));
    c.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', (e) => this.onKey(e, true));
    window.addEventListener('keyup', (e) => this.onKey(e, false));
    window.addEventListener('blur', () => this.keys.clear());
  }

  setTool(t: ToolId): void {
    this.tool = t;
    this.host.gridOverlay.visible = t !== 'select';
    if (this.ghost) {
      this.host.scene.remove(this.ghost);
      this.ghost = null;
      this.ghostKind = null;
    }
    this.tileGhost.visible = false;
    this.entranceMarker.visible = false;
    this.demolishBox.visible = false;
    this.host.onToolChanged(t);
    this.refreshPreview();
  }

  // ------------------------------------------------------------------ pointer
  private toNdc(x: number, y: number): void {
    const r = this.host.canvas.getBoundingClientRect();
    this.ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.host.rig.camera);
  }

  private groundCell(x: number, y: number): Cell | null {
    this.toNdc(x, y);
    const p = new THREE.Vector3();
    if (!this.ray.ray.intersectPlane(this.plane, p)) return null;
    return worldToGrid(p.x, p.z);
  }

  /** For multi-tile footprints, anchor so the cursor sits at the footprint centre. */
  private anchorFor(kind: StructureKind, c: Cell): Cell {
    const { W, D } = footprintSize(kind, this.rot);
    return { gx: c.gx - Math.floor((W - 1) / 2), gz: c.gz - Math.floor((D - 1) / 2) };
  }

  private onDown(e: PointerEvent): void {
    this.host.onUserGesture();
    // while riding the camera follows the horse: no dragging the view around
    if (document.querySelector('.ui-layer.riding')) return;
    try {
      this.host.canvas.setPointerCapture?.(e.pointerId);
    } catch {
      // some synthetic / already-released pointers can't be captured; dragging still works via window events
    }
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.lastPointer = { x: e.clientX, y: e.clientY };
    this.downPos = { x: e.clientX, y: e.clientY };
    this.moved = false;
    window.clearTimeout(this.longTimer);
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      this.pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
      this.pinchAngle = Math.atan2(b.y - a.y, b.x - a.x);
      this.dragging = 'pan';
      this.moved = true;
      return;
    }
    // long-press (finger or mouse held still) = show info about what is under it
    if (this.tool === 'select' && e.button === 0) {
      const x = e.clientX;
      const y = e.clientY;
      this.slipped = false;
      let n = 0;
      const fire = (): void => {
        if (this.slipped || this.pointers.size !== 1) return;
        this.moved = true; // the release is not a tap any more
        this.toNdc(x, y);
        // keep petting while the finger stays on the horse
        if (this.host.longPress(this.ray, x, y, n++) === true) this.longTimer = window.setTimeout(fire, 650);
      };
      this.longTimer = window.setTimeout(() => {
        if (this.moved) return;
        fire();
      }, 450);
    }
    const panButton = e.button === 1 || e.button === 2;
    if (panButton || (e.button === 0 && this.tool === 'select')) {
      this.dragging = 'pan';
      return;
    }
    if (e.button !== 0) return;
    if (this.tool === 'path' || this.tool === 'demolish') {
      this.dragging = 'paint';
      this.paintCount = 0;
      this.lastPaint = null;
      this.paintAt(e.clientX, e.clientY);
    }
  }

  private onMove(e: PointerEvent): void {
    const prev = this.pointers.get(e.pointerId);
    if (prev) this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 2 && prev) {
      const [a, b] = [...this.pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (this.pinchDist > 0) this.host.rig.zoom(this.pinchDist / d);
      this.pinchDist = d;
      // two-finger twist turns the view
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      let da = ang - this.pinchAngle;
      da = Math.atan2(Math.sin(da), Math.cos(da));
      if (Math.abs(da) < 0.5) this.host.rig.rotateBy(-da);
      this.pinchAngle = ang;
      const h = this.host.canvas.clientHeight || 1;
      this.host.rig.panScreen((e.clientX - prev.x) / h / 2, (e.clientY - prev.y) / h / 2);
      return;
    }
    // fingers wobble: allow a little more slop on touch before a tap becomes a drag
    if (Math.hypot(e.clientX - this.downPos.x, e.clientY - this.downPos.y) > (e.pointerType === 'touch' ? 12 : 5)) {
      this.moved = true;
      this.slipped = true;
      window.clearTimeout(this.longTimer);
    }
    if (this.dragging === 'pan' && prev) {
      const h = this.host.canvas.clientHeight || 1;
      this.host.rig.panScreen((e.clientX - this.lastPointer.x) / h, (e.clientY - this.lastPointer.y) / h);
    } else if (this.dragging === 'paint') {
      this.paintAt(e.clientX, e.clientY);
    }
    this.lastPointer = { x: e.clientX, y: e.clientY };
    if (e.target === this.host.canvas || this.dragging) {
      this.hover = this.groundCell(e.clientX, e.clientY);
      this.refreshPreview();
    }
  }

  private onUp(e: PointerEvent): void {
    const had = this.pointers.delete(e.pointerId);
    window.clearTimeout(this.longTimer);
    if (!had) return;
    if (this.pointers.size > 0) return;
    const wasDragging = this.dragging;
    this.dragging = null;
    this.pinchDist = 0;
    if (wasDragging === 'paint') {
      if (this.tool === 'path') {
        commitPathBatch(this.host.ctx, this.paintCount);
        if (this.paintCount) this.host.blip('build');
      } else {
        if (this.paintCount) {
          checkConnectivity(this.host.ctx);
          this.host.blip('build');
        }
      }
      return;
    }
    if (e.button !== 0 || this.moved) return;
    if (this.tool === 'select') {
      this.toNdc(e.clientX, e.clientY);
      // generous hit area: a near miss still picks the closest horse
      this.host.tapHorse(this.host.pickHorse(this.ray) || this.host.horseNear(e.clientX, e.clientY, e.pointerType === 'touch' ? 56 : 30));
      return;
    }
    if (isBuildTool(this.tool)) {
      const c = this.groundCell(e.clientX, e.clientY);
      if (!c) return;
      const a = this.anchorFor(this.tool, c);
      if (placeStructure(this.host.ctx, this.tool, a.gx, a.gz, this.rot)) this.host.blip('build');
      else this.host.blip('error');
      this.ghostValidState = null;
      this.refreshPreview();
    }
  }

  private paintAt(x: number, y: number): void {
    const c = this.groundCell(x, y);
    if (!c) return;
    // fill gaps between successive pointer samples (Bresenham on the grid)
    const cells: Cell[] = [];
    const first = !this.lastPaint;
    if (this.lastPaint) {
      let x0 = this.lastPaint.gx;
      let z0 = this.lastPaint.gz;
      const dx = Math.abs(c.gx - x0);
      const dz = Math.abs(c.gz - z0);
      const sx = x0 < c.gx ? 1 : -1;
      const sz = z0 < c.gz ? 1 : -1;
      let err = dx - dz;
      // 4-connected stepping so painted paths always connect
      while (x0 !== c.gx || z0 !== c.gz) {
        if (x0 === c.gx) z0 += sz;
        else if (z0 === c.gz) x0 += sx;
        else if (2 * err > -dz) {
          err -= dz;
          x0 += sx;
        } else {
          err += dx;
          z0 += sz;
        }
        cells.push({ gx: x0, gz: z0 });
      }
    } else cells.push(c);
    this.lastPaint = c;
    for (const cell of cells) {
      if (!inBounds(cell.gx, cell.gz)) continue;
      if (this.tool === 'path') {
        if (placePath(this.host.ctx, cell.gx, cell.gz, this.paintCount > 0)) this.paintCount++;
      } else if (this.tool === 'demolish') {
        // dragging only removes paths; a click (first cell) may remove a building
        const isPath = this.host.ctx.grid.isPath(cell.gx, cell.gz);
        if (isPath || first) {
          if (demolishAt(this.host.ctx, cell.gx, cell.gz, true)) this.paintCount++;
        }
      }
    }
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    this.host.onUserGesture();
    this.host.rig.zoom(Math.exp(Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY), 120) * 0.0016));
  }

  private onKey(e: KeyboardEvent, down: boolean): void {
    const el = e.target as HTMLElement;
    const tag = el?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    // Space / Enter on a focused button presses that button, nothing else
    if ((e.key === ' ' || e.key === 'Enter') && (tag === 'BUTTON' || tag === 'SELECT' || el?.getAttribute?.('role') === 'button')) return;
    const k = e.key.toLowerCase();
    if (!down) {
      this.keys.delete(k);
      return;
    }
    // the care / dress-up screen and ride mode have their own keys
    if (document.querySelector('.ui-layer.caring, .ui-layer.riding')) return;
    this.keys.add(k);
    this.host.onUserGesture();
    switch (k) {
      case 'q':
        this.host.rig.rotate(-1);
        break;
      case 'e':
        this.host.rig.rotate(1);
        break;
      case 'r':
        this.rot = ((this.rot + 1) % 4) as Rot;
        this.ghostValidState = null;
        if (this.ghost) {
          this.host.scene.remove(this.ghost);
          this.ghost = null;
          this.ghostKind = null;
        }
        this.refreshPreview();
        break;
      case ' ':
        e.preventDefault();
        this.host.togglePause();
        break;
      case '1':
        this.host.setSpeed(1);
        break;
      case '2':
      case '3':
        this.host.setSpeed(3);
        break;
      case 'escape':
        this.setTool('select');
        break;
      case 'b':
        this.setTool('stable');
        break;
      case 'n':
        this.setTool('arena');
        break;
      case 'p':
        this.setTool('path');
        break;
      case 'x':
        this.setTool('demolish');
        break;
    }
  }

  // ------------------------------------------------------------------ preview
  private refreshPreview(): void {
    const ctx = this.host.ctx;
    const c = this.hover;
    this.tileGhost.visible = false;
    this.entranceMarker.visible = false;
    this.demolishBox.visible = false;
    if (this.ghost) this.ghost.visible = false;
    if (!c || this.tool === 'select') {
      this.host.onHint(null);
      return;
    }

    if (isBuildTool(this.tool)) {
      const kind = this.tool;
      const a = this.anchorFor(kind, c);
      const blocker = ctx.grid.placementBlocker(kind, a.gx, a.gz, this.rot);
      const afford = ctx.state.funds >= DEFS[kind].cost;
      const locked = !!DEFS[kind].minRating && ctx.state.rating < DEFS[kind].minRating!;
      const valid = !blocker && afford && !locked;
      if (!this.ghost || this.ghostKind !== kind || this.ghostValidState !== valid) {
        if (this.ghost) this.host.scene.remove(this.ghost);
        this.ghost = buildStructureMesh(kind).group;
        applyGhost(this.ghost, valid ? ghostValid : ghostInvalid);
        this.ghost.traverse((o) => (o.renderOrder = 5));
        this.ghostKind = kind;
        this.ghostValidState = valid;
        this.host.scene.add(this.ghost);
      }
      this.ghost.visible = true;
      placeObject(this.ghost, { kind, gx: a.gx, gz: a.gz, rot: this.rot });
      this.ghost.position.y = 0.02;
      const e = entranceCellFor(kind, a.gx, a.gz, this.rot);
      const ew = gridToWorld(e.gx, e.gz);
      this.entranceMarker.visible = !DEFS[kind].decor;
      this.entranceMarker.position.set(ew.x, 0.12, ew.z);
      // arrow points toward the building (local -Z rotated)
      this.entranceMarker.rotation.y = (this.rot * Math.PI) / 2 + Math.PI;
      const { W, D } = footprintSize(kind, this.rot);
      const why = blocker ?? (locked ? S.hints.needStars(DEFS[kind].minRating ?? 0) : !afford ? S.hints.needMoney(fmtMoney(DEFS[kind].cost)) : null);
      this.host.onHint(
        S.hints.buildInfo(DEFS[kind].name, W, D, fmtMoney(DEFS[kind].cost), fmtMoney(DEFS[kind].upkeep)) + (why ? ` · <span class="hint-bad">${why}</span>` : ''),
      );
      return;
    }

    if (this.tool === 'path') {
      const w = gridToWorld(c.gx, c.gz);
      const ok =
        inBounds(c.gx, c.gz) &&
        !ctx.grid.isPath(c.gx, c.gz) &&
        ctx.grid.structureAt(c.gx, c.gz) === 0 &&
        ctx.state.funds >= PATH_COST;
      this.tileGhost.material = ok ? ghostValid : ghostInvalid;
      this.tileGhost.position.set(w.x, 0.07, w.z);
      this.tileGhost.visible = inBounds(c.gx, c.gz);
      this.host.onHint(null);
      return;
    }

    if (this.tool === 'demolish') {
      if (!inBounds(c.gx, c.gz)) return;
      const sid = ctx.grid.structureAt(c.gx, c.gz);
      if (sid) {
        const s = ctx.state.structures.find((x) => x.id === sid);
        if (s) {
          const { W, D } = footprintSize(s.kind, s.rot);
          const g = gridToWorld(s.gx, s.gz);
          this.demolishBox.scale.set(W * TILE + 0.3, TALL[s.kind] ?? 1.8, D * TILE + 0.3);
          this.demolishBox.position.set(g.x + ((W - 1) * TILE) / 2, this.demolishBox.scale.y / 2, g.z + ((D - 1) * TILE) / 2);
          this.demolishBox.visible = true;
          this.host.onHint(S.hints.removeInfo(DEFS[s.kind].name, fmtMoney(DEFS[s.kind].cost / 2)));
        }
      } else if (ctx.grid.isPath(c.gx, c.gz)) {
        const w = gridToWorld(c.gx, c.gz);
        this.tileGhost.material = ghostInvalid;
        this.tileGhost.position.set(w.x, 0.07, w.z);
        this.tileGhost.visible = true;
        this.host.onHint(null);
      }
    }
  }

  /** Per-frame: keyboard panning. */
  update(dt: number): void {
    let r = 0;
    let f = 0;
    if (this.keys.has('w') || this.keys.has('arrowup')) f += 1;
    if (this.keys.has('s') || this.keys.has('arrowdown')) f -= 1;
    if (this.keys.has('d') || this.keys.has('arrowright')) r += 1;
    if (this.keys.has('a') || this.keys.has('arrowleft')) r -= 1;
    if (r || f) {
      const sp = this.host.rig.distance * 0.9 * dt;
      this.host.rig.panWorld(r * sp, f * sp);
    }
    // refresh validity colour as funds change
    if (isBuildTool(this.tool)) {
      const valid = this.ghostValidState;
      if (this.hover && valid !== null) {
        const a = this.anchorFor(this.tool, this.hover);
        const v = !this.host.ctx.grid.placementBlocker(this.tool, a.gx, a.gz, this.rot) && this.host.ctx.state.funds >= DEFS[this.tool].cost;
        if (v !== valid) this.refreshPreview();
      }
    }
  }

  /** Programmatic helpers (used by automated tests / tutorials). */
  hoverCell(c: Cell): void {
    this.hover = c;
    this.refreshPreview();
  }
}
