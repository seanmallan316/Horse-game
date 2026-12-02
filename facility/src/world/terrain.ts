import * as THREE from 'three';
import { HALF } from '../core/constants';
import { fbm } from '../core/rng';
import { grassTexture } from '../render/textures';

const FLAT = HALF + 5;
const RAMP = 34;

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Terrain height: exactly 0 on the buildable plateau, gentle rolling hills beyond it. */
export function heightAt(x: number, z: number): number {
  // rounded-square distance from the plateau
  const d = Math.pow(Math.pow(Math.abs(x), 6) + Math.pow(Math.abs(z), 6), 1 / 6);
  const t = smoothstep(FLAT, FLAT + RAMP, d);
  if (t <= 0) return 0;
  const hills = (fbm(x * 0.011 + 3.1, z * 0.011 + 7.7, 4) - 0.38) * 26;
  const swell = (d - FLAT) * 0.05;
  return t * (hills + swell);
}

export interface Terrain {
  mesh: THREE.Mesh;
  uniforms: { uTime: { value: number } };
}

export function createTerrain(): Terrain {
  const SIZE = 460;
  const SEG = 184;
  const geom = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
  geom.rotateX(-Math.PI / 2);
  const pos = geom.getAttribute('position') as THREE.BufferAttribute;
  const uv = geom.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, heightAt(x, z));
    uv.setXY(i, x / 7, -z / 7);
  }
  geom.computeVertexNormals();

  const map = grassTexture();
  const mat = new THREE.MeshStandardMaterial({ map, roughness: 0.95, metalness: 0 });
  const uniforms = { uTime: { value: 0 }, uHalf: { value: HALF } };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vWPos;
uniform float uHalf;
float gHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gNoise(vec2 p){
  vec2 i = floor(p); vec2 f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(gHash(i), gHash(i+vec2(1,0)), f.x), mix(gHash(i+vec2(0,1)), gHash(i+vec2(1,1)), f.x), f.y);
}`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
{
  vec2 wp = vWPos.xz;
  float n = gNoise(wp * 0.03) * 0.55 + gNoise(wp * 0.09) * 0.3 + gNoise(wp * 0.4) * 0.15;
  vec3 lush = vec3(0.80, 0.98, 0.66);
  vec3 dry  = vec3(1.16, 1.04, 0.70);
  diffuseColor.rgb *= mix(lush, dry, smoothstep(0.32, 0.78, n));
  // mown lawn stripes on the property
  float inside = 1.0 - smoothstep(uHalf + 1.0, uHalf + 4.0, max(abs(wp.x), abs(wp.y)));
  float stripe = step(0.5, fract(wp.x / 8.0));
  diffuseColor.rgb *= 1.0 + inside * (stripe * 0.07 - 0.02);
  // slightly darker, cooler grass on the hills far away
  float far = smoothstep(uHalf + 10.0, uHalf + 120.0, length(wp));
  diffuseColor.rgb *= mix(vec3(1.0), vec3(0.86, 0.94, 0.9), far);
}`,
      );
  };
  const mesh = new THREE.Mesh(geom, mat);
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  return { mesh, uniforms };
}
