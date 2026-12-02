import * as THREE from 'three';
import { HALF } from '../core/constants';

/** Farm view: always a high, steep isometric-style look down at the farm (like the very first build). */
export const FARM_PITCH_FAR = 54;
export const FARM_PITCH_NEAR = 48;
/** closest the farm view may come (further in only inside the care game, rides and shows) */
export const FARM_MIN_DIST = 34;
export const FARM_DEFAULT_DIST = 92;

/**
 * Isometric-style perspective rig: pan, clamped zoom, 90-degree animated rotation.
 * Two modes: the farm overview (steep pitch at every zoom, never low or near-horizontal) and an explicit
 * close-up (care mini-game, ride mode, show day) that may come close and tilt; leaving a close-up returns
 * to the overview.
 */
export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  readonly target = new THREE.Vector3(0, 0, 6);
  private goalTarget = new THREE.Vector3(0, 0, 6);
  yaw = Math.PI / 4;
  private goalYaw = Math.PI / 4;
  private pitch = THREE.MathUtils.degToRad(FARM_PITCH_FAR);
  distance = FARM_DEFAULT_DIST;
  private goalDistance = FARM_DEFAULT_DIST;
  /** in a close-up this is set by the close-up; in the farm view it is FARM_MIN_DIST */
  minDist = FARM_MIN_DIST;
  maxDist = 135;
  private aspect = 1;
  /** explicit close-up (care game, ride, show day) */
  private close = false;
  private saved: { dist: number; yaw: number; target: THREE.Vector3 } | null = null;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(32, aspect, 0.5, 1400);
    this.resize(aspect);
    this.apply();
  }

  /** When set, the camera keeps following this point until the player pans. */
  follow: (() => { x: number; z: number } | null) | null = null;
  /** Height of the followed point (close-ups look at a horse's body, not its hooves). */
  lift = 0;
  /** calm motion: no long swoops; turns and zooms happen at once */
  calm = false;
  /** 0 = normal view, 1 = tilted up (only honoured in a close-up) */
  tiltGoal = 0;
  private tilt = 0;

  get closeUp(): boolean {
    return this.close;
  }

  /** Enter an explicit close-up (care game, ride, show); remembers the farm view to come back to. */
  beginCloseUp(minDist: number): void {
    if (!this.close) this.saved = { dist: this.goalDistance, yaw: this.goalYaw, target: this.goalTarget.clone() };
    this.close = true;
    this.minDist = minDist;
  }

  /** Leave the close-up: back to the steep farm overview where the player was. */
  endCloseUp(): void {
    if (!this.close) return;
    this.close = false;
    this.minDist = FARM_MIN_DIST;
    this.tiltGoal = 0;
    this.lift = 0;
    this.follow = null;
    const s = this.saved;
    this.saved = null;
    this.goalDistance = THREE.MathUtils.clamp(Math.max(s?.dist ?? FARM_DEFAULT_DIST, 56), this.minDist, this.maxDist);
    if (s) {
      this.goalTarget.copy(s.target).setY(0);
      this.rotateTo(s.yaw);
    }
  }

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

  /** Distance that fits a square area `size` metres across on this screen (portrait phones step back). */
  fitDistance(size: number): number {
    const v = THREE.MathUtils.degToRad(this.camera.fov / 2);
    const hTan = Math.tan(v) * this.aspect;
    const tan = Math.min(Math.tan(v) * 1.15, hTan);
    return THREE.MathUtils.clamp((size / 2) / tan, FARM_MIN_DIST, this.maxDist);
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
    this.goalTarget.y = this.close ? this.lift : 0;
    if (!this.close) this.goalDistance = Math.max(this.goalDistance, FARM_MIN_DIST);
    const k = 1 - Math.exp(-dt * 9);
    const tiltGoal = this.close ? this.tiltGoal : 0;
    this.tilt += (tiltGoal - this.tilt) * (this.calm ? 1 : 1 - Math.exp(-dt * 1.8));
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
    let deg: number;
    if (this.close) {
      // close-ups (care, ride, show) may look lower for a friendlier view of the horse
      const z = THREE.MathUtils.clamp((this.distance - 6) / (60 - 6), 0, 1);
      deg = THREE.MathUtils.lerp(THREE.MathUtils.lerp(30, 48, z), 3, this.tilt);
    } else {
      // farm view: steep at every zoom (a little less steep when zoomed in, never low)
      const z = THREE.MathUtils.clamp((this.distance - FARM_MIN_DIST) / (110 - FARM_MIN_DIST), 0, 1);
      deg = THREE.MathUtils.lerp(FARM_PITCH_NEAR, FARM_PITCH_FAR, z);
    }
    this.pitch = THREE.MathUtils.degToRad(deg);
    const cp = Math.cos(this.pitch);
    this.camera.position.set(
      this.target.x + Math.sin(this.yaw) * cp * this.distance,
      this.target.y + Math.sin(this.pitch) * this.distance,
      this.target.z + Math.cos(this.yaw) * cp * this.distance,
    );
    this.camera.lookAt(this.target);
  }

  resize(aspect: number): void {
    this.aspect = aspect;
    // tall phone screens: a wider vertical field of view (and a little more room to zoom out) so the farm
    // still fits across the narrow width
    const portrait = THREE.MathUtils.clamp((1 - aspect) / 0.55, 0, 1);
    this.camera.fov = THREE.MathUtils.lerp(32, 44, portrait);
    this.maxDist = THREE.MathUtils.lerp(135, 175, portrait);
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }
}
