import * as THREE from 'three';

/**
 * A rainbow after rain: a thin, clearly coloured arc standing in the world just in front of the
 * middle of the view, so it seems to rise from behind the farm. It is depth-tested (nearer trees and
 * buildings hide it, the ground swallows its feet) and added on gently, never washing the view.
 */
export class Rainbow {
  readonly mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;
  private level = 0;
  private goal = 0;
  private tmp = new THREE.Vector3();

  constructor() {
    const inner = 0.92;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uAlpha: { value: 0 }, uInner: { value: inner } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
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
          // red outside -> violet inside, pure clear colours
          float h = (1.0 - t) * 0.8;
          vec3 c = clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
          float edge = smoothstep(0.0, 0.12, t) * smoothstep(1.0, 0.88, t);
          // fade towards the ends of the arc
          float ends = smoothstep(0.05, 0.75, vP.y);
          gl_FragColor = vec4(c, edge * ends * uAlpha);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.RingGeometry(inner, 1, 96, 1, 0, Math.PI), this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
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
    // stand it a little in front of the point the camera looks at, square to the view, centred
    // below the middle of the screen so the arc crosses the upper half and its feet sink into the farm
    const fwd = camera.getWorldDirection(this.tmp);
    this.mesh.position.copy(target).addScaledVector(fwd, -dist * 0.06);
    const up = this.tmp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    this.mesh.position.addScaledVector(up, -dist * 0.22);
    this.mesh.quaternion.copy(camera.quaternion);
    this.mesh.scale.setScalar(dist * 0.4);
  }
}
