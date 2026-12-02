import * as THREE from 'three';
import type { Ctx } from '../core/context';
import type { Structure } from '../core/types';
import { cellOf, footprintCenter, gridToWorld, localToWorld, rotY } from '../grid/grid';
import { createArena } from '../structures/arena';
import { createPathTile } from '../structures/path';
import { createBreedingBarn, createStable, type StableMesh } from '../structures/stable';
import { createFeedBarn } from '../structures/feedbarn';
import { createWashBay } from '../structures/washbay';
import { createJumpingCourse, jumpPlacements } from '../structures/jumping';
import { createDressageArena } from '../structures/dressage';
import { registerStructureMaterials, setCanopyOpacity, setRoofOpacity, unregisterStructureMaterials } from '../structures/materials';
import { assets } from '../assets/assets';
import { createDecor } from '../structures/decor';
import { mergeStructure } from './mergeStatic';
import { createPaddock } from '../structures/paddock';
import { createFriendHome } from '../structures/friends';
import { applyPaint } from '../structures/paint';
import { mergeByColour } from './colorMerge';
import { DecorInstancer } from './decorInstancer';
import { DEFS, stallLayout } from '../structures/defs';
import type { DecorKind } from '../core/types';

interface StructView {
  structure: Structure;
  group: THREE.Group;
  doors: THREE.Object3D[];
  doorAngles: number[];
  roofParts: THREE.Object3D[];
  canopy: THREE.Group | null;
  straws: THREE.Mesh[];
  strawClean: number[];
  lamps: THREE.Object3D[];
}

/** Authored GLB model (if the manifest provides one), wired up by node-name conventions. */
function fromGlb(kind: Structure['kind']): StableMesh | null {
  const model = assets.structure(kind);
  if (!model) return null;
  const group = new THREE.Group();
  group.name = `${kind}-glb`;
  model.position.y += 0.025; // clear of the terrain so large ground planes don't z-fight
  group.add(model);
  const roofParts: THREE.Object3D[] = [];
  const doors: THREE.Object3D[] = [];
  const straws: THREE.Mesh[] = [];
  const lamps: THREE.Object3D[] = [];
  model.traverse((o) => {
    const n = o.name.toLowerCase();
    const num = parseInt(n.replace(/^\D+/, ''), 10);
    if (n.startsWith('roof')) roofParts.push(o);
    else if (/^door_?\d+/.test(n)) doors[num] = o;
    else if (/^straw_?\d+/.test(n) && (o as THREE.Mesh).isMesh) straws[num] = o as THREE.Mesh;
    if (n.startsWith('lamp')) lamps.push(o);
  });
  for (const d of doors) if (d) d.userData.baseRotY = d.rotation.y;
  if (kind === 'jumping') {
    // let the live terrain grass (wetness, lushness, mowing stripes) show through the course
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && !Array.isArray(m.material) && /^grass/i.test(m.material.name)) m.visible = false;
    });
    // the course model is ground + rope + hut; fences are separate props on the jump track
    const vert = assets.prop('jump_vertical');
    const oxer = assets.prop('jump_oxer') ?? vert;
    for (const j of jumpPlacements()) {
      const src = j.oxer ? oxer : vert;
      if (!src) continue;
      const c = src.clone(true);
      c.position.set(j.x, 0.02, j.z);
      c.rotation.y = j.ry;
      group.add(c);
    }
  }
  return { group, doors: doors.filter(Boolean), roof: null, roofParts, straws: straws.filter(Boolean), lamps };
}

function collectLamps(root: THREE.Object3D): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  root.traverse((o) => {
    if (o.name.toLowerCase().startsWith('lamp')) out.push(o);
  });
  return out;
}

/** Factory dispatch: authored GLB first, else one procedural module per structure kind. */
export function buildStructureMesh(kind: Structure['kind']): StableMesh {
  if (DEFS[kind].decor) return createDecor(kind as DecorKind);
  const glb = fromGlb(kind);
  if (glb) return glb;
  switch (kind) {
    case 'stable':
      return createStable();
    case 'breeding':
      return createBreedingBarn();
    case 'feedbarn':
      return createFeedBarn();
    case 'washbay':
      return createWashBay();
    case 'jumping':
      return createJumpingCourse();
    case 'dressage':
      return createDressageArena();
    case 'paddock':
      return createPaddock();
    case 'coop':
    case 'goatpen':
    case 'hutch':
    case 'duckpond':
      return createFriendHome(kind);
    default:
      return { group: createArena(), doors: [], roof: null };
  }
}

export function placeObject(obj: THREE.Object3D, s: Pick<Structure, 'kind' | 'gx' | 'gz' | 'rot'>): void {
  const c = footprintCenter(s.kind, s.gx, s.gz, s.rot);
  obj.position.set(c.x, 0, c.z);
  obj.rotation.y = rotY(s.rot);
}

