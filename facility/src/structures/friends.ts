import * as THREE from 'three';
import type { FriendKind } from '../core/types';
import { box, materials } from './materials';
import type { StableMesh } from './stable';

let shared: Record<string, THREE.MeshStandardMaterial> | null = null;
/** Small shared palette; "wall" and "roof" are cloned per building so they can be painted. */
function mats(): Record<string, THREE.MeshStandardMaterial> {
  if (shared) return shared;
  const m = (color: string, rough = 0.8, name = ''): THREE.MeshStandardMaterial => {
    const x = new THREE.MeshStandardMaterial({ color, roughness: rough });
    x.name = name;
    return x;
  };
  shared = {
    wall: m('#e86a4c', 0.85, 'wall'),
    roof: m('#4f7f5a', 0.6, 'roof'),
    trim: m('#f4ecda', 0.6, 'trim'),
    wire: m('#c9d0d4', 0.4, 'wire'),
    water: new THREE.MeshStandardMaterial({ color: '#4e93b8', roughness: 0.08, metalness: 0.1, name: 'water' }),
    rim: m('#9a8f80', 0.95, 'stone'),
    reed: m('#6e9a3c', 0.9, 'leaf'),
    hay: m('#e0c06a', 1, 'hay'),
    dark: m('#5a3a22', 0.9, 'wood'),
  };
  shared.wire.transparent = true;
  shared.wire.opacity = 0.55;
  return shared;
}

/** A little gabled house (coop / hutch) with a painted body and roof. */
function house(g: THREE.Group, w: number, d: number, h: number, x: number, z: number, stilts: number): void {
  const M = mats();
  const wall = M.wall.clone();
  const roof = M.roof.clone();
  wall.name = 'wall';
  roof.name = 'roof';
  g.add(box(w, h, d, wall, x, stilts + h / 2, z));
  for (const s of [-1, 1]) {
    const r = box(w + 0.3, 0.08, d * 0.62, roof, x, stilts + h + d * 0.2, z + s * d * 0.25);
    r.rotation.x = s * 0.62;
    g.add(r);
  }
  // gable ends
  const tri = new THREE.Shape();
  tri.moveTo(-d / 2, 0);
  tri.lineTo(d / 2, 0);
  tri.lineTo(0, d * 0.42);
  for (const s of [-1, 1]) {
    const gm = new THREE.Mesh(new THREE.ShapeGeometry(tri), wall);
    gm.rotation.y = Math.PI / 2;
    gm.position.set(x + (s * w) / 2, stilts + h, z);
    if (s < 0) gm.rotation.y = -Math.PI / 2;
    g.add(gm);
  }
  // door and a little ramp
  g.add(box(w * 0.28, h * 0.55, 0.05, M.dark, x, stilts + h * 0.3, z + d / 2 + 0.03));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) if (stilts > 0) g.add(box(0.1, stilts, 0.1, M.dark, x + (sx * (w - 0.2)) / 2, stilts / 2, z + (sz * (d - 0.2)) / 2));
  if (stilts > 0) {
    const ramp = box(w * 0.3, 0.05, stilts * 1.8, M.dark, x, stilts / 2, z + d / 2 + stilts * 0.7);
    ramp.rotation.x = 0.55;
    g.add(ramp);
  }
}

/** Low fence around a run (wire mesh look for coops / hutches, rails for goats). */
function run(g: THREE.Group, hx: number, hz: number, rails: boolean): void {
  const M = mats();
  const MM = materials();
  const postMat = MM.fenceWood;
  for (const [x0, z0, x1, z1] of [[-hx, -hz, hx, -hz], [-hx, hz, hx, hz], [-hx, -hz, -hx, hz], [hx, -hz, hx, hz]] as const) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(2, Math.round(len / 1.4));
    for (let i = 0; i <= n; i++) g.add(box(0.12, 0.8, 0.12, postMat, x0 + ((x1 - x0) * i) / n, 0.4, z0 + ((z1 - z0) * i) / n));
    const horiz = x0 !== x1;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    if (rails) {
      for (const y of [0.35, 0.68]) g.add(box(horiz ? len : 0.06, 0.08, horiz ? 0.06 : len, postMat, cx, y, cz));
    } else {
      g.add(box(horiz ? len : 0.03, 0.62, horiz ? 0.03 : len, M.wire, cx, 0.36, cz));
      g.add(box(horiz ? len : 0.07, 0.06, horiz ? 0.07 : len, postMat, cx, 0.72, cz));
    }
  }
}

/** Homes for the farm friends: chicken coop, goat pen, bunny hutch and duck pond. */
export function createFriendHome(kind: FriendKind): StableMesh {
  const M = mats();
  const g = new THREE.Group();
  g.name = kind;
  if (kind === 'coop') {
    run(g, 1.85, 1.85, false);
    house(g, 1.6, 1.3, 1.0, -0.8, -0.85, 0.45);
    g.add(box(0.9, 0.12, 0.9, M.hay, 0.8, 0.07, 0.6)); // straw patch where eggs are laid
  } else if (kind === 'hutch') {
    run(g, 1.85, 1.85, false);
    house(g, 1.5, 0.9, 0.75, -0.6, -1.1, 0.35);
    g.add(box(0.5, 0.25, 0.4, M.hay, 1.1, 0.12, -1.2));
  } else if (kind === 'goatpen') {
    run(g, 2.85, 2.85, true);
    house(g, 1.8, 1.4, 1.2, -1.6, -1.9, 0);
    // hay bales to climb on
    g.add(box(1.0, 0.5, 0.6, M.hay, 1.3, 0.25, -1.3));
    g.add(box(0.9, 0.45, 0.55, M.hay, 1.6, 0.72, -1.35));
    g.add(box(1.0, 0.5, 0.6, M.hay, -0.6, 0.25, 1.6));
  } else {
    // duck pond: water disc with a stone rim, reeds and a little duck house
    const water = new THREE.Mesh(new THREE.CircleGeometry(2.1, 28).rotateX(-Math.PI / 2), M.water);
    water.position.y = 0.06;
    water.receiveShadow = true;
    water.name = 'water';
    g.add(water);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(2.15, 0.16, 6, 28).rotateX(Math.PI / 2), M.rim);
    rim.position.y = 0.06;
    g.add(rim);
    for (let i = 0; i < 9; i++) {
      const a = 2.4 + i * 0.16;
      const reed = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.7 + (i % 3) * 0.2, 4), M.reed);
      reed.position.set(Math.cos(a) * 2.3, 0.4, Math.sin(a) * 2.3);
      g.add(reed);
    }
    house(g, 0.8, 0.7, 0.5, 2.1, -2.2, 0.12);
  }
  return { group: g, doors: [], roof: null };
}

/** Where each animal species lives inside its home (local metres): roam half extents and a water disc. */
export const FRIEND_AREA: Record<FriendKind, { hx: number; hz: number; pond?: number }> = {
  coop: { hx: 1.5, hz: 1.5 },
  hutch: { hx: 1.5, hz: 1.5 },
  goatpen: { hx: 2.5, hz: 2.5 },
  duckpond: { hx: 2.7, hz: 2.7, pond: 1.8 },
};
