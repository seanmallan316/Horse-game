import * as THREE from 'three';

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export const SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter'];
/** each season lasts a week of game days */
export const SEASON_DAYS = 7;

interface SeasonLook {
  grass: THREE.Color;
  leaf: THREE.Color;
  leafK: number;
  evergreenSnow: number;
  snow: number;
  fall: 'petals' | 'none' | 'leaves' | 'snow';
}

const LOOKS: Record<Season, SeasonLook> = {
  spring: { grass: new THREE.Color(0.96, 1.08, 0.92), leaf: new THREE.Color('#ffc2dc'), leafK: 0.38, evergreenSnow: 0, snow: 0, fall: 'petals' },
  summer: { grass: new THREE.Color(1, 1, 1), leaf: new THREE.Color('#ffffff'), leafK: 0, evergreenSnow: 0, snow: 0, fall: 'none' },
  autumn: { grass: new THREE.Color(1.3, 0.97, 0.5), leaf: new THREE.Color('#e8742a'), leafK: 0.78, evergreenSnow: 0, snow: 0, fall: 'leaves' },
  winter: { grass: new THREE.Color(0.92, 0.96, 1.02), leaf: new THREE.Color('#e4eaee'), leafK: 0.72, evergreenSnow: 0.38, snow: 0.8, fall: 'snow' },
};

export function seasonOf(minutes: number): Season {
  const day = Math.floor(minutes / 1440);
  return SEASONS[Math.floor(day / SEASON_DAYS) % 4];
}

/** Current blended season values: the last half day of a season fades into the next one. */
export function seasonState(minutes: number): SeasonLook & { season: Season; next: Season; k: number } {
  const days = minutes / 1440;
  const idx = Math.floor(days / SEASON_DAYS) % 4;
  const into = (days % SEASON_DAYS) / SEASON_DAYS;
  const k = THREE.MathUtils.smoothstep(into, 1 - 0.5 / SEASON_DAYS, 1);
  const a = LOOKS[SEASONS[idx]];
  const b = LOOKS[SEASONS[(idx + 1) % 4]];
  return {
    season: SEASONS[idx],
    next: SEASONS[(idx + 1) % 4],
    k,
    grass: a.grass.clone().lerp(b.grass, k),
    leaf: a.leafK > 0 && b.leafK > 0 ? a.leaf.clone().lerp(b.leaf, k) : (k < 0.5 ? a.leaf : b.leaf).clone(),
    leafK: THREE.MathUtils.lerp(a.leafK, b.leafK, k),
    evergreenSnow: THREE.MathUtils.lerp(a.evergreenSnow, b.evergreenSnow, k),
    snow: THREE.MathUtils.lerp(a.snow, b.snow, k),
    fall: k < 0.5 ? a.fall : b.fall,
  };
}

const COLORS: Record<'petals' | 'leaves' | 'snow', string[]> = {
  petals: ['#ffd1e6', '#ffffff', '#ffb3d1', '#fff0f6'],
  leaves: ['#e8742a', '#d94f2a', '#f2b33d', '#b8621f'],
  snow: ['#ffffff', '#f2f7ff', '#e9f2ff'],
};

/**
 * Cheap seasonal particles around the camera: blossom petals in spring, falling leaves in autumn,
 * snowflakes in winter. One Points draw call; motion is done in the vertex shader.
 */
export class SeasonParticles {
  readonly points: THREE.Points;
  private uniforms = {
    uTime: { value: 0 },
    uCenter: { value: new THREE.Vector3() },
    uFall: { value: 1 },
    uFlutter: { value: 1 },
    uSize: { value: 1 },
    uAlpha: { value: 0 },
    uRound: { value: 1 },
    uLight: { value: 1 },
  };
  private kind: 'petals' | 'leaves' | 'snow' | 'none' = 'none';
  private colors: THREE.BufferAttribute;
  private alpha = 0;

