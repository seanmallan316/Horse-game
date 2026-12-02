import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';
import type { QualityPreset } from './renderer';

/**
 * Final display-referred grade: warm/cool split toning, gentle contrast & saturation, vignette,
 * and soft sun shafts / light leak streaming in from the sun's screen direction (golden hour and
 * when clouds break after rain).
 */
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uVignette: { value: 0.32 },
    uSat: { value: 1.08 },
    uContrast: { value: 1.04 },
    uWarm: { value: new THREE.Vector3(1.02, 1.0, 0.96) },
    uShaftDir: { value: new THREE.Vector2(0.7, 0.7) },
    uShaft: { value: 0 },
    uShaftColor: { value: new THREE.Color('#ffd49a') },
    uTime: { value: 0 },
    uAspect: { value: 1.6 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uVignette; uniform float uSat; uniform float uContrast; uniform vec3 uWarm;
    uniform vec2 uShaftDir; uniform float uShaft; uniform vec3 uShaftColor; uniform float uTime; uniform float uAspect;
    varying vec2 vUv;
    float h1(float x) { return fract(sin(x * 91.7) * 43758.5453); }
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      vec3 col = c.rgb;
      // split tone: warm highlights, slightly cool shadows
      float l = dot(col, vec3(0.299, 0.587, 0.114));
      col *= mix(vec3(0.97, 0.99, 1.03), uWarm, smoothstep(0.15, 0.85, l));
      col = mix(vec3(l), col, uSat);
      col = (col - 0.5) * uContrast + 0.5;
      // sun shafts: a soft wash plus faint rays streaming from the sun side of the screen
      if (uShaft > 0.001) {
        vec2 p = vUv - 0.5; p.x *= uAspect;
        vec2 d = normalize(uShaftDir);
        float along = dot(p, d) * 0.9 + 0.5;
        float wash = pow(clamp(along, 0.0, 1.0), 2.2);
        vec2 perp = vec2(-d.y, d.x);
        float a = dot(p, perp) * 9.0;
        float rays = 0.55 + 0.45 * sin(a * 3.1 + h1(floor(a * 2.0)) * 6.0 + uTime * 0.05) * sin(a * 1.7 - uTime * 0.03);
        col += uShaftColor * wash * (0.55 + 0.45 * rays) * uShaft * 0.38;
      }
      // vignette
      vec2 q = vUv - 0.5;
      float v = smoothstep(0.85, 0.25, length(q * vec2(1.0, 0.85)));
      col *= mix(1.0 - uVignette, 1.0, v);
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), c.a);
    }`,
};

export interface GradeParams {
  shaft: number;
  shaftDir: THREE.Vector2;
  shaftColor: THREE.Color;
  warmth: number; // 0..1 (golden hour)
  night: number;
  time: number;
}

/** Post-processing chain. Ultra: MSAA + GTAO + bloom + grade. Performance: grade + FXAA only. */
export class PostFX {
  readonly composer: EffectComposer;
  private grade: ShaderPass;
  private fxaa: ShaderPass | null = null;
  private bloom: UnrealBloomPass | null = null;
  private ao: GTAOPass | null = null;

  constructor(
    private renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    preset: QualityPreset,
  ) {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const target = new THREE.WebGLRenderTarget(size.x, size.y, {
      type: THREE.HalfFloatType,
      samples: preset.antialias ? 4 : 0,
    });
    this.composer = new EffectComposer(renderer, target);
    this.composer.addPass(new RenderPass(scene, camera));
    if (preset.ao) {
      this.ao = new GTAOPass(scene, camera, size.x, size.y);
      this.ao.updateGtaoMaterial({ radius: 0.9, distanceExponent: 1.6, thickness: 1.2, scale: 1.1, samples: 12 });
      this.ao.blendIntensity = 0.85;
      this.composer.addPass(this.ao);
    }
    if (preset.bloom) {
      this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.22, 0.55, 0.88);
      this.composer.addPass(this.bloom);
    }
    this.composer.addPass(new OutputPass());
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
    if (!preset.antialias) {
      this.fxaa = new ShaderPass(FXAAShader);
      this.composer.addPass(this.fxaa);
    }
    this.setSize(renderer.domElement.clientWidth || window.innerWidth, renderer.domElement.clientHeight || window.innerHeight);
  }

  setSize(w: number, h: number): void {
    this.composer.setSize(w, h);
    const pr = this.renderer.getPixelRatio();
    if (this.fxaa) (this.fxaa.material.uniforms.resolution.value as THREE.Vector2).set(1 / (w * pr), 1 / (h * pr));
    this.grade.uniforms.uAspect.value = w / Math.max(1, h);
  }

  update(p: GradeParams): void {
    const u = this.grade.uniforms;
    u.uShaft.value = p.shaft;
    (u.uShaftDir.value as THREE.Vector2).copy(p.shaftDir);
    (u.uShaftColor.value as THREE.Color).copy(p.shaftColor);
    u.uTime.value = p.time;
    const w = p.warmth;
    (u.uWarm.value as THREE.Vector3).set(1.02 + 0.05 * w, 1.0 + 0.01 * w, 0.96 - 0.06 * w - 0.03 * p.night);
    u.uVignette.value = 0.28 + 0.12 * p.night;
    u.uSat.value = 1.08 - 0.12 * p.night;
    if (this.bloom) this.bloom.strength = 0.18 + 0.5 * p.night + 0.12 * w;
  }

  render(dt: number): void {
    this.composer.render(dt);
  }
}
