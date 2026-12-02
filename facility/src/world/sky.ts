import * as THREE from 'three';

export interface Sky {
  mesh: THREE.Mesh;
  uniforms: {
    topColor: { value: THREE.Color };
    horizonColor: { value: THREE.Color };
    groundColor: { value: THREE.Color };
    sunDir: { value: THREE.Vector3 };
    sunColor: { value: THREE.Color };
    night: { value: number };
  };
}

/** Gradient sky dome with a sun disc/halo and faint stars at night. */
export function createSky(): Sky {
  const uniforms = {
    topColor: { value: new THREE.Color('#4a7fc4') },
    horizonColor: { value: new THREE.Color('#f4d6b0') },
    groundColor: { value: new THREE.Color('#6d7a5a') },
    sunDir: { value: new THREE.Vector3(0.5, 0.4, 0.5).normalize() },
    sunColor: { value: new THREE.Color('#ffd9a0') },
    night: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: `
      uniform vec3 topColor; uniform vec3 horizonColor; uniform vec3 groundColor;
      uniform vec3 sunDir; uniform vec3 sunColor; uniform float night;
      varying vec3 vDir;
      float hash(vec3 p){ return fract(sin(dot(p, vec3(12.9898, 78.233, 45.164))) * 43758.5453); }
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = mix(horizonColor, topColor, pow(clamp(h, 0.0, 1.0), 0.55));
        col = mix(col, groundColor, smoothstep(0.0, -0.25, h));
        float sd = max(dot(d, normalize(sunDir)), 0.0);
        float above = smoothstep(-0.12, 0.05, sunDir.y);
        col += sunColor * (pow(sd, 900.0) * 6.0 + pow(sd, 18.0) * 0.35 + pow(sd, 4.0) * 0.12) * above;
        // stars
        vec3 q = floor(d * 280.0);
        float s = step(0.9975, hash(q)) * smoothstep(0.05, 0.4, h) * night;
        col += vec3(s) * 0.9;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(500, 32, 16), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  mesh.name = 'sky';
  return { mesh, uniforms };
}
