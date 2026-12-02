import * as THREE from 'three';

function canvasTex(draw: (g: CanvasRenderingContext2D, s: number) => void, size = 64): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  draw(g, size);
  const t = new THREE.CanvasTexture(c);
  t.needsUpdate = true;
  return t;
}

const hoofTex = (): THREE.CanvasTexture =>
  canvasTex((g, s) => {
    g.strokeStyle = 'rgba(255,255,255,1)';
    g.lineWidth = s * 0.13;
    g.beginPath();
    g.arc(s / 2, s / 2, s * 0.3, Math.PI * 0.12, Math.PI * 1.88);
    g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.45)';
    g.beginPath();
    g.arc(s / 2, s / 2, s * 0.22, 0, Math.PI * 2);
    g.fill();
  });

const ringTex = (): THREE.CanvasTexture =>
  canvasTex((g, s) => {
    const grd = g.createRadialGradient(s / 2, s / 2, s * 0.32, s / 2, s / 2, s * 0.48);
    grd.addColorStop(0, 'rgba(255,255,255,0)');
    grd.addColorStop(0.5, 'rgba(255,255,255,1)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, s, s);
  });

const puddleTex = (): THREE.CanvasTexture =>
  canvasTex((g, s) => {
    const grd = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.65, 'rgba(255,255,255,0.9)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.beginPath();
    for (let i = 0; i <= 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const r = s * (0.36 + 0.1 * Math.sin(a * 3 + 1) + 0.05 * Math.cos(a * 5));
      const x = s / 2 + Math.cos(a) * r;
      const y = s / 2 + Math.sin(a) * r * 0.8;
      if (i) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
    g.fill();
  }, 128);

/**
 * Pool of short-lived flat decals (hoofprints, rain ripples), faded and scaled in the vertex
 * shader from a per-instance birth time, so adding one only writes a few floats.
 */
class DecalPool {
  readonly mesh: THREE.Mesh;
  private birth: Float32Array;
  private xform: Float32Array;
  private next = 0;
  private uniforms: Record<string, THREE.IUniform>;

  constructor(count: number, tex: THREE.Texture, color: string, life: number, grow: number, opacity: number) {
    const base = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const g = new THREE.InstancedBufferGeometry();
    g.index = base.index;
    g.setAttribute('position', base.getAttribute('position'));
    g.setAttribute('uv', base.getAttribute('uv'));
    this.birth = new Float32Array(count).fill(-1e6);
    this.xform = new Float32Array(count * 4);
    g.setAttribute('aBirth', new THREE.InstancedBufferAttribute(this.birth, 1));
    g.setAttribute('aXform', new THREE.InstancedBufferAttribute(this.xform, 4));
    g.instanceCount = count;
    this.uniforms = {
      map: { value: tex },
      uTime: { value: 0 },
      uLife: { value: life },
      uGrow: { value: grow },
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: opacity },
      uLight: { value: new THREE.Color(1, 1, 1) },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
      vertexShader: `
        attribute float aBirth; attribute vec4 aXform; uniform float uTime; uniform float uLife; uniform float uGrow;
        varying vec2 vUv; varying float vA;
        void main() {
          float age = (uTime - aBirth) / uLife;
          vA = age < 0.0 || age > 1.0 ? 0.0 : 1.0 - age;
          float sc = aXform.w * mix(1.0, 1.0 + uGrow, age);
          float s = sin(aXform.z), c = cos(aXform.z);
          vec3 p = position * sc;
          p = vec3(p.x * c + p.z * s, 0.0, -p.x * s + p.z * c);
          vUv = uv;
          gl_Position = projectionMatrix * viewMatrix * vec4(p + vec3(aXform.x, 0.06, aXform.y), 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D map; uniform vec3 uColor; uniform vec3 uLight; uniform float uOpacity; varying vec2 vUv; varying float vA;
        void main() {
          float a = texture2D(map, vUv).a * vA * uOpacity;
          if (a < 0.01) discard;
          gl_FragColor = vec4(uColor * uLight, a);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  add(x: number, z: number, rot: number, scale: number, time: number): void {
    const i = this.next;
    this.next = (this.next + 1) % this.birth.length;
    this.birth[i] = time;
    this.xform.set([x, z, rot, scale], i * 4);
    const g = this.mesh.geometry;
    (g.getAttribute('aBirth') as THREE.BufferAttribute).needsUpdate = true;
    (g.getAttribute('aXform') as THREE.BufferAttribute).needsUpdate = true;
  }

  update(time: number, light: THREE.Color, opacityScale = 1): void {
    this.uniforms.uTime.value = time;
    (this.uniforms.uLight.value as THREE.Color).copy(light);
    this.mesh.visible = opacityScale > 0.01;
  }
}

/** Hoofprints in sand/dirt, rain ripples and reflective puddles on wet paths. */
export class Decals {
  readonly group = new THREE.Group();
  private prints: DecalPool;
  private ripples: DecalPool;
  private puddles: THREE.InstancedMesh;
  private puddleMat: THREE.MeshStandardMaterial;
  private printColorSand = new THREE.Color('#8c7350');
  private printColorDirt = new THREE.Color('#4a3524');
  private tmp = new THREE.Color();

  constructor(count: number) {
    this.prints = new DecalPool(count, hoofTex(), '#6e5638', 45, 0, 0.55);
    this.ripples = new DecalPool(Math.max(60, count / 2), ringTex(), '#dfe8ee', 1.1, 2.2, 0.55);
    this.group.add(this.prints.mesh, this.ripples.mesh);
    this.puddleMat = new THREE.MeshStandardMaterial({
      color: '#a9bcc6',
      roughness: 0.03,
      metalness: 0.0,
      envMapIntensity: 1.6,
      alphaMap: puddleTex(),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    this.puddles = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.puddleMat, 64);
    this.puddles.count = 0;
    this.puddles.renderOrder = 1;
    this.puddles.receiveShadow = true;
    this.group.add(this.puddles);
  }

  hoofprint(x: number, z: number, heading: number, sandy: boolean, time: number): void {
    this.prints.add(x, z, heading, 0.22, time);
    // colour is shared; nudge towards the surface the latest print was made on
    this.tmp.copy(sandy ? this.printColorSand : this.printColorDirt);
    (this.prints.mesh.material as THREE.ShaderMaterial).uniforms.uColor.value.lerp(this.tmp, 0.05);
  }

  ripple(x: number, z: number, time: number): void {
    this.ripples.add(x, z, 0, 0.18 + Math.random() * 0.12, time);
  }

  /** Place puddles on a deterministic subset of path tiles / sand spots. */
  setPuddleSpots(spots: { x: number; z: number; s: number; r: number }[]): void {
    const m = new THREE.Matrix4();
    const n = Math.min(spots.length, 64);
    for (let i = 0; i < n; i++) {
      const p = spots[i];
      m.compose(new THREE.Vector3(p.x, 0.045, p.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.r), new THREE.Vector3(p.s, 1, p.s * 0.8));
      this.puddles.setMatrixAt(i, m);
    }
    this.puddles.count = n;
    this.puddles.instanceMatrix.needsUpdate = true;
  }

  update(time: number, wetness: number, light: THREE.Color): void {
    this.prints.update(time, light);
    (this.prints.mesh.material as THREE.ShaderMaterial).uniforms.uOpacity.value = 0.5 * (1 - wetness * 0.5);
    this.ripples.update(time, light, wetness);
    this.puddleMat.opacity = Math.max(0, wetness - 0.25) * 0.75;
    this.puddles.visible = this.puddleMat.opacity > 0.01;
  }
}
