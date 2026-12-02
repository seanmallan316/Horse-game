import * as THREE from 'three';
import { HALF } from '../core/constants';
import { mulberry32 } from '../core/rng';

/**
 * Ambient life, all animated in vertex shaders (no per-frame CPU work):
 *  - fireflies blinking over the pasture at dusk/night
 *  - butterflies fluttering over the grass by day
 *  - a small flock of birds circling high overhead by day
 */
export class Critters {
  readonly group = new THREE.Group();
  private uniforms = {
    uTime: { value: 0 },
    uDay: { value: 1 },
    uNight: { value: 0 },
    uLight: { value: new THREE.Color(1, 1, 1) },
    /** pixels per metre at 1 m distance (viewport height / (2 tan(fov/2))) */
    uPx: { value: 1200 },
  };

  constructor(density: number) {
    const rand = mulberry32(99);
    if (density <= 0) return;

    // ---------------------------------------------------------------- fireflies
    const nF = Math.round(160 * density);
    const fPos = new Float32Array(nF * 3);
    const fSeed = new Float32Array(nF);
    for (let i = 0; i < nF; i++) {
      const edge = rand() < 0.65;
      const a = rand() * Math.PI * 2;
      const r = edge ? HALF + 1 + rand() * 6 : rand() * HALF;
      fPos[i * 3] = edge ? Math.cos(a) * r : (rand() - 0.5) * HALF * 2;
      fPos[i * 3 + 1] = 0.4 + rand() * 2.2;
      fPos[i * 3 + 2] = edge ? Math.sin(a) * r : (rand() - 0.5) * HALF * 2;
      fSeed[i] = rand() * 100;
    }
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.BufferAttribute(fPos, 3));
    fg.setAttribute('aSeed', new THREE.BufferAttribute(fSeed, 1));
    const fm = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `
        attribute float aSeed; uniform float uTime; uniform float uNight; uniform float uPx; varying float vA;
        void main() {
          vec3 p = position;
          p.x += sin(uTime * 0.4 + aSeed) * 1.2;
          p.z += cos(uTime * 0.33 + aSeed * 1.3) * 1.2;
          p.y += sin(uTime * 0.7 + aSeed * 2.1) * 0.35;
          float blink = pow(max(0.0, sin(uTime * (1.3 + fract(aSeed) * 1.5) + aSeed)), 6.0);
          vA = blink * uNight;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = clamp((0.12 + blink * 0.22) * uPx / -mv.z, 1.5, 14.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        varying float vA;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.0, d) * vA;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vec3(1.0, 0.92, 0.45) * 2.2 * a, a);
        }`,
    });
    const flies = new THREE.Points(fg, fm);
    flies.frustumCulled = false;
    this.group.add(flies);

    // ---------------------------------------------------------------- butterflies
    const nB = Math.round(36 * density);
    const wing = new THREE.BufferGeometry();
    // two wings as triangles hinged on the body axis (z)
    wing.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([0, 0, 0.06, -0.13, 0, 0.09, 0, 0, -0.06, 0, 0, 0.06, 0, 0, -0.06, 0.13, 0, 0.09, 0, 0, -0.06, -0.11, 0, -0.08, 0, 0, 0.02, 0, 0, -0.06, 0, 0, 0.02, 0.11, 0, -0.08], 3),
    );
    wing.computeVertexNormals();
    const bGeom = new THREE.InstancedBufferGeometry();
    bGeom.setAttribute('position', wing.getAttribute('position'));
    const bData = new Float32Array(nB * 4);
    const bCol = new Float32Array(nB * 3);
    const palette = [[1, 0.85, 0.2], [1, 1, 0.95], [0.95, 0.55, 0.15], [0.55, 0.75, 1], [1, 0.6, 0.75]];
    for (let i = 0; i < nB; i++) {
      bData[i * 4] = (rand() - 0.5) * HALF * 2.1;
      bData[i * 4 + 1] = (rand() - 0.5) * HALF * 2.1;
      bData[i * 4 + 2] = rand() * 100;
      bData[i * 4 + 3] = 0.8 + rand() * 0.6;
      bCol.set(palette[Math.floor(rand() * palette.length)], i * 3);
    }
    bGeom.setAttribute('aData', new THREE.InstancedBufferAttribute(bData, 4));
    bGeom.setAttribute('aCol', new THREE.InstancedBufferAttribute(bCol, 3));
    bGeom.instanceCount = nB;
    const bm = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      side: THREE.DoubleSide,
      vertexShader: `
        attribute vec4 aData; attribute vec3 aCol; uniform float uTime; uniform float uDay; uniform vec3 uLight; varying vec3 vC;
        void main() {
          float t = uTime * 0.35 * aData.w + aData.z;
          vec3 c = vec3(aData.x + sin(t) * 6.0 + sin(t * 2.3) * 2.0, 0.6 + abs(sin(t * 3.7)) * 0.9, aData.y + cos(t * 0.8) * 6.0);
          vec3 vel = vec3(cos(t) * 6.0 + cos(t * 2.3) * 4.6, 0.0, -sin(t * 0.8) * 4.8);
          float ang = atan(vel.x, vel.z);
          vec3 p = position;
          float flap = sin(uTime * 22.0 * aData.w + aData.z) * 0.9;
          float side = sign(p.x);
          float r = abs(p.x);
          p.y = r * sin(flap) ;
          p.x = side * r * cos(flap);
          float s = sin(ang), co = cos(ang);
          p = vec3(p.x * co + p.z * s, p.y, -p.x * s + p.z * co);
          p *= 1.6 * uDay;
          vC = aCol * uLight;
          gl_Position = projectionMatrix * viewMatrix * vec4(c + p, 1.0);
        }`,
      fragmentShader: `
        varying vec3 vC;
        void main() { gl_FragColor = vec4(vC, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    const butterflies = new THREE.Mesh(bGeom, bm);
    butterflies.frustumCulled = false;
    this.group.add(butterflies);

    // ---------------------------------------------------------------- birds
    const nBird = Math.round(9 * density) + 3;
    const birdShape = new THREE.BufferGeometry();
    birdShape.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.25, -0.9, 0, -0.15, 0, 0, -0.1, 0, 0, 0.25, 0, 0, -0.1, 0.9, 0, -0.15], 3));
    const birdGeom = new THREE.InstancedBufferGeometry();
    birdGeom.setAttribute('position', birdShape.getAttribute('position'));
    const birdData = new Float32Array(nBird * 4);
    for (let i = 0; i < nBird; i++) {
      birdData[i * 4] = 30 + rand() * 30;
      birdData[i * 4 + 1] = 26 + rand() * 14;
      birdData[i * 4 + 2] = rand() * 6.28;
      birdData[i * 4 + 3] = (rand() - 0.5) * 18;
    }
    birdGeom.setAttribute('aData', new THREE.InstancedBufferAttribute(birdData, 4));
    birdGeom.instanceCount = nBird;
    const birdMat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      side: THREE.DoubleSide,
      transparent: true,
      vertexShader: `
        attribute vec4 aData; uniform float uTime; uniform float uDay;
        void main() {
          float a = uTime * 0.12 + aData.z;
          vec3 c = vec3(cos(a) * aData.x + aData.w, aData.y + sin(uTime * 0.5 + aData.z) * 1.5, sin(a) * aData.x * 0.8);
          vec3 p = position;
          float flap = sin(uTime * 7.0 + aData.z * 5.0) * 0.6;
          p.y += abs(p.x) * flap;
          float h = -a;
          float s = sin(h), co = cos(h);
          p = vec3(p.x * co + p.z * s, p.y, -p.x * s + p.z * co) * uDay;
          gl_Position = projectionMatrix * viewMatrix * vec4(c + p, 1.0);
        }`,
      fragmentShader: `void main() { gl_FragColor = vec4(0.16, 0.14, 0.13, 0.85); }`,
    });
    const birds = new THREE.Mesh(birdGeom, birdMat);
    birds.frustumCulled = false;
    this.group.add(birds);
  }

  setViewport(heightPx: number, fovDeg: number): void {
    this.uniforms.uPx.value = heightPx / (2 * Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2));
  }

  update(time: number, day: number, night: number, rain: number, light: THREE.Color): void {
    this.uniforms.uTime.value = time;
    this.uniforms.uDay.value = Math.max(0, day * (1 - rain));
    this.uniforms.uNight.value = night * (1 - rain);
    this.uniforms.uLight.value.copy(light);
  }
}
