import * as THREE from 'three';
import type { DecorKind } from '../core/types';
import { assets, cloneWithMaterials, type VegetationAsset } from '../assets/assets';
import { box, materials } from './materials';
import { DEFS } from './defs';
import type { StableMesh } from './stable';

/** Small placeable decoration (1 tile): authored prop if available, else a simple procedural one. */
export function createDecor(kind: DecorKind): StableMesh {
  const g = new THREE.Group();
  g.name = kind;
  const src = assets.prop(DEFS[kind].model as VegetationAsset);
  const lamps: THREE.Object3D[] = [];
  if (src) {
    const m = cloneWithMaterials(src);
    m.position.y = 0.02;
    m.traverse((o) => {
      if (o.name.toLowerCase().startsWith('lamp')) lamps.push(o);
    });
    g.add(m);
    return { group: g, doors: [], roof: null, lamps };
  }
  const M = materials();
  switch (kind) {
    case 'bench':
      g.add(box(1.5, 0.08, 0.45, M.fenceWood, 0, 0.45, 0, 1), box(1.5, 0.3, 0.06, M.fenceWood, 0, 0.75, -0.2, 1));
      for (const x of [-0.65, 0.65]) g.add(box(0.08, 0.45, 0.4, M.darkWood, x, 0.22, 0, 1));
      break;
    case 'lamppost': {
      g.add(box(0.12, 2.6, 0.12, M.darkWood, 0, 1.3, 0, 1));
      const lamp = box(0.32, 0.4, 0.32, M.lamp, 0, 2.75, 0, 1);
      lamp.name = 'lamp';
      lamps.push(lamp);
      g.add(lamp, box(0.42, 0.06, 0.42, M.darkWood, 0, 2.98, 0, 1));
      break;
    }
    case 'flowerbed':
      g.add(box(1.6, 0.25, 1.6, M.darkWood, 0, 0.12, 0, 1));
      for (let i = 0; i < 9; i++) {
        const f = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), [M.red, M.yellow, M.white, M.flower][i % 4]);
        f.position.set(((i % 3) - 1) * 0.45, 0.38, (Math.floor(i / 3) - 1) * 0.45);
        f.castShadow = true;
        g.add(f);
      }
      break;
    case 'bunting':
      for (const x of [-0.9, 0.9]) g.add(box(0.08, 2.4, 0.08, M.white, x, 1.2, 0, 1));
      for (let i = 0; i < 6; i++) {
        const flag = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.3, 3), [M.red, M.yellow, M.blue][i % 3]);
        flag.position.set(-0.75 + i * 0.3, 2.05 - Math.sin((i / 5) * Math.PI) * 0.2, 0);
        flag.rotation.x = Math.PI;
        g.add(flag);
      }
      break;
    case 'pumpkins':
      for (let i = 0; i < 4; i++) {
        const p = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), new THREE.MeshStandardMaterial({ color: '#ff8a3d', roughness: 0.6 }));
        p.scale.y = 0.75;
        p.position.set((i % 2) * 0.7 - 0.35, 0.2, Math.floor(i / 2) * 0.7 - 0.35);
        p.castShadow = true;
        g.add(p);
      }
      break;
    case 'trough':
      g.add(box(1.4, 0.5, 0.6, M.galvanised, 0, 0.25, 0, 1), box(1.3, 0.02, 0.5, M.water, 0, 0.48, 0, 1));
      break;
  }
  return { group: g, doors: [], roof: null, lamps };
}
