import * as THREE from 'three';

const MAX = 96;

/**
 * Warm pools of lamplight on the ground under every lantern and lamp post at night. Real point lights
 * are few (or none on Performance), so these soft additive discs do the cosy part: one draw call.
 */
export class LampPools {
  readonly mesh: THREE.InstancedMesh;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();
  private p = new THREE.Vector3();

  constructor() {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, '#fff');
    grad.addColorStop(0.35, '#9a9a9a');
    grad.addColorStop(1, '#000');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffb35c,
      alphaMap: new THREE.CanvasTexture(c),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
      fog: false,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.name = 'lampPools';
  }

  /** lamp bulb positions (world); a pool is laid on the ground below each one */
  setLamps(lamps: THREE.Vector3[]): void {
    let n = 0;
    for (const l of lamps) {
      if (n >= MAX) break;
      // taller lamps throw a wider, softer pool
      const r = THREE.MathUtils.clamp(2.2 + l.y * 1.1, 2.6, 6.5);
      this.p.set(l.x, 0.05, l.z);
      this.s.set(r * 2, 1, r * 2);
      this.m.compose(this.p, this.q, this.s);
      this.mesh.setMatrixAt(n++, this.m);
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  update(night: number, strength = 1): void {
    const mat = this.mesh.material as THREE.MeshBasicMaterial;
    mat.opacity = THREE.MathUtils.smoothstep(night, 0.35, 0.9) * 0.42 * strength;
    this.mesh.visible = mat.opacity > 0.01 && this.mesh.count > 0;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    const mat = this.mesh.material as THREE.MeshBasicMaterial;
    mat.alphaMap?.dispose();
    mat.dispose();
  }
}
