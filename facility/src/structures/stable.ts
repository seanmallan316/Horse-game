import * as THREE from 'three';
import { box, materials, worldUV } from './materials';
import { STALL_X } from './defs';

export interface StableMesh {
  group: THREE.Group;
  /** lower stall door pivots, index = stall */
  doors: THREE.Object3D[];
  roof: THREE.Group | null;
}

const WALL_FRONT_Z = 0.6;
const WALL_BACK_Z = -3;
const RIDGE_Z = -0.6;
const RIDGE_Y = 4.35;
const SLOPE = 0.5;
const OVERHANG_Z = 3.0;
const roofY = (z: number): number => RIDGE_Y - Math.abs(z - RIDGE_Z) * SLOPE;

/** Shedrow-style barn, 8 m x 6 m, 4 box stalls opening onto a covered walkway (front = +Z). */
export function createStable(): StableMesh {
  const M = materials();
  const g = new THREE.Group();
  g.name = 'stable';

  // concrete pad + walkway
  const pad = box(8.3, 0.16, 6.4, M.concrete, 0, 0.08, 0.05, 0.6);
  pad.castShadow = false;
  g.add(pad);

  // roof group (roof planes + upper walls) so the view can fade it for a cutaway when zoomed in
  const roof = new THREE.Group();
  roof.userData.roof = true;
  g.add(roof);
  const LOW = 2.45; // walls below this height stay solid in cutaway mode
  const midZ = (WALL_BACK_Z + WALL_FRONT_Z) / 2;
  const depth = WALL_FRONT_Z - WALL_BACK_Z;

  // back wall
  g.add(box(8, LOW, 0.16, M.siding, 0, LOW / 2, WALL_BACK_Z + 0.08, 0.42));
  const backTop = roofY(WALL_BACK_Z);
  roof.add(box(8, backTop - LOW, 0.16, M.sidingUpper, 0, LOW + (backTop - LOW) / 2, WALL_BACK_Z + 0.08, 0.42));

  // side walls: solid lower part + gable (extruded pentagon in the Z/Y plane) above
  const shape = new THREE.Shape();
  shape.moveTo(WALL_BACK_Z, LOW);
  shape.lineTo(WALL_FRONT_Z, LOW);
  shape.lineTo(WALL_FRONT_Z, roofY(WALL_FRONT_Z));
  shape.lineTo(RIDGE_Z, RIDGE_Y);
  shape.lineTo(WALL_BACK_Z, roofY(WALL_BACK_Z));
  shape.closePath();
  const sideGeom = new THREE.ExtrudeGeometry(shape, { depth: 0.16, bevelEnabled: false });
  sideGeom.rotateY(-Math.PI / 2);
  sideGeom.computeVertexNormals();
  worldUV(sideGeom, 0.42);
  for (const sx of [-4 + 0.16, 4]) {
    const side = new THREE.Mesh(sideGeom, M.sidingUpper);
    side.position.x = sx;
    side.castShadow = side.receiveShadow = true;
    roof.add(side);
    g.add(box(0.16, LOW, depth, M.siding, sx - 0.08, LOW / 2, midZ, 0.42));
  }

  // front wall with 4 door openings (1.0 m wide, 2.2 m tall)
  const frontH = roofY(WALL_FRONT_Z);
  const doorW = 1.0;
  const doorH = 2.2;
  const fz = WALL_FRONT_Z;
  let x0 = -4;
  for (const cx of STALL_X) {
    const left = cx - doorW / 2;
    if (left > x0) g.add(box(left - x0, doorH, 0.16, M.siding, (x0 + left) / 2, doorH / 2, fz, 0.42));
    x0 = cx + doorW / 2;
  }
  g.add(box(4 - x0, doorH, 0.16, M.siding, (4 + x0) / 2, doorH / 2, fz, 0.42));
  g.add(box(8, LOW - doorH, 0.16, M.siding, 0, doorH + (LOW - doorH) / 2, fz, 0.42));
  roof.add(box(8, frontH - LOW, 0.16, M.sidingUpper, 0, LOW + (frontH - LOW) / 2, fz, 0.42));

  // interior: straw bedding, partitions, dark back
  const straw = box(7.7, 0.05, 3.4, M.straw, 0, 0.19, (WALL_BACK_Z + WALL_FRONT_Z) / 2);
  straw.castShadow = false;
  g.add(straw);
  for (const px of [-2, 0, 2]) g.add(box(0.1, 2.3, 3.4, M.darkWood, px, 1.15, midZ, 0.42));

  const doors: THREE.Object3D[] = [];
  for (const cx of STALL_X) {
    // cream door frame
    g.add(box(0.1, doorH + 0.05, 0.22, M.trim, cx - doorW / 2 - 0.02, doorH / 2, fz, 1));
    g.add(box(0.1, doorH + 0.05, 0.22, M.trim, cx + doorW / 2 + 0.02, doorH / 2, fz, 1));
    g.add(box(doorW + 0.24, 0.12, 0.22, M.trim, cx, doorH + 0.02, fz, 1));

    // lower dutch door on a hinge pivot (hinge at left edge)
    const pivot = new THREE.Group();
    pivot.position.set(cx - doorW / 2, 0, fz + 0.1);
    const lower = new THREE.Group();
    lower.add(box(doorW, 1.25, 0.06, M.door, doorW / 2, 0.75, 0, 0.6));
    // Z brace in cream
    lower.add(box(doorW - 0.08, 0.09, 0.03, M.trim, doorW / 2, 0.24, 0.04, 1));
    lower.add(box(doorW - 0.08, 0.09, 0.03, M.trim, doorW / 2, 1.28, 0.04, 1));
    const diag = box(1.25, 0.08, 0.03, M.trim, doorW / 2, 0.76, 0.045, 1);
    diag.rotation.z = Math.atan2(1.0, doorW - 0.1);
    lower.add(diag);
    // metal kick-over latch + bolt + hinges
    lower.add(box(0.16, 0.1, 0.04, M.steel, doorW - 0.12, 1.05, 0.06));
    const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.24, 8), M.steel);
    bolt.rotation.z = Math.PI / 2;
    bolt.position.set(doorW - 0.04, 1.05, 0.09);
    lower.add(bolt);
    lower.add(box(0.05, 0.12, 0.03, M.brass, doorW - 0.18, 1.12, 0.09));
    for (const hy of [0.35, 1.15]) lower.add(box(0.26, 0.05, 0.02, M.steel, 0.13, hy, 0.045));
    pivot.add(lower);
    g.add(pivot);
    doors.push(pivot);

    // upper half-door folded back flat against the wall
    const up = new THREE.Group();
    up.position.set(cx - doorW / 2, 0, fz + 0.1);
    up.add(box(doorW, 0.88, 0.05, M.door, -doorW / 2 - 0.01, 1.8, 0.03, 0.6));
    up.add(box(0.12, 0.05, 0.04, M.steel, -doorW + 0.12, 1.75, 0.07));
    g.add(up);

    // brass name plate above the door
    g.add(box(0.34, 0.12, 0.02, M.brass, cx, doorH + 0.2, fz + 0.1));
  }

  // overhang posts
  const postH = roofY(OVERHANG_Z - 0.15);
  for (const px of [-3.92, -2, 0, 2, 3.92]) {
    g.add(box(0.16, postH, 0.16, M.trim, px, postH / 2, OVERHANG_Z - 0.15, 1));
    // knee braces
    if (Math.abs(px) < 3.9) {
      const kb = box(0.08, 0.7, 0.08, M.trim, px, postH - 0.35, OVERHANG_Z - 0.35, 1);
      kb.rotation.x = -0.7;
      g.add(kb);
    }
  }
  // beam
  g.add(box(8.0, 0.16, 0.2, M.trim, 0, postH - 0.06, OVERHANG_Z - 0.15, 1));

  // roof planes
  const addRoof = (zFrom: number, zTo: number): void => {
    const run = Math.abs(zTo - zFrom);
    const rise = run * SLOPE;
    const len = Math.hypot(run, rise) + 0.04;
    const geom = worldUV(new THREE.BoxGeometry(8.6, 0.08, len), 0.5);
    const m = new THREE.Mesh(geom, M.roof);
    const midZ = (zFrom + zTo) / 2;
    m.position.set(0, (roofY(zFrom) + roofY(zTo)) / 2 + 0.08, midZ);
    const dir = zTo > zFrom ? 1 : -1;
    m.rotation.x = dir * Math.atan(SLOPE);
    m.castShadow = m.receiveShadow = true;
    roof.add(m);
    // fascia board on the low edge
    const fy = roofY(zTo);
    const fascia = box(8.62, 0.16, 0.05, M.roofTrim, 0, fy + 0.02, zTo + dir * 0.03, 1);
    roof.add(fascia);
  };
  addRoof(RIDGE_Z, OVERHANG_Z + 0.1);
  addRoof(RIDGE_Z, WALL_BACK_Z - 0.35);
  const ridge = box(8.7, 0.12, 0.3, M.roof, 0, RIDGE_Y + 0.14, RIDGE_Z);
  roof.add(ridge);

  // cupola with weathervane
  roof.add(box(0.9, 0.7, 0.9, M.roofTrim, 0, RIDGE_Y + 0.5, RIDGE_Z, 1));
  const cupRoof = new THREE.Mesh(new THREE.ConeGeometry(0.78, 0.6, 4), M.roof);
  cupRoof.rotation.y = Math.PI / 4;
  cupRoof.position.set(0, RIDGE_Y + 1.15, RIDGE_Z);
  cupRoof.castShadow = true;
  roof.add(cupRoof);
  const vane = box(0.03, 0.6, 0.03, M.roofTrim, 0, RIDGE_Y + 1.7, RIDGE_Z);
  roof.add(vane);
  roof.add(box(0.5, 0.12, 0.02, M.roofTrim, 0.05, RIDGE_Y + 1.85, RIDGE_Z));

  // lanterns on the posts
  for (const px of [-2, 2]) {
    const lamp = box(0.18, 0.26, 0.18, M.lamp, px, postH - 0.5, OVERHANG_Z - 0.02, 1);
    lamp.castShadow = false;
    g.add(lamp);
    g.add(box(0.24, 0.05, 0.24, M.darkWood, px, postH - 0.35, OVERHANG_Z - 0.02, 1));
  }

  return { group: g, doors, roof };
}
