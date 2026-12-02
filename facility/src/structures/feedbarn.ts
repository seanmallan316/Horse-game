import * as THREE from 'three';
import { Batch } from './batch';
import { box, materials, worldUV } from './materials';
import type { StableMesh } from './stable';

/**
 * Feed & Tack Barn, 8 m x 6 m (front = +Z). Red board-and-batten barn with a sliding door,
 * hay loft, feed bins and saddle racks visible in cutaway.
 */
export function createFeedBarn(): StableMesh {
  const M = materials();
  const g = new THREE.Group();
  g.name = 'feedbarn';
  const roof = new THREE.Group();
  roof.userData.roof = true;
  g.add(roof);
  const HW = 3.6;
  const BACK = -2.8;
  const FRONT = 1.7;
  const EAVE = 2.9;
  const RIDGE_Y = 5.1;
  const midZ = (BACK + FRONT) / 2;
  const half = (FRONT - BACK) / 2;
  const roofY = (z: number): number => RIDGE_Y - (Math.abs(z - midZ) / half) * (RIDGE_Y - EAVE);

  const pad = box(8.3, 0.14, 6.3, M.concrete, 0, 0.07, 0.05, 0.6);
  pad.castShadow = false;
  g.add(pad);

  const b = new Batch();
  // walls (lower solid, red boards)
  b.box(HW * 2, EAVE, 0.16, M.barnRed, 0, EAVE / 2, BACK + 0.08, 0, 0.42);
  for (const sx of [-1, 1]) b.box(0.16, EAVE, FRONT - BACK, M.barnRed, sx * (HW - 0.08), EAVE / 2, midZ, 0, 0.42);
  // front wall with a 2.6 m door opening centred on the entrance (x = -1)
  const D0 = -2.3;
  const D1 = 0.3;
  const DH = 2.5;
  b.box(D0 + HW, EAVE, 0.16, M.barnRed, (-HW + D0) / 2, EAVE / 2, FRONT, 0, 0.42);
  b.box(HW - D1, EAVE, 0.16, M.barnRed, (HW + D1) / 2, EAVE / 2, FRONT, 0, 0.42);
  b.box(D1 - D0, EAVE - DH, 0.16, M.barnRed, (D0 + D1) / 2, DH + (EAVE - DH) / 2, FRONT, 0, 0.42);
  // white corner trim and door frame
  for (const sx of [-1, 1]) {
    b.box(0.14, EAVE, 0.14, M.trim, sx * (HW - 0.02), EAVE / 2, FRONT + 0.02, 0, 1);
    b.box(0.14, EAVE, 0.14, M.trim, sx * (HW - 0.02), EAVE / 2, BACK + 0.02, 0, 1);
  }
  b.box(0.12, DH, 0.2, M.trim, D0, DH / 2, FRONT + 0.04, 0, 1);
  b.box(0.12, DH, 0.2, M.trim, D1, DH / 2, FRONT + 0.04, 0, 1);
  b.box(D1 - D0 + 0.12, 0.12, 0.2, M.trim, (D0 + D1) / 2, DH, FRONT + 0.04, 0, 1);
  // sliding door, slid open to the right on a steel track
  b.box(2.6, DH - 0.05, 0.07, M.barnRed, D1 + 1.3 + 0.05, DH / 2, FRONT + 0.17, 0, 0.42);
  b.box(2.6, 0.1, 0.03, M.trim, D1 + 1.35, 0.25, FRONT + 0.22, 0, 1);
  b.box(2.6, 0.1, 0.03, M.trim, D1 + 1.35, DH - 0.2, FRONT + 0.22, 0, 1);
  b.box(5.4, 0.08, 0.08, M.steel, 0.4, DH + 0.12, FRONT + 0.2, 0, 1);

  // interior: stacked hay, feed bins, saddle racks
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3 - i; j++) {
      b.box(1.0, 0.42, 0.5, M.hay, 2.3 - 0.0 * i, 0.35 + i * 0.43, BACK + 0.45 + j * 0.55, 0, 1);
      b.box(1.0, 0.42, 0.5, M.hay, 1.25, 0.35 + i * 0.43, BACK + 0.45 + j * 0.55, 0, 1);
    }
  }
  const bin = new THREE.CylinderGeometry(0.32, 0.3, 0.8, 14);
  worldUV(bin, 1);
  for (let i = 0; i < 3; i++) b.add(bin, M.galvanised, new THREE.Matrix4().makeTranslation(-2.9 + i * 0.72, 0.54, BACK + 0.5));
  // saddle racks on the left wall
  for (let i = 0; i < 3; i++) {
    const z = BACK + 1.7 + i * 0.75;
    b.box(0.5, 0.06, 0.06, M.darkWood, -HW + 0.4, 1.25, z, 0, 1);
    b.box(0.36, 0.16, 0.42, M.door, -HW + 0.45, 1.36, z, 0, 0.8);
    b.box(0.4, 0.04, 0.46, M.trim, -HW + 0.45, 1.29, z, 0, 1);
  }
  b.box(0.06, 1.2, 1.6, M.darkWood, -HW + 0.2, 1.5, BACK + 2.4, 0, 0.6);
  // outside: bales by the door and a water butt
  b.box(1.0, 0.42, 0.5, M.hay, 2.5, 0.35, FRONT + 0.55, 0.12, 1);
  b.box(1.0, 0.42, 0.5, M.hay, 2.45, 0.77, FRONT + 0.6, -0.1, 1);
  const butt = new THREE.CylinderGeometry(0.3, 0.3, 0.85, 12);
  worldUV(butt, 1);
  b.add(butt, M.darkWood, new THREE.Matrix4().makeTranslation(-3.1, 0.56, FRONT + 0.5));
  b.build(g);

  // upper gables + roof (fade in cutaway)
  const shape = new THREE.Shape();
  shape.moveTo(BACK, EAVE);
  shape.lineTo(FRONT, EAVE);
  shape.lineTo(midZ, RIDGE_Y);
  shape.closePath();
  const gable = new THREE.ExtrudeGeometry(shape, { depth: 0.16, bevelEnabled: false });
  gable.rotateY(-Math.PI / 2);
  gable.computeVertexNormals();
  worldUV(gable, 0.42);
  for (const sx of [-HW + 0.16, HW]) {
    const m = new THREE.Mesh(gable, M.sidingUpper);
    m.position.x = sx;
    m.castShadow = m.receiveShadow = true;
    roof.add(m);
  }
  // hay loft door on the front gable
  const loft = box(1.1, 1.0, 0.08, M.roofTrim, -1, EAVE + 0.75, FRONT + 0.1, 1);
  roof.add(loft);
  const slopeLen = Math.hypot(half + 0.45, RIDGE_Y - EAVE + 0.3);
  const ang = Math.atan2(RIDGE_Y - EAVE, half);
  for (const dir of [-1, 1]) {
    const geom = worldUV(new THREE.BoxGeometry(HW * 2 + 0.6, 0.09, slopeLen), 0.5);
    const m = new THREE.Mesh(geom, M.roof);
    m.position.set(0, (RIDGE_Y + roofY(midZ + dir * (half + 0.45))) / 2 + 0.06, midZ + (dir * (half + 0.45)) / 2);
    m.rotation.x = dir * ang;
    m.castShadow = m.receiveShadow = true;
    roof.add(m);
  }
  roof.add(box(HW * 2 + 0.7, 0.14, 0.3, M.roof, 0, RIDGE_Y + 0.1, midZ));

  // lamp over the door
  const lamp = box(0.2, 0.26, 0.2, M.lamp, -1, DH + 0.45, FRONT + 0.25, 1);
  lamp.castShadow = false;
  lamp.name = 'lamp';
  g.add(lamp);
  return { group: g, doors: [], roof };
}
