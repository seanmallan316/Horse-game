import * as THREE from 'three';
import { HALF } from '../core/constants';
import { assets, cloneWithMaterials } from '../assets/assets';
import { heightAt } from './terrain';

const H = HALF + 3.2;
const LANE_X = 1.8;
const FAR = H + 70;
const STOP = H + 6;

/**
 * Horse trailer (truck + trailer) that drives up the entrance road when a horse arrives and
 * drives away when one leaves for a show. Purely decorative; skipped without the model.
 */
export class Trailer {
  private obj: THREE.Object3D | null = null;
  private z = FAR;
  private state: 'idle' | 'in' | 'wait' | 'out' = 'idle';
  private wait = 0;

  constructor(private scene: THREE.Scene) {}

  drive(kind: 'in' | 'out'): void {
    const src = assets.prop('horse_trailer');
    if (!src) return;
    if (!this.obj) {
      this.obj = cloneWithMaterials(src);
      this.scene.add(this.obj);
    }
    this.obj.visible = true;
    this.z = kind === 'in' ? FAR : STOP;
    this.state = kind;
  }

  update(dt: number): void {
    if (!this.obj || this.state === 'idle') return;
    const speed = 9;
    if (this.state === 'in') {
      this.z -= speed * dt * Math.max(0.25, Math.min(1, (this.z - STOP) / 12));
      if (this.z <= STOP + 0.05) {
        this.state = 'wait';
        this.wait = 4;
      }
    } else if (this.state === 'wait') {
      this.wait -= dt;
      if (this.wait <= 0) this.state = 'out';
    } else {
      this.z += speed * dt;
      if (this.z > FAR) {
        this.state = 'idle';
        this.obj.visible = false;
      }
    }
    const going = this.state === 'out';
    const x = going ? -LANE_X : LANE_X;
    this.obj.position.set(x, heightAt(x, this.z) + 0.02, this.z);
    // follow the slope of the hill
    const a = heightAt(x, this.z + 2);
    const b = heightAt(x, this.z - 2);
    this.obj.rotation.set(0, going ? 0 : Math.PI, 0);
    this.obj.rotateX((going ? -1 : 1) * Math.atan2(a - b, 4));
  }
}
