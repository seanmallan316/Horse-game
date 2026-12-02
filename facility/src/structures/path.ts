import * as THREE from 'three';
import { TILE } from '../core/constants';
import { dirtTexture, pathMaskTexture } from '../render/textures';

const pathMats = new Map<number, THREE.MeshStandardMaterial>();

/** One material per auto-connect mask: world-mapped dirt colour + per-mask soft alpha. */
function pathMaterial(mask: number): THREE.MeshStandardMaterial {
  let m = pathMats.get(mask);
  if (!m) {
    const alpha = pathMaskTexture(mask);
    alpha.channel = 1;
    m = new THREE.MeshStandardMaterial({
      map: dirtTexture(),
      alphaMap: alpha,
      transparent: true,
      depthWrite: false,
      roughness: 1,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    pathMats.set(mask, m);
  }
  return m;
}

/**
 * Dirt path tile centred at (x, z). UV channel 0 is world-mapped so the dirt texture flows
 * continuously across tiles; channel 1 drives the auto-connect alpha mask.
 */
export function createPathTile(mask: number, x: number, z: number): THREE.Mesh {
  // a slightly oversized quad so soft edges overlap neighbours seamlessly
  const size = TILE * 1.0;
  const geom = new THREE.PlaneGeometry(size, size);
  geom.rotateX(-Math.PI / 2);
  const pos = geom.getAttribute('position');
  const uv0 = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv0[i * 2] = (pos.getX(i) + x) / 4;
    uv0[i * 2 + 1] = -(pos.getZ(i) + z) / 4;
  }
  const uv1 = (geom.getAttribute('uv') as THREE.BufferAttribute).clone();
  geom.setAttribute('uv', new THREE.BufferAttribute(uv0, 2));
  geom.setAttribute('uv1', uv1);
  const mesh = new THREE.Mesh(geom, pathMaterial(mask));
  mesh.position.set(x, 0.03, z);
  mesh.receiveShadow = true;
  mesh.renderOrder = 1;
  return mesh;
}

/** Wet paths get darker with a puddle sheen. */
export function setPathWetness(w: number): void {
  for (const m of pathMats.values()) {
    m.color.setScalar(1 - 0.32 * w);
    m.roughness = 1 - 0.6 * w;
    m.metalness = 0.05 * w;
  }
}