  constructor(count: number) {
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count);
    const col = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = Math.random();
      pos[i * 3 + 1] = Math.random();
      pos[i * 3 + 2] = Math.random();
      seed[i] = Math.random();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    this.colors = new THREE.BufferAttribute(col, 3);
    g.setAttribute('aColor', this.colors);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: `
        attribute float aSeed; attribute vec3 aColor;
        uniform float uTime; uniform vec3 uCenter; uniform float uFall; uniform float uFlutter; uniform float uSize;
        varying vec3 vColor; varying float vSpin; varying float vNear;
        void main() {
          vColor = aColor;
          vec3 box = vec3(44.0, 20.0, 44.0);
          float t = uTime * uFall * (0.7 + aSeed * 0.6);
          vec3 p = position * box;
          p.y = mod(p.y - t, box.y);
          p.x += sin(uTime * 0.9 + aSeed * 40.0) * uFlutter + uTime * 0.6 * uFlutter;
          p.z += cos(uTime * 0.7 + aSeed * 31.0) * uFlutter * 0.7;
          // wrap around the point the camera looks at so particles never run out
          p.xz = mod(p.xz - uCenter.xz + box.xz * 0.5, box.xz) + uCenter.xz - box.xz * 0.5;
          vSpin = sin(uTime * 3.0 + aSeed * 20.0);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          // flakes right in front of the lens would be big fuzzy blobs: cap their size and fade them out
          gl_PointSize = min(uSize * (0.7 + aSeed * 0.6) * 1400.0 / -mv.z, 9.0);
          vNear = smoothstep(4.0, 12.0, -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform float uAlpha; uniform float uRound; uniform float uLight;
        varying vec3 vColor; varying float vSpin; varying float vNear;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          // round flakes, or squashed spinning leaves / petals
          vec2 q = mix(vec2(c.x * (1.0 + abs(vSpin) * 1.4), c.y), c, uRound);
          float d = length(q);
          float a = smoothstep(0.5, 0.32, d) * uAlpha * vNear;
          if (a < 0.02) discard;
          gl_FragColor = vec4(vColor * uLight, a);
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  private setKind(kind: 'petals' | 'leaves' | 'snow' | 'none'): void {
    if (kind === this.kind) return;
    this.kind = kind;
    if (kind === 'none') return;
    const pal = COLORS[kind].map((c) => new THREE.Color(c));
    for (let i = 0; i < this.colors.count; i++) {
      const c = pal[Math.floor(Math.random() * pal.length)];
      this.colors.setXYZ(i, c.r, c.g, c.b);
    }
    this.colors.needsUpdate = true;
    const u = this.uniforms;
    u.uFall.value = kind === 'snow' ? 1.3 : kind === 'leaves' ? 1.6 : 0.8;
    u.uFlutter.value = kind === 'snow' ? 0.6 : 1.5;
    u.uSize.value = kind === 'snow' ? 0.2 : 0.26;
    u.uRound.value = kind === 'snow' ? 1 : 0;
  }

  /** amount: 0..1 density (snow gets heavier in bad weather), light: daylight 0..1 */
  update(dt: number, center: THREE.Vector3, kind: 'petals' | 'leaves' | 'snow' | 'none', amount: number, light: number): void {
    const want = kind === 'none' ? 0 : amount;
    if (kind !== 'none' && kind !== this.kind) {
      // fade out, then swap colours
      this.alpha = Math.max(0, this.alpha - dt * 0.8);
      if (this.alpha <= 0.01) this.setKind(kind);
    } else this.alpha += (want - this.alpha) * Math.min(1, dt * 0.8);
    this.uniforms.uAlpha.value = this.alpha;
    this.points.visible = this.alpha > 0.01;
    this.uniforms.uTime.value += dt;
    this.uniforms.uCenter.value.copy(center);
    this.uniforms.uLight.value = 0.35 + 0.65 * light;
  }
}
