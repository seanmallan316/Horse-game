import * as THREE from 'three';
import type { Quality } from '../core/types';

export interface QualityPreset {
  shadowMapSize: number;
  shadowType: THREE.ShadowMapType;
  pixelRatio: number;
  particles: number;
  trees: number;
  antialias: boolean;
  rain: number;
  ao: boolean;
  bloom: boolean;
  softShadows: boolean;
  critters: number;
  decals: number;
  lampLights: number;
  groundCover: number;
  /** lowest pixel ratio adaptive resolution may drop to */
  minPixelRatio: number;
}

export function qualityPreset(q: Quality): QualityPreset {
  if (q === 'performance') {
    // phones have 2-3 device pixels per CSS pixel: rendering at 1 made the whole farm look blurred, so use up
    // to 1.5 there, and never drop below one device pixel per CSS pixel
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    return { shadowMapSize: 1024, shadowType: THREE.PCFShadowMap, pixelRatio: dpr, particles: 140, trees: 70, antialias: false, rain: 1600, ao: false, bloom: false, softShadows: false, critters: 0.4, decals: 120, lampLights: 0, groundCover: 0.45, minPixelRatio: Math.min(1, dpr) };
  }
  return {
    shadowMapSize: 4096,
    shadowType: THREE.PCFSoftShadowMap,
    pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
    particles: 420,
    trees: 230,
    antialias: true,
    rain: 4500,
    ao: true,
    bloom: true,
    softShadows: true,
    critters: 1,
    decals: 400,
    lampLights: 4,
    groundCover: 1.4,
    minPixelRatio: 1,
  };
}

export function createRenderer(container: HTMLElement, preset: QualityPreset): THREE.WebGLRenderer {
  const renderer = new THREE.WebGLRenderer({ antialias: preset.antialias, powerPreference: 'high-performance' });
  renderer.setPixelRatio(preset.pixelRatio);
  renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // Khronos PBR Neutral: keeps the toy colours true while rolling off bright highlights softly
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = preset.softShadows ? THREE.VSMShadowMap : preset.shadowType;
  renderer.domElement.className = 'game-canvas';
  container.appendChild(renderer.domElement);
  return renderer;
}
