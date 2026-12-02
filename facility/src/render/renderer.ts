import * as THREE from 'three';
import type { Quality } from '../core/types';

export interface QualityPreset {
  shadowMapSize: number;
  shadowType: THREE.ShadowMapType;
  pixelRatio: number;
  particles: number;
  trees: number;
  antialias: boolean;
}

export function qualityPreset(q: Quality): QualityPreset {
  if (q === 'performance') {
    return { shadowMapSize: 1024, shadowType: THREE.PCFShadowMap, pixelRatio: 1, particles: 90, trees: 70, antialias: false };
  }
  return {
    shadowMapSize: 4096,
    shadowType: THREE.PCFSoftShadowMap,
    pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
    particles: 420,
    trees: 230,
    antialias: true,
  };
}

export function createRenderer(container: HTMLElement, preset: QualityPreset): THREE.WebGLRenderer {
  const renderer = new THREE.WebGLRenderer({ antialias: preset.antialias, powerPreference: 'high-performance' });
  renderer.setPixelRatio(preset.pixelRatio);
  renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = preset.shadowType;
  renderer.domElement.className = 'game-canvas';
  container.appendChild(renderer.domElement);
  return renderer;
}
