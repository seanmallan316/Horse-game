import * as THREE from 'three';
import { GRID, HALF, TILE } from '../core/constants';

/** Faint tile grid shown while a build tool is active. */
export function createGridOverlay(): THREE.Group {
  const group = new THREE.Group();
  const pts: number[] = [];
  for (let i = 0; i <= GRID; i++) {
    const p = -HALF + i * TILE;
    pts.push(p, 0, -HALF, p, 0, HALF);
    pts.push(-HALF, 0, p, HALF, 0, p);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const lines = new THREE.LineSegments(
    g,
    new THREE.LineBasicMaterial({ color: '#fff6dc', transparent: true, opacity: 0.22, depthWrite: false }),
  );
  lines.position.y = 0.05;
  lines.renderOrder = 2;
  group.add(lines);

  const border = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-HALF, 0, -HALF),
      new THREE.Vector3(HALF, 0, -HALF),
      new THREE.Vector3(HALF, 0, HALF),
      new THREE.Vector3(-HALF, 0, HALF),
    ]),
    new THREE.LineBasicMaterial({ color: '#e8c46a', transparent: true, opacity: 0.8 }),
  );
  border.position.y = 0.06;
  group.add(border);
  group.visible = false;
  return group;
}
