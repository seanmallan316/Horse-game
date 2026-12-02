import * as THREE from 'three';
import type { Sky } from './sky';

interface Key {
  h: number;
  sun: string;
  sunI: number;
  hemiSky: string;
  hemiGround: string;
  hemiI: number;
  top: string;
  horizon: string;
  fog: string;
  exposure: number;
}

const SUN_SCALE = 2.2;
const HEMI_SCALE = 1.75;

// moonlit, not murky: a cool blue key from the moon, a softer blue sky fill and a neutral (not green)
// bounce from the ground, so horses and buildings still read; lamps add warm pools (render/lampPools)
const NIGHT: Omit<Key, 'h'> = {
  sun: '#a9bff0',
  sunI: 0.4,
  hemiSky: '#5f78b4',
  hemiGround: '#262a33',
  hemiI: 0.62,
  top: '#07102a',
  horizon: '#22325a',
  fog: '#1b2640',
  exposure: 1.16,
};

const KEYS: Key[] = [
  { h: 0, ...NIGHT },
  { h: 4.6, ...NIGHT },
  { h: 5.6, sun: '#ff8f5a', sunI: 0.5, hemiSky: '#56689a', hemiGround: '#2a2418', hemiI: 0.45, top: '#26386a', horizon: '#e79a6c', fog: '#8f7a74', exposure: 1.0 },
  { h: 6.6, sun: '#ffac6a', sunI: 2.2, hemiSky: '#9fb2d6', hemiGround: '#4c3c22', hemiI: 0.68, top: '#4673b6', horizon: '#ffc38d', fog: '#e6bf98', exposure: 1.06 },
  { h: 8.2, sun: '#ffcf96', sunI: 2.9, hemiSky: '#aac3e4', hemiGround: '#544428', hemiI: 0.78, top: '#4a7ec4', horizon: '#f6d6ae', fog: '#e4d3ba', exposure: 1.04 },
  { h: 12.5, sun: '#fff0d6', sunI: 3.2, hemiSky: '#b6cfee', hemiGround: '#5a4a2e', hemiI: 0.8, top: '#3f78c6', horizon: '#d9e5ee', fog: '#d8e1e4', exposure: 1.0 },
  { h: 16.2, sun: '#ffdcaa', sunI: 3.0, hemiSky: '#b0c8e6', hemiGround: '#5a4a2c', hemiI: 0.76, top: '#4479c2', horizon: '#ecdcc0', fog: '#e2d8c4', exposure: 1.0 },
  { h: 18.0, sun: '#ffb366', sunI: 2.7, hemiSky: '#b4b8d6', hemiGround: '#5c4428', hemiI: 0.68, top: '#5276bb', horizon: '#ffc07a', fog: '#efc392', exposure: 1.02 },
  { h: 19.3, sun: '#ffa862', sunI: 1.9, hemiSky: '#aa9cc4', hemiGround: '#46351f', hemiI: 0.72, top: '#40508e', horizon: '#ffa766', fog: '#d6966c', exposure: 1.05 },
  { h: 20.3, sun: '#e08a62', sunI: 0.6, hemiSky: '#5a5486', hemiGround: '#20181a', hemiI: 0.5, top: '#1c2450', horizon: '#7a4a68', fog: '#4a3a50', exposure: 1.0 },
  { h: 21.4, ...NIGHT },
  { h: 24, ...NIGHT },
];

const GREY_SUN = new THREE.Color('#c9ced2');
const GREY_SKY = new THREE.Color('#a4adb5');
const GREY_TOP = new THREE.Color('#7f8a94');
const GREY_HOR = new THREE.Color('#b9bec1');
const ca = new THREE.Color();
const cb = new THREE.Color();
function mixHex(a: string, b: string, t: number, out: THREE.Color): THREE.Color {
  ca.set(a);
  cb.set(b);
  return out.copy(ca).lerp(cb, t);
}

export interface LightingRig {
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  fog: THREE.Fog;
  update(hours: number, focus: THREE.Vector3, camDist: number, cloud?: number, rain?: number): void;
  nightFactor: number;
  exposure: number;
}

