import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { gradeTree } from '../render/grade';
import type { StructureKind } from '../core/types';

/**
 * Optional authored GLB assets. `public/models/manifest.json` lists which files exist; anything
 * not listed (or failing to load) falls back to the procedural meshes, so the game runs with an
 * empty manifest.
 *
 * Manifest format:
 * {
 *   "version": 1,
 *   "structures": { "stable": "stable.glb", ... },
 *   "vegetation": { "tree_oak": "tree_oak.glb", ... },
 *   "horse": { "file": "horse.glb", "strideMetres": { "walk": 1.8, "trot": 2.6, "canter": 3.5 } },
 *   "person": { "file": "person.glb" }
 * }
 */
export interface Manifest {
  version?: number;
  /** flat form produced by the Blender pipeline: { name: { file, ... } } */
  models?: Record<string, { file: string; decor?: boolean; animal?: boolean; strideMetres?: Record<string, number>; clipSeconds?: Record<string, number> } | null>;
  structures?: Partial<Record<StructureKind, string>>;
  vegetation?: Partial<Record<VegetationAsset, string>>;
  horse?: { file: string; strideMetres?: Partial<Record<'walk' | 'trot' | 'canter', number>> };
  person?: { file: string };
}

export type VegetationAsset =
  | 'tree_oak'
  | 'tree_round'
  | 'tree_pine'
  | 'bush'
  | 'hedge'
  | 'flowers'
  | 'hay_bale'
  | 'fence_post_rail'
  | 'jump_vertical'
  | 'jump_oxer';

const STRUCTURE_KINDS: StructureKind[] = ['stable', 'arena', 'feedbarn', 'washbay', 'jumping', 'dressage', 'breeding', 'coop', 'goatpen', 'hutch', 'duckpond'];

/** Farm animal (chicken, goat, bunny, duck...) with its clips and stride lengths. */
export interface AnimalAsset {
  scene: THREE.Object3D;
  animations: THREE.AnimationClip[];
  strideMetres: Record<string, number>;
  clipSeconds: Record<string, number>;
}

export interface CharacterAsset {
  scene: THREE.Object3D;
  animations: THREE.AnimationClip[];
  strideMetres: Partial<Record<'walk' | 'trot' | 'canter', number>>;
}

class AssetStore {
  manifest: Manifest = {};
  readonly structures = new Map<StructureKind, THREE.Object3D>();
  readonly vegetation = new Map<VegetationAsset, THREE.Object3D>();
  horse: CharacterAsset | null = null;
  person: CharacterAsset | null = null;
  /** extra layout data from the manifest for authored buildings (doorways, perches, water...) */
  readonly structureMeta = new Map<StructureKind, Record<string, unknown>>();
  /** farm animals flagged "animal": true in the manifest */
  readonly animals = new Map<string, AnimalAsset>();
  readonly failed: string[] = [];
  /** props flagged as decorations in the manifest (placed by WorldDecor, not scattered) */
  readonly decorNames = new Set<string>();

  get loadedCount(): number {
    return this.structures.size + this.vegetation.size + (this.horse ? 1 : 0) + (this.person ? 1 : 0);
  }

  /** Load the manifest and every listed model. Never throws. */
  async load(base = './models/', onProgress?: (done: number, total: number) => void): Promise<void> {
    try {
      const res = await fetch(`${base}manifest.json`, { cache: 'no-cache' });
      if (!res.ok) return;
      const json = (await res.json()) as Manifest;
      if (json && typeof json === 'object') this.manifest = json;
    } catch {
      return;
    }
    const m = this.manifest;
    const animalJobs: { name: string; file: string; strideMetres: Record<string, number>; clipSeconds: Record<string, number> }[] = [];
    // normalise the flat { models: {...} } form into the grouped form
    if (m.models) {
      m.structures ??= {};
      m.vegetation ??= {};
      for (const [name, entry] of Object.entries(m.models)) {
        if (!entry?.file) continue;
        if ((STRUCTURE_KINDS as string[]).includes(name)) {
          m.structures[name as StructureKind] = entry.file;
          this.structureMeta.set(name as StructureKind, entry as unknown as Record<string, unknown>);
        }
        else if (name === 'horse') m.horse = { file: entry.file, strideMetres: entry.strideMetres };
        else if (name === 'person') m.person = { file: entry.file };
        else if (entry.animal) {
          const e = entry;
          animalJobs.push({ name, file: e.file, strideMetres: e.strideMetres ?? {}, clipSeconds: e.clipSeconds ?? {} });
        } else {
          m.vegetation[name as VegetationAsset] = entry.file;
          if (entry.decor) this.decorNames.add(name);
        }
      }
    }
    const loader = new GLTFLoader();
    // models are Draco-compressed (npm run compress-models); the decoder ships in public/draco/
    const draco = new DRACOLoader();
    draco.setDecoderPath(new URL('../draco/', new URL(base, document.baseURI)).href);
    draco.setWorkerLimit(Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 2) - 1)));
    loader.setDRACOLoader(draco);
    const jobs: { file: string; apply: (g: GLTF) => void }[] = [];
    for (const [kind, file] of Object.entries(m.structures ?? {})) {
      if (file) jobs.push({ file, apply: (g) => this.structures.set(kind as StructureKind, prepare(g.scene)) });
    }
    for (const [name, file] of Object.entries(m.vegetation ?? {})) {
      if (file) jobs.push({ file, apply: (g) => this.vegetation.set(name as VegetationAsset, prepare(g.scene)) });
    }
    if (m.horse?.file) {
      jobs.push({
        file: m.horse.file,
        apply: (g) => (this.horse = { scene: prepare(g.scene), animations: g.animations, strideMetres: m.horse?.strideMetres ?? {} }),
      });
    }
    if (m.person?.file) {
      jobs.push({ file: m.person.file, apply: (g) => (this.person = { scene: prepare(g.scene), animations: g.animations, strideMetres: {} }) });
    }
    for (const a of animalJobs) {
      jobs.push({ file: a.file, apply: (g) => this.animals.set(a.name, { scene: prepare(g.scene), animations: g.animations, strideMetres: a.strideMetres, clipSeconds: a.clipSeconds }) });
    }
    let done = 0;
    onProgress?.(0, jobs.length);
    await Promise.all(
      jobs.map(async (j) => {
        try {
          const gltf = await loader.loadAsync(`${base}${j.file}`);
          j.apply(gltf);
        } catch {
          this.failed.push(j.file);
        }
        onProgress?.(++done, jobs.length);
      }),
    );
    draco.dispose(); // stop the decoder workers once everything is in
  }

  /** Shared (not cloned) prop/vegetation model, for instancing. */
  prop(name: string): THREE.Object3D | null {
    return this.vegetation.get(name as VegetationAsset) ?? null;
  }

  /** Fresh copy of a structure model (materials cloned so per-building tints/fades stay independent). */
  structure(kind: StructureKind): THREE.Object3D | null {
    const src = this.structures.get(kind);
    return src ? cloneWithMaterials(src) : null;
  }
}

function prepare(root: THREE.Object3D): THREE.Object3D {
  gradeTree(root);
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      m.castShadow = true;
      m.receiveShadow = true;
    }
  });
  return root;
}

export function cloneWithMaterials(src: THREE.Object3D): THREE.Object3D {
  const c = src.clone(true);
  c.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) m.material = Array.isArray(m.material) ? m.material.map((x) => x.clone()) : m.material.clone();
  });
  return c;
}

export const assets = new AssetStore();
