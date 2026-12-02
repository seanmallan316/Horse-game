import * as THREE from 'three';
import { HALF } from '../core/constants';

/** Isometric-style perspective rig: pan, clamped zoom, 90-degree animated rotation. */
export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  readonly target = new THREE.Vector3(0, 0, 6);
  private goalTarget = new THREE.Vector3(0, 0, 6);
  yaw = Math.PI / 4;
  private goalYaw = Math.PI / 4;
  private pitch = THREE.MathUtils.degToRad(48);
  distance = 92;
  private goalDistance = 92;
  minDist = 14;
  readonly maxDist = 135;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(32, aspect, 0.5, 1400);
    this.apply();
  }

  /** When set, the camera keeps following this point until the player pans. */
  follow: (() => { x: number; z: number } | null) | null = null;
  /** Height of the followed point (close-ups look at a horse's body, not its hooves). */
  lift = 0;
  /** calm motion: no long swoops; turns and zooms happen at once */
  calm = false;
  /** 0 = normal view, 1 = tilted up to look at the night sky */
  tiltGoal = 0;
  private tilt = 0;

  rotate(steps: number): void {
    this.goalYaw += (steps * Math.PI) / 2;
  }

  zoom(factor: number): void {
    this.goalDistance = THREE.MathUtils.clamp(this.goalDistance * factor, this.minDist, this.maxDist);
  }

  /** Turn the view by a small angle right away (two-finger twist). */
  rotateBy(rad: number): void {
    this.goalYaw += rad;
    this.yaw += rad;
  }

  /** Rotate (animated) to the given yaw via the shortest way round. */
  rotateTo(yaw: number): void {
    let d = yaw - this.goalYaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.goalYaw += d;
  }

  setZoom(d: number, _smooth = false): void {
    if (_smooth) {
      this.goalDistance = THREE.MathUtils.clamp(d, this.minDist, this.maxDist);
      return;
    }
    this.goalDistance = this.distance = THREE.MathUtils.clamp(d, this.minDist, this.maxDist);
  }

  /** Pan by screen-space amounts expressed in "fraction of view height". */
  panScreen(dx: number, dy: number): void {
    const k = this.distance * 0.75;
    this.panWorld(-dx * k, dy * k);
  }

  /** Pan along camera-aligned ground axes (right, forward) in metres. */
  panWorld(right: number, forward: number): void {
    this.follow = null;
    const cy = Math.cos(this.goalYaw);
    const sy = Math.sin(this.goalYaw);
    this.goalTarget.x += right * cy - forward * sy;
    this.goalTarget.z += -right * sy - forward * cy;
    const lim = HALF + 12;
    this.goalTarget.x = THREE.MathUtils.clamp(this.goalTarget.x, -lim, lim);
    this.goalTarget.z = THREE.MathUtils.clamp(this.goalTarget.z, -lim, lim);
  }

  focus(x: number, z: number): void {
    this.lift = 0;
    this.goalTarget.set(x, 0, z);
  }

  update(dt: number): void {
    if (this.follow) {
      const p = this.follow();
      if (p) this.goalTarget.set(p.x, this.lift, p.z);
      else this.follow = null;
    }
    this.goalTarget.y = this.lift;
    const k = 1 - Math.exp(-dt * 9);
    this.tilt += (this.tiltGoal - this.tilt) * (this.calm ? 1 : 1 - Math.exp(-dt * 1.8));
    if (this.calm) {
      this.yaw = this.goalYaw;
      this.distance = this.goalDistance;
      // big jumps (going to a horse or a show) cut straight there; small moves stay smooth
      if (this.target.distanceTo(this.goalTarget) > 6) this.target.copy(this.goalTarget);
      else this.target.lerp(this.goalTarget, Math.min(1, dt * 14));
    } else {
      this.yaw += (this.goalYaw - this.yaw) * (1 - Math.exp(-dt * 7));
      this.distance += (this.goalDistance - this.distance) * k;
      this.target.lerp(this.goalTarget, k);
    }
    this.apply();
  }

  private apply(): void {
    // tilt towards the horizon when zoomed in for a more cinematic close-up
    const z = THREE.MathUtils.clamp((this.distance - 14) / (70 - 14), 0, 1);
    this.pitch = THREE.MathUtils.degToRad(THREE.MathUtils.lerp(THREE.MathUtils.lerp(30, 48, z), 3, this.tilt));
    const cp = Math.cos(this.pitch);
    this.camera.position.set(
      this.target.x + Math.sin(this.yaw) * cp * this.distance,
      this.target.y + Math.sin(this.pitch) * this.distance,
      this.target.z + Math.cos(this.yaw) * cp * this.distance,
    );
    this.camera.lookAt(this.target);
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }
}