/** Sun/moon, sky light and fog, all driven by the in-game hour. */
export function createLighting(scene: THREE.Scene, sky: Sky, setLamps: (level: number) => void): LightingRig {
  const sun = new THREE.DirectionalLight('#ffd8a0', 3);
  sun.castShadow = true;
  const sc = sun.shadow.camera;
  sc.left = -64;
  sc.right = 64;
  sc.top = 64;
  sc.bottom = -64;
  sc.near = 10;
  sc.far = 400;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  scene.add(sun);
  scene.add(sun.target);

  const hemi = new THREE.HemisphereLight('#b0c8e8', '#4e4028', 0.7);
  scene.add(hemi);

  const fog = new THREE.Fog('#e0d0b8', 150, 420);
  scene.fog = fog;

  const sunDir = new THREE.Vector3();
  const moonDir = new THREE.Vector3(-0.35, 0.8, 0.45).normalize();
  const tmp = new THREE.Color();

  const rig: LightingRig = {
    sun,
    hemi,
    fog,
    nightFactor: 0,
    exposure: 1,
    update(hours: number, focus: THREE.Vector3, camDist: number, cloud = 0, rain = 0) {
      const h = ((hours % 24) + 24) % 24;
      let i = 0;
      while (i < KEYS.length - 2 && KEYS[i + 1].h <= h) i++;
      const a = KEYS[i];
      const b = KEYS[i + 1];
      const t = (h - a.h) / Math.max(1e-6, b.h - a.h);

      // sun path: rises in the east (+X), arcs through the south (+Z), sets in the west
      const s = ((h - 5.9) / 14.3) * Math.PI;
      const el = Math.sin(s) * THREE.MathUtils.degToRad(50);
      sunDir.set(Math.cos(s) * Math.cos(el), Math.sin(el), 0.55 + Math.sin(s) * 0.35).normalize();
      const sunUp = THREE.MathUtils.smoothstep(sunDir.y, -0.02, 0.1);
      const dir = sunDir.clone().lerp(moonDir, 1 - sunUp).normalize();
      // keep shadows from getting absurdly long near the horizon
      if (dir.y < 0.34) {
        dir.y = 0.34;
        dir.normalize();
      }
      // fit the shadow frustum to what the camera can see (whole play area when zoomed out)
      const extent = THREE.MathUtils.clamp(camDist * 0.85, 22, 66);
      if (Math.abs(extent - sc.right) > 0.5) {
        sc.left = sc.bottom = -extent;
        sc.right = sc.top = extent;
        sc.updateProjectionMatrix();
      }
      sun.position.copy(focus).addScaledVector(dir, 200);
      sun.target.position.copy(focus);
      sun.target.updateMatrixWorld();

      mixHex(a.sun, b.sun, t, sun.color);
      const rawSun = THREE.MathUtils.lerp(a.sunI, b.sunI, t);
      sun.intensity = rawSun * SUN_SCALE;
      mixHex(a.hemiSky, b.hemiSky, t, hemi.color);
      mixHex(a.hemiGround, b.hemiGround, t, hemi.groundColor);
      hemi.intensity = THREE.MathUtils.lerp(a.hemiI, b.hemiI, t) * HEMI_SCALE;
      mixHex(a.top, b.top, t, sky.uniforms.topColor.value);
      mixHex(a.horizon, b.horizon, t, sky.uniforms.horizonColor.value);
      mixHex(a.fog, b.fog, t, fog.color);
      sky.uniforms.groundColor.value.copy(fog.color).multiplyScalar(0.85);
      sky.uniforms.sunDir.value.copy(sunDir);
      sky.uniforms.sunColor.value.copy(mixHex(a.sun, b.sun, t, tmp));
      rig.exposure = THREE.MathUtils.lerp(a.exposure, b.exposure, t);

      const night = 1 - THREE.MathUtils.smoothstep(rawSun, 0.4, 1.6);
      rig.nightFactor = night;
      sky.uniforms.night.value = night;
      setLamps(night * 3.2);

      // overcast / rain: dimmer, greyer, cooler, foggier
      if (cloud > 0.001) {
        const day = 1 - night * 0.85;
        sun.intensity *= 1 - 0.72 * cloud;
        sun.color.lerp(GREY_SUN, 0.6 * cloud);
        hemi.color.lerp(tmp.copy(GREY_SKY).multiplyScalar(day), 0.7 * cloud);
        hemi.intensity *= 1 - 0.12 * cloud;
        sky.uniforms.topColor.value.lerp(tmp.copy(GREY_TOP).multiplyScalar(day), 0.85 * cloud);
        sky.uniforms.horizonColor.value.lerp(tmp.copy(GREY_HOR).multiplyScalar(day), 0.85 * cloud);
        fog.color.lerp(tmp.copy(GREY_HOR).multiplyScalar(day * 0.92), 0.8 * cloud);
        sky.uniforms.sunColor.value.multiplyScalar(1 - 0.9 * cloud);
        sky.uniforms.night.value *= 1 - cloud;
        rig.exposure *= 1 - 0.06 * cloud;
      }
      fog.near = (camDist * 1.3 + 40) * (1 - 0.55 * rain);
      fog.far = fog.near + 320 * (1 - 0.45 * rain);
    },
  };
  return rig;
}
