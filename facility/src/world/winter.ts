import * as THREE from 'three';
import type { Ctx } from '../core/context';
import { HALF } from '../core/constants';
import { localToWorld } from '../grid/grid';
import { DEFS, stallLayout } from '../structures/defs';
import { heightAt } from './terrain';

/** Shared amount of snow lying on upward-facing surfaces (0..1). */
export const snowCap = { value: 0 };

const SKIP = /sand|dirt|path|water|glass|straw|floor|interior|turf|lamp|window|eye|hoof|bulb/i;
const TRODDEN = /sand|dirt|floor/i;

/** Snow settles on anything facing up: roofs, fence rails, tree tops, hay bales... */
export function addSnowCap(mat: THREE.Material): void {
  if (mat.userData.snowCap || !(mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) return;
  mat.userData.snowCap = true;
  const prev = mat.onBeforeCompile.bind(mat);
  const prevKey = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    shader.uniforms.uSnowCap = snowCap;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vSnowUp;\nvarying vec3 vSnowW;')
      .replace(
        '#include <defaultnormal_vertex>',
        // world-space "up-ness" of the normal (view matrix is a rotation, so v * M is its inverse)
        '#include <defaultnormal_vertex>\nvSnowUp = normalize((vec4(transformedNormal, 0.0) * viewMatrix).xyz).y;',
      )
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvSnowW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vSnowUp;\nvarying vec3 vSnowW;\nuniform float uSnowCap;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  float sn = fract(sin(dot(floor(vSnowW.xz * 6.0), vec2(12.9898, 78.233))) * 43758.5453);
  float capK = smoothstep(0.45 + sn * 0.15, 0.8, vSnowUp) * uSnowCap;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.66, 0.71, 0.8), capK);
}`,
      );
  };
  mat.customProgramCacheKey = () => `${prevKey()}|snowcap`;
  mat.needsUpdate = true;
}

const trodden: { mat: THREE.MeshStandardMaterial; base: THREE.Color }[] = [];
const seen = new WeakSet<THREE.Material>();

/** Patch every lit material under `root` once (snow caps; sand and dirt get darker & trodden in winter). */
export function patchForSnow(root: THREE.Object3D): void {
  const walk = (o: THREE.Object3D): void => {
    if (o.userData.noSnow) return; // e.g. path tiles, which stay brown
    for (const c of o.children) walk(c);
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    for (const mat of ([] as THREE.Material[]).concat(m.material)) {
      if (seen.has(mat)) continue;
      seen.add(mat);
      const sm = mat as THREE.MeshStandardMaterial;
      if (!sm.isMeshStandardMaterial) continue;
      const name = `${mat.name} ${o.name}`;
      if (TRODDEN.test(name)) {
        trodden.push({ mat: sm, base: sm.color.clone() });
        continue;
      }
      if (SKIP.test(name)) continue;
      addSnowCap(sm);
    }
  };
  walk(root);
}

const MUDDY = new THREE.Color(0.62, 0.52, 0.42);
/** Winter: arena sand and dirt look darker and well trodden against the snow. */
export function setTrodden(k: number): void {
  for (const t of trodden) t.mat.color.copy(t.base).lerp(t.base.clone().multiply(MUDDY), k);
}

const BULBS = ['#ff4d4d', '#ffd23d', '#4dd2ff', '#7dff6a', '#ff8ae0'];

/**
 * Seasonal extras: pumpkins beside the barns in autumn; string lights on the barns and a decorated
 * tree by the welcome sign late in winter. Rebuilt when buildings change (cheap, few draw calls).
 */
export class SeasonProps {
  readonly group = new THREE.Group();
  private pumpkins = new THREE.Group();
  private lights = new THREE.Group();
  private tree = new THREE.Group();
  private bulbMat: THREE.MeshStandardMaterial[] = [];
  private pumpkinGeo = new THREE.SphereGeometry(1, 14, 10);
  private pumpkinMat = new THREE.MeshStandardMaterial({ color: '#f07c1c', roughness: 0.55 });
  private stalkGeo = new THREE.CylinderGeometry(0.04, 0.05, 0.16, 6);
  private stalkMat = new THREE.MeshStandardMaterial({ color: '#4f7a2a', roughness: 0.8 });
  private t = 0;

  constructor(private ctx: Ctx) {
    this.group.add(this.pumpkins, this.lights, this.tree);
    this.buildTree();
    ctx.bus.on('structuresChanged', () => this.rebuild());
    this.rebuild();
  }

  private buildTree(): void {
    const g = this.tree;
    const green = new THREE.MeshStandardMaterial({ color: '#2f6b3a', roughness: 0.8 });
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.7, 8), new THREE.MeshStandardMaterial({ color: '#6b4a2e', roughness: 1 }));
    trunk.position.y = 0.35;
    g.add(trunk);
    [1.4, 1.1, 0.8].forEach((r, i) => {
      const c = new THREE.Mesh(new THREE.ConeGeometry(r, 1.3, 12), green);
      c.position.y = 1.1 + i * 0.75;
      c.castShadow = true;
      g.add(c);
    });
    for (let i = 0; i < 16; i++) {
      const a = i * 2.4;
      const h = 0.95 + (i / 16) * 2.0;
      const r = 1.3 * (1 - (h - 0.6) / 2.9) + 0.08;
      const mat = new THREE.MeshStandardMaterial({ color: BULBS[i % BULBS.length], emissive: new THREE.Color(BULBS[i % BULBS.length]), emissiveIntensity: 0.6, roughness: 0.3, metalness: 0.2 });
      this.bulbMat.push(mat);
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), mat);
      b.position.set(Math.cos(a) * r, h, Math.sin(a) * r);
      g.add(b);
    }
    const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.22), new THREE.MeshStandardMaterial({ color: '#ffd23d', emissive: new THREE.Color('#ffc400'), emissiveIntensity: 1.2 }));
    star.position.y = 3.25;
    g.add(star);
    const x = -8.5;
    const z = HALF + 3.2 + 5.5;
    g.position.set(x, heightAt(x, z), z);
    g.traverse((o) => (o.userData.noSnow = true));
    g.visible = false;
  }

  private rebuild(): void {
    this.pumpkins.clear();
    this.lights.clear();
    const bulbGeo = new THREE.SphereGeometry(0.09, 8, 6);
    for (const s of this.ctx.state.structures) {
      const lay = stallLayout(s.kind);
      if (!lay) continue;
      const def = DEFS[s.kind];
      const hw = (def.w * 2) / 2;
      // pumpkins at the barn's corner
      const p = localToWorld(s, hw + 0.9, lay.walkZ + 0.4);
      // a little pile of round orange pumpkins with green stalks
      const pk = new THREE.Group();
      for (let i = 0; i < 4; i++) {
        const r = 0.36 - (i % 3) * 0.06;
        const m = new THREE.Mesh(this.pumpkinGeo, this.pumpkinMat);
        m.scale.set(r, r * 0.78, r);
        m.position.set((i % 2) * 0.7 - 0.35, r * 0.75, Math.floor(i / 2) * 0.65 - 0.3);
        const stalk = new THREE.Mesh(this.stalkGeo, this.stalkMat);
        stalk.position.set(m.position.x, r * 1.5, m.position.z);
        pk.add(m, stalk);
      }
      pk.position.set(p.x, 0, p.z);
      this.pumpkins.add(pk);
      // a sagging string of coloured bulbs along the front of the barn
      for (let i = 0; i <= 18; i++) {
        const u = i / 18;
        const lx = -hw + 0.2 + u * (hw * 2 - 0.4);
        const w = localToWorld(s, lx, lay.walkZ + 1.0);
        const sag = Math.sin(((u * 4) % 1) * Math.PI) * 0.18;
        const mat = this.bulbMat[i % this.bulbMat.length];
        const b = new THREE.Mesh(bulbGeo, mat);
        b.position.set(w.x, 2.7 - sag, w.z);
        this.lights.add(b);
      }
    }
  }

  /** autumn / late-winter switches; night makes the bulbs glow brighter */
  update(dt: number, season: string, lateWinter: boolean, night: number): void {
    this.t += dt;
    this.pumpkins.visible = season === 'autumn';
    this.lights.visible = lateWinter;
    this.tree.visible = lateWinter;
    if (lateWinter) this.bulbMat.forEach((m, i) => (m.emissiveIntensity = (0.5 + night * 1.6) * (0.75 + 0.25 * Math.sin(this.t * 3 + i * 1.7))));
  }
}
