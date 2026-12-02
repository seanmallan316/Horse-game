import * as THREE from 'three';

/** A big soft rainbow that appears after rain: a gentle see-through arc across the top of the view. */
export class Rainbow {
  readonly mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;
  private level = 0;
  private goal = 0;
  private tmp = new THREE.Vector3();

  constructor() {
    const inner = 0.82;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uAlpha: { value: 0 }, uInner: { value: inner } },
      transparent: true,
      depthWrite: false,
      depthTest: false,
      fog: false,
      side: THREE.DoubleSide,
      vertexShader: `
        varying vec2 vP;
        void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform float uAlpha; uniform float uInner;
        varying vec2 vP;
        void main() {
          float r = length(vP);
          float t = clamp((r - uInner) / (1.0 - uInner), 0.0, 1.0);
          // violet inside -> red outside, pastel and soft at both edges
          vec3 c = clamp(abs(mod(t * 0.8 * 6.0 + vec3(4.0, 2.0, 0.0) * 1.0 + 3.0, 6.0) - 3.0) - 1.0, 0.0, 1.0);
          c = mix(c, vec3(1.0), 0.25);
          float edge = smoothstep(0.0, 0.18, t) * smoothstep(1.0, 0.8, t);
          // fade towards the ends of the arc
          float ends = smoothstep(0.0, 0.35, vP.y);
          gl_FragColor = vec4(c, edge * ends * uAlpha);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.RingGeometry(inner, 1, 96, 1, 0, Math.PI), this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
    this.mesh.visible = false;
  }

  /** Show the rainbow (it fades in, stays for `seconds`, then fades away). */
  show(): void {
    this.goal = 1;
  }

  hide(): void {
    this.goal = 0;
  }

  get visible(): boolean {
    return this.level > 0.02;
  }

  update(dt: number, camera: THREE.Camera, target: THREE.Vector3, dist: number): void {
    this.level += (this.goal - this.level) * Math.min(1, dt * 0.6);
    this.mat.uniforms.uAlpha.value = this.level * 0.5;
    this.mesh.visible = this.level > 0.01;
    if (!this.mesh.visible) return;
    // a big soft arc over the farm, facing the camera like a painted rainbow in the sky:
    // centred a little below the view so it spans the top half of the screen
    const q = camera.quaternion;
    const down = this.tmp.set(0, -1, 0).applyQuaternion(q);
    this.mesh.position.copy(target).addScaledVector(down, dist * 0.42);
    this.mesh.quaternion.copy(q);
    this.mesh.scale.setScalar(dist * 0.72);
  }
}
