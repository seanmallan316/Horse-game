import * as THREE from 'three';

/**
 * Colour grading helpers. Very pale albedo (near-white sand, cream walls) has nothing left to shade
 * once the sun is strong, so bright materials are capped at ~0.8 sRGB luminance; textured ones get a
 * gentle multiplier instead. Each material is graded once.
 */
const MAX_LUM = 0.6; // linear (~0.8 in sRGB)
/** Textured materials whose canvas texture is very light (sand, pale wood...). */
const LIGHT_TEXTURE = /^(sand|dirt|turf|trim|white|cream|butter)/i;

function lum(c: THREE.Color): number {
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
}

export function gradeMaterial(mat: THREE.Material): void {
  const m = mat as THREE.MeshStandardMaterial;
  if (!m.isMeshStandardMaterial || m.userData.graded) return;
  m.userData.graded = true;
  if (m.emissive && m.emissive.getHex() !== 0) return; // lamps, eye shine
  if (m.map) {
    if (LIGHT_TEXTURE.test(m.name)) m.color.multiplyScalar(0.84);
    return;
  }
  const l = lum(m.color);
  if (l > MAX_LUM) m.color.multiplyScalar(MAX_LUM / l);
}

export function gradeTree(root: THREE.Object3D): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const m of ([] as THREE.Material[]).concat(mesh.material)) gradeMaterial(m);
  });
}

/** Cap a plain colour (e.g. vertex colours baked from materials). */
export function gradeColor(c: THREE.Color): THREE.Color {
  const l = lum(c);
  if (l > MAX_LUM) c.multiplyScalar(MAX_LUM / l);
  return c;
}
