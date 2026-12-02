import * as THREE from 'three';
import { dustSprite } from './textures';

/** Pooled dust puffs rendered as soft, fading, growing points. */
export class DustSystem {
  readonly points: THREE.Points;
  private pos: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private maxLife: Float32Array;
  private size: Float32Array;
  private alpha: Float32Array;
  private color: Float32Array;
  private next = 0;
  private count: number;
  private material: THREE.ShaderMaterial;

  constructor(count: number, additive = false) {
    this.count = count;
    this.pos = new Float32Array(count * 3);
    this.vel = new Float32Array(count * 3);
    this.life = new Float32Array(count);
    this.maxLife = new Float32Array(count).fill(1);
    this.size = new Float32Array(count);
    this.alpha = new Float32Array(count);
    this.color = new Float32Array(count * 3);
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geom.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    geom.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    geom.setAttribute('aColor', new THREE.BufferAttribute(this.color, 3));
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        map: { value: dustSprite() },
        uScale: { value: 400 },
        uLight: { value: new THREE.Color(1, 1, 1) },
      },
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: `
        attribute float aSize; attribute float aAlpha; attribute vec3 aColor;
        uniform float uScale;
        varying float vAlpha; varying vec3 vColor;
        void main() {
          vAlpha = aAlpha; vColor = aColor;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * uScale / -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform sampler2D map; uniform vec3 uLight;
        varying float vAlpha; varying vec3 vColor;
        void main() {
          vec4 t = texture2D(map, gl_PointCoord);
          float a = t.a * vAlpha;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vColor * uLight, a);
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(geom, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
  }

  setViewportHeight(px: number): void {
    this.material.uniforms.uScale.value = px * 0.9;
  }

  setLight(c: THREE.Color, intensity: number): void {
    (this.material.uniforms.uLight.value as THREE.Color).copy(c).multiplyScalar(intensity);
  }

  emit(x: number, y: number, z: number, n: number, kind: 'sand' | 'dirt' | 'water' | 'sparkle' | 'breath', strength = 1): void {
    for (let k = 0; k < n; k++) {
      const i = this.next;
      this.next = (this.next + 1) % this.count;
      this.pos[i * 3] = x + (Math.random() - 0.5) * 0.3;
      this.pos[i * 3 + 1] = y + Math.random() * 0.1;
      this.pos[i * 3 + 2] = z + (Math.random() - 0.5) * 0.3;
      this.vel[i * 3] = (Math.random() - 0.5) * 0.9 * strength;
      this.vel[i * 3 + 1] = (0.25 + Math.random() * 0.5) * strength;
      this.vel[i * 3 + 2] = (Math.random() - 0.5) * 0.9 * strength;
      this.maxLife[i] = 0.9 + Math.random() * 1.1;
      this.life[i] = this.maxLife[i];
      if (kind === 'sparkle') {
        const hue = Math.random();
        this.color.set(hue < 0.6 ? [1.6, 1.25, 0.45] : hue < 0.8 ? [1.5, 0.8, 1.1] : [0.8, 1.3, 1.6], i * 3);
        this.vel[i * 3 + 1] = 0.8 + Math.random() * 1.6;
        this.maxLife[i] = this.life[i] = 1.0 + Math.random() * 0.9;
      } else if (kind === 'breath') {
        // frosty breath: a soft white puff drifting forward and up
        this.color.set([0.95, 0.97, 1.0], i * 3);
        this.vel[i * 3] *= 0.4;
        this.vel[i * 3 + 1] = 0.12 + Math.random() * 0.1;
        this.vel[i * 3 + 2] *= 0.4;
        this.maxLife[i] = this.life[i] = 1.1 + Math.random() * 0.5;
      } else if (kind === 'sand') this.color.set([0.86, 0.76, 0.6], i * 3);
      else if (kind === 'water') {
        this.color.set([0.82, 0.9, 0.98], i * 3);
        this.vel[i * 3 + 1] = -0.4 - Math.random() * 0.6;
        this.maxLife[i] = this.life[i] = 0.5 + Math.random() * 0.4;
      } else this.color.set([0.6, 0.48, 0.36], i * 3);
    }
  }

  update(dt: number): void {
    for (let i = 0; i < this.count; i++) {
      if (this.life[i] <= 0) {
        this.alpha[i] = 0;
        continue;
      }
      this.life[i] -= dt;
      const t = 1 - this.life[i] / this.maxLife[i];
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.vel[i * 3] *= 0.96;
      this.vel[i * 3 + 1] *= 0.94;
      this.vel[i * 3 + 2] *= 0.96;
      this.size[i] = 0.35 + t * 1.3;
      this.alpha[i] = Math.sin(Math.min(1, t * 3) * Math.PI * 0.5) * (1 - t) * 0.55;
    }
    const g = this.points.geometry;
    (g.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (g.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
    (g.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;
    (g.getAttribute('aColor') as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.material.dispose();
  }
}
