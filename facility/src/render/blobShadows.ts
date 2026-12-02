import * as THREE from 'three';

/** push(x, y, z, width, length, heading) adds one soft blob */
export type BlobPush = (x: number, y: number, z: number, w: number, l: number, heading: number) => void;
export type BlobSource = (push: BlobPush) => void;

const MAX = 160;

/**
 * Cheap contact shadows for Performance quality (no ambient occlusion there): one instanced, soft
 * radial-gradient quad under every horse, person and farm animal so they sit on the ground instead
 * of floating. One draw call for all of them.
 */
export class BlobShadows {
  readonly mesh: THREE.InstancedMesh;
  private sources: BlobSource[] = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  private up = new THREE.Vector3(0, 1, 0);
  private n = 0;

  constructor() {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    // alphaMap reads the green channel: white centre fading to black edge
    grad.addColorStop(0, '#fff');
    grad.addColorStop(0.5, '#d0d0d0');
    grad.addColorStop(1, '#000');
    g.fillStyle = '#000';
    g.fillRect(0, 0, 64, 64);
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x1a1408,
      alphaMap: tex,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      fog: true,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.name = 'blobShadows';
  }

  add(src: BlobSource): void {
    this.sources.push(src);
  }

  private push: BlobPush = (x, y, z, w, l, heading) => {
    if (this.n >= MAX || !Number.isFinite(x + y + z)) return;
    this.q.setFromAxisAngle(this.up, heading);
    this.p.set(x, y + 0.03, z);
    this.s.set(w, 1, l);
    this.m.compose(this.p, this.q, this.s);
    this.mesh.setMatrixAt(this.n++, this.m);
  };

  /** night: 0..1, blobs fade a little in the dark where there is no strong key light */
  update(night: number): void {
    this.n = 0;
    for (const src of this.sources) src(this.push);
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    (this.mesh.material as THREE.MeshBasicMaterial).opacity = 0.5 - night * 0.15;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    const mat = this.mesh.material as THREE.MeshBasicMaterial;
    mat.alphaMap?.dispose();
    mat.dispose();
  }
}
