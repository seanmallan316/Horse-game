import * as THREE from 'three';

/** Shared night factor so rim lights get a little stronger after dark. */
export const rimUniforms = { uRimNight: { value: 0 } };

/**
 * Adds a soft fresnel rim light (sky-blue edge glow) to a lit material so dark horses still read
 * against dark ground and at night. Chains any existing onBeforeCompile hook.
 */
export function addRim(mat: THREE.Material, strength: number): void {
  const prev = mat.onBeforeCompile.bind(mat);
  const prevKey = mat.customProgramCacheKey.bind(mat);
  const uRimK = { value: strength };
  // the horse view brightens this rim to highlight a hovered / selected horse
  mat.userData.rimK = uRimK;
  mat.userData.rimBase = strength;
  mat.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    shader.uniforms.uRimNight = rimUniforms.uRimNight;
    shader.uniforms.uRimK = uRimK;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uRimNight;\nuniform float uRimK;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
{
  float rimF = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.6);
  totalEmissiveRadiance += vec3(0.72, 0.84, 1.0) * rimF * uRimK * (0.35 + uRimNight);
}`,
      );
  };
  mat.customProgramCacheKey = () => `${prevKey()}|rim`;
}

/** Rim strength for a coat colour: dark coats get more. */
export function rimFor(hex: string): number {
  const c = new THREE.Color(hex);
  const lum = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  return lum < 0.05 ? 0.32 : lum < 0.15 ? 0.26 : lum > 0.55 ? 0.05 : 0.15;
}
