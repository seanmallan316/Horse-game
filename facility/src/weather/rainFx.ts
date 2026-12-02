import * as THREE from 'three';

/**
 * GPU rain: instanced thin streaks whose fall and wrap-around are computed entirely in the
 * vertex shader around the camera focus, so there is no per-frame CPU work.
 */
export class RainFx {
  readonly mesh: THREE.Mesh;
  private uniforms = {
    uTime: { value: 0 },
    uCenter: { value: new THREE.Vector3() },
    uIntensity: { value: 0 },
    uColor: { value: new THREE.Color('#c9d6e3') },
    uSize: { value: 60 },
  };

  constructor(count: number) {
    const base = new THREE.PlaneGeometry(0.025, 0.75);
    const geom = new THREE.InstancedBufferGeometry();
    geom.index = base.index;
    geom.setAttribute('position', base.getAttribute('position'));
    const offs = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      offs[i * 4] = Math.random();
      offs[i * 4 + 1] = Math.random();
      offs[i * 4 + 2] = Math.random();
      offs[i * 4 + 3] = 0.8 + Math.random() * 0.4;
    }
    geom.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offs, 4));
    geom.instanceCount = count;
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: `
        attribute vec4 aOffset;
        uniform float uTime; uniform vec3 uCenter; uniform float uIntensity; uniform float uSize;
        varying float vAlpha;
        void main() {
          float H = 26.0;
          float fall = 16.0 * aOffset.w;
          float y = mod(aOffset.y * H - uTime * fall, H);
          vec3 c = uCenter;
          // wrap streak positions into a box that follows the camera focus
          float x = (aOffset.x - 0.5) * uSize;
          float z = (aOffset.z - 0.5) * uSize;
          vec3 world = vec3(c.x + x, y, c.z + z);
          world.x += y * 0.06; // slight wind slant
          // billboard around the vertical axis towards the camera
          vec3 toCam = normalize(cameraPosition - world);
          vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toCam));
          vec3 p = world + right * position.x + vec3(0.0, position.y, 0.0);
          // hide drops beyond the current intensity
          float camD = distance(cameraPosition, world);
          vAlpha = step(aOffset.w - 0.8, uIntensity * 0.4) * 0.5 * smoothstep(6.0, 16.0, camD);
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `
        uniform vec3 uColor; varying float vAlpha;
        void main() {
          if (vAlpha < 0.01) discard;
          gl_FragColor = vec4(uColor, vAlpha);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(geom, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.mesh.visible = false;
  }

  update(time: number, center: THREE.Vector3, intensity: number, camDist: number, light: THREE.Color): void {
    this.mesh.visible = intensity > 0.02;
    this.uniforms.uTime.value = time;
    this.uniforms.uCenter.value.copy(center);
    this.uniforms.uIntensity.value = intensity;
    this.uniforms.uSize.value = THREE.MathUtils.clamp(camDist * 1.1, 30, 120);
    this.uniforms.uColor.value.copy(light);
  }
}