/** parts that keep their own material: lamps, glass, water, wet ground, and paintable walls / roofs */
const KEEP_NAMES = /^(lamp|glass|water|sand|grass|stone|tile|turf|dirt|gravel|barn_red|wall|lav|sky|butter|roof)/i;

const STRAW_CLEAN = new THREE.Color('#f0d68e');
const STRAW_DIRTY = new THREE.Color('#8f7347');

/** Keeps structure and path meshes in sync with GameState. Read-only w.r.t. state. */
export class StructureView {
  readonly root = new THREE.Group();
  private views = new Map<number, StructView>();
  private paths = new Map<number, { mesh: THREE.Mesh; mask: number }>();
  private pathRoot = new THREE.Group();
  private roofOpacity = 1;
  private roofShadows: boolean | null = null;
  private decorInst = new DecorInstancer();
  private decorDirty = true;
  private decorItems: { id: number; kind: DecorKind; group: THREE.Object3D }[] = [];
  private canopyOpacity = 1;
  private canopyShadows: boolean | null = null;

  constructor(private ctx: Ctx) {
    this.root.add(this.pathRoot);
    this.root.add(this.decorInst.group);
    ctx.bus.on('paintChanged', (id) => {
      const v = this.views.get(id);
      if (v) applyPaint(v.group, v.structure.paint);
    });
    this.pathRoot.userData.noSnow = true;
    ctx.bus.on('structuresChanged', () => this.syncStructures());
    ctx.bus.on('pathsChanged', () => this.syncPaths());
    this.syncStructures();
    this.syncPaths();
  }

