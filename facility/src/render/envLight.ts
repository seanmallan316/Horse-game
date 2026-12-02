import * as THREE from 'three';
import type { Sky } from '../world/sky';

/**
 * Image-based lighting from the live sky: a tiny scene holding a copy of the sky dome (sharing
 * its uniforms) and a grass-coloured ground disc is baked into a PMREM environment map whenever
 * the time of day or weather has changed enough. Materials then get soft sky/ground reflections.
 */
export class EnvLight {
  private pmrem: THREE.PMREMGenerator;
  private envScene = new THREE.Scene();
  private target: THREE.WebGLRenderTarget | null = null;
  private lastKey = '';
  private ground: THREE.MeshBasicMaterial;

  constructor(
    renderer: THREE.WebGLRenderer,
    private scene: THREE.Scene,
    sky: Sky,
    private every: number,
  ) {
    this.pmrem = new THREE.PMREMGenerator(renderer);
    const dome = new THREE.Mesh(sky.mesh.geometry, sky.mesh.material);
    dome.scale.setScalar(0.5);
    this.envScene.add(dome);
    this.ground = new THREE.MeshBasicMaterial({ color: '#5f7d3a' });
    const disc = new THREE.Mesh(new THREE.CircleGeometry(200, 24).rotateX(-Math.PI / 2), this.ground);
    disc.position.y = -2;
    this.envScene.add(disc);
  }

  /** Re-bake when the hour bucket / weather / night level changes. */
  update(hours: number, cloud: number, night: number, grass: THREE.Color): void {
    const key = `${Math.floor(hours * this.every)}:${Math.round(cloud * 4)}:${Math.round(night * 5)}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    this.ground.color.copy(grass).multiplyScalar(1 - night * 0.85);
    const rt = this.pmrem.fromScene(this.envScene, 0, 0.5, 1000);
    this.target?.dispose();
    this.target = rt;
    this.scene.environment = rt.texture;
    this.scene.environmentIntensity = 0.45 - 0.13 * night;
  }
}