  syncStructures(): void {
    const alive = new Set<number>();
    for (const s of this.ctx.state.structures) {
      alive.add(s.id);
      if (this.views.has(s.id)) continue;
      if (DEFS[s.kind].decor) {
        // decorations are drawn by the instancer; this group only places, hides and marks lamps
        const group = new THREE.Group();
        group.name = `${s.kind}-inst`;
        const lamps = this.decorInst.lampsOf(s.kind as DecorKind).map((p, i) => {
          const o = new THREE.Object3D();
          o.name = `lamp_${i}`;
          o.position.copy(p);
          group.add(o);
          return o;
        });
        placeObject(group, s);
        group.userData.structureId = s.id;
        this.root.add(group);
        this.views.set(s.id, { structure: s, group, doors: [], doorAngles: [], roofParts: [], canopy: null, straws: [], strawClean: [], lamps });
        continue;
      }
      const built = buildStructureMesh(s.kind);
      const { group, doors, roof, straws, canopy } = built;
      const roofParts = built.roofParts ?? (roof ? [roof] : []);
      const lamps = built.lamps ?? collectLamps(group);
      if (!group.name.endsWith('-glb')) mergeStructure(group, [...doors, ...(straws ?? []), ...lamps]);
      // flat-coloured parts (most of an authored building, fences...) become a few vertex-coloured meshes
      const keepSet = new Set<THREE.Object3D>([...doors, ...(straws ?? []), ...lamps, ...roofParts, ...(canopy ? [canopy] : [])]);
      mergeByColour(group, (o) => keepSet.has(o) || KEEP_NAMES.test(o.name) || (!!(o as THREE.Mesh).isMesh && KEEP_NAMES.test(((o as THREE.Mesh).material as THREE.Material).name ?? '')));
      if (built.roofParts || built.lamps) registerStructureMaterials(built.roofParts ?? [], built.lamps ?? [], group);
      placeObject(group, s);
      if (s.paint) applyPaint(group, s.paint);
      group.userData.structureId = s.id;
      this.root.add(group);
      this.views.set(s.id, {
        structure: s,
        group,
        doors,
        doorAngles: doors.map(() => 0),
        roofParts,
        canopy: canopy ?? null,
        straws: straws ?? [],
        strawClean: (straws ?? []).map(() => -1),
        lamps,
      });
      this.roofShadows = null;
      this.canopyShadows = null;
    }
    this.decorDirty = true;
    for (const [id, v] of this.views) {
      if (alive.has(id)) continue;
      this.root.remove(v.group);
      unregisterStructureMaterials(v.group);
      v.group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.geometry.dispose();
      });
      this.views.delete(id);
    }
  }

  syncPaths(): void {
    const grid = this.ctx.grid;
    const alive = new Set(this.ctx.state.paths);
    for (const [i, p] of this.paths) {
      if (!alive.has(i)) {
        this.pathRoot.remove(p.mesh);
        p.mesh.geometry.dispose();
        this.paths.delete(i);
      }
    }
    for (const i of alive) {
      const c = cellOf(i);
      const mask = grid.pathMask(c.gx, c.gz);
      const existing = this.paths.get(i);
      if (existing && existing.mask === mask) continue;
      if (existing) {
        this.pathRoot.remove(existing.mesh);
        existing.mesh.geometry.dispose();
      }
      const w = gridToWorld(c.gx, c.gz);
      const mesh = createPathTile(mask, w.x, w.z);
      this.pathRoot.add(mesh);
      this.paths.set(i, { mesh, mask });
    }
  }

  /** Animate stall doors: open while the stall's horse is out. */
  update(dt: number, camDist = 100): void {
    if (this.decorDirty) {
      this.decorDirty = false;
      this.decorItems = [...this.views.values()].filter((v) => DEFS[v.structure.kind].decor).map((v) => ({ id: v.structure.id, kind: v.structure.kind as DecorKind, group: v.group }));
    }
    this.decorInst.update(this.decorItems);
    // roof cutaway when the camera is close, so stalls and horses stay visible
    const t = Math.min(1, Math.max(0, (camDist - 24) / 18));
    // fully clear at the closest zoom, so the roof colour never tints the horses inside
    const target = t * t * (3 - 2 * t);
    this.roofOpacity += (target - this.roofOpacity) * Math.min(1, dt * 4);
    setRoofOpacity(this.roofOpacity > 0.985 ? 1 : this.roofOpacity);
    // in cutaway mode the roof stops casting shadows so the stalls are sunlit
    const cast = this.roofOpacity > 0.5;
    if (cast !== this.roofShadows) {
      this.roofShadows = cast;
      for (const v of this.views.values()) for (const r of v.roofParts) r.traverse((o) => ((o as THREE.Mesh).castShadow = cast));
    }
    // the big covered-arena roof fades earlier so riders underneath stay visible
    const tc = Math.min(1, Math.max(0, (camDist - 45) / 30));
    const canopyGoal = 0.1 + 0.9 * tc * tc * (3 - 2 * tc);
    this.canopyOpacity += (canopyGoal - this.canopyOpacity) * Math.min(1, dt * 4);
    setCanopyOpacity(this.canopyOpacity > 0.985 ? 1 : this.canopyOpacity);
    const castC = this.canopyOpacity > 0.5;
    if (castC !== this.canopyShadows) {
      this.canopyShadows = castC;
      for (const v of this.views.values()) v.canopy?.traverse((o) => ((o as THREE.Mesh).castShadow = castC));
    }
    // bedding colour follows stall cleanliness
    for (const v of this.views.values()) {
      const clean = v.structure.clean;
      if (!clean) continue;
      v.straws.forEach((m, k) => {
        const c = Math.round(clean[k] ?? 100);
        if (Math.abs(c - v.strawClean[k]) < 3) return;
        v.strawClean[k] = c;
        (m.material as THREE.MeshStandardMaterial).color.copy(STRAW_DIRTY).lerp(STRAW_CLEAN, c / 100);
      });
    }
    const horses = this.ctx.state.horses;
    for (const v of this.views.values()) {
      if (!v.doors.length) continue;
      v.doors.forEach((d, k) => {
        const h = horses.find((x) => x.stableId === v.structure.id && x.stall === k);
        const near = h && h.task !== 'resting';
        const goal = near ? -Math.PI * 0.9 : 0;
        v.doorAngles[k] += (goal - v.doorAngles[k]) * Math.min(1, dt * 5);
        d.rotation.y = (d.userData.baseRotY ?? 0) + v.doorAngles[k];
      });
    }
  }

  /** 0 = roofs solid, 1 = full cutaway (zoomed in). */
  get cutaway(): number {
    return THREE.MathUtils.clamp(1 - this.roofOpacity, 0, 1);
  }

  /** Points inside each barn, about head height (for the warm cutaway lights). */
  barnSpots(out: THREE.Vector3[] = []): THREE.Vector3[] {
    out.length = 0;
    for (const v of this.views.values()) {
      const st = v.structure;
      const lay = stallLayout(st.kind);
      if (!lay) continue;
      const p = localToWorld(st, 0, lay.z);
      out.push(new THREE.Vector3(p.x, 2.3, p.z));
    }
    return out;
  }

  /** World positions of every lamp (for night-time point lights). */
  lampPositions(out: THREE.Vector3[] = []): THREE.Vector3[] {
    out.length = 0;
    for (const v of this.views.values()) for (const l of v.lamps) out.push(l.getWorldPosition(new THREE.Vector3()));
    return out;
  }

  /** Id of the structure under the ray, or 0. */
  pick(ray: THREE.Raycaster): number {
    const groups = [...this.views.values()].map((v) => v.group);
    const hits = ray.intersectObjects(groups, true);
    for (const h of hits) {
      let o: THREE.Object3D | null = h.object;
      while (o && o.userData.structureId === undefined) o = o.parent;
      if (o) return o.userData.structureId as number;
    }
    return 0;
  }

  structureGroup(id: number): THREE.Group | undefined {
    return this.views.get(id)?.group;
  }
}
