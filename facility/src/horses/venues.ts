import type { Gait, HorseStats, TrainMode, Vec2, VenueKind } from '../core/types';
import { ARENA_HALF_X, ARENA_HALF_Z } from '../structures/defs';
import { S } from '../ui/strings';

/** A closed training figure in venue-local metres, parameterised by arc length. */
export interface Figure {
  pts: Vec2[];
  cum: number[];
  length: number;
  /** arc-length positions of jumps along the figure */
  jumps: number[];
}

export interface ModeInfo {
  label: string;
  gains: Partial<HorseStats>;
  speed: number;
  gait: Gait;
  advanced?: boolean;
}

export const MODE_INFO: Record<TrainMode, ModeInfo> = {
  lunge: { label: S.modes.lunge, gains: { agility: 1.1, temperament: 0.25, stamina: 0.3 }, speed: 4.4, gait: 'canter' },
  loop: { label: S.modes.loop, gains: { speed: 1, stamina: 1.1 }, speed: 5.8, gait: 'canter' },
  transitions: { label: S.modes.transitions, gains: { speed: 1.1, stamina: 1.1, agility: 0.4 }, speed: 5.2, gait: 'canter', advanced: true },
  course: { label: S.modes.course, gains: { agility: 1.25, speed: 0.9 }, speed: 5.4, gait: 'canter' },
  flatwork: { label: S.modes.flatwork, gains: { agility: 0.5, temperament: 0.3, stamina: 0.4 }, speed: 3.2, gait: 'trot' },
  gridwork: { label: S.modes.gridwork, gains: { agility: 1.5, speed: 0.8 }, speed: 5.0, gait: 'canter', advanced: true },
  circles: { label: S.modes.circles, gains: { temperament: 0.9, stamina: 0.6 }, speed: 3.0, gait: 'trot' },
  serpentine: { label: S.modes.serpentine, gains: { stamina: 1.0, temperament: 0.7, agility: 0.3 }, speed: 4.6, gait: 'canter' },
  lateral: { label: S.modes.lateral, gains: { temperament: 1.4, agility: 0.5, stamina: 0.4 }, speed: 2.4, gait: 'trot', advanced: true },
};

export function modesFor(kind: VenueKind, advanced: boolean): [TrainMode, TrainMode] {
  if (kind === 'jumping') return ['flatwork', advanced ? 'gridwork' : 'course'];
  if (kind === 'dressage') return ['circles', advanced ? 'lateral' : 'serpentine'];
  return ['lunge', advanced ? 'transitions' : 'loop'];
}

/** Show jumping course oval (shared with the course mesh so jumps line up). */
export const COURSE_A = 8.8;
export const COURSE_B = 5.0;
export const JUMP_ANGLES = [0.18, 0.5, 0.82, 1.18, 1.5, 1.82].map((k) => k * Math.PI);

export function lungeCenterLocal(lane: number): Vec2 {
  return lane === 1 ? { x: 4.8, z: 0.2 } : lane === 2 ? { x: 0, z: 0 } : { x: -4.8, z: 0.2 };
}
export const LUNGE_RADIUS = 3.3;

function closed(fn: (t: number) => Vec2, n = 96, jumpTs: number[] = []): Figure {
  const pts: Vec2[] = [];
  for (let i = 0; i <= n; i++) pts.push(fn((i / n) * Math.PI * 2));
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
  const jumps = jumpTs.map((t) => cum[Math.round((t / (Math.PI * 2)) * n)]);
  return { pts, cum, length: cum[cum.length - 1], jumps };
}

const cache = new Map<string, Figure>();

export function figureFor(kind: VenueKind, mode: TrainMode, lane: number): Figure {
  const key = `${kind}:${mode}:${lane}`;
  let f = cache.get(key);
  if (f) return f;
  if (kind === 'arena') {
    if (mode === 'lunge') {
      const c = lungeCenterLocal(lane);
      const r = lane === 2 ? 2.6 : LUNGE_RADIUS;
      f = closed((t) => ({ x: c.x + Math.cos(t) * r, z: c.z + Math.sin(t) * r }), 48);
    } else {
      const a = ARENA_HALF_X - 1.4 - lane * 1.3;
      const b = ARENA_HALF_Z - 1.3 - lane * 0.9;
      f = closed((t) => ({ x: Math.cos(t) * a, z: Math.sin(t) * b }));
    }
  } else if (kind === 'jumping') {
    if (mode === 'flatwork') {
      const a = 5.2 - lane * 0.6;
      const b = 2.6 - lane * 0.3;
      f = closed((t) => ({ x: Math.cos(t) * a, z: Math.sin(t) * b }), 64);
    } else {
      f = closed((t) => ({ x: Math.cos(t) * COURSE_A, z: Math.sin(t) * COURSE_B }), 128, JUMP_ANGLES);
    }
  } else {
    if (mode === 'circles') {
      const c = lane === 1 ? { x: 5.6, z: 0 } : lane === 2 ? { x: 0, z: 0 } : { x: -5.6, z: 0 };
      const r = lane === 2 ? 3.2 : 4.6;
      f = closed((t) => ({ x: c.x + Math.cos(t) * r, z: c.z + Math.sin(t) * r }), 64);
    } else {
      const a = 9.0 - lane * 1.2;
      const b = 4.4 - lane * 0.8;
      f = closed((t) => ({ x: Math.sin(t) * a, z: Math.sin(2 * t) * b * 0.5 + Math.cos(t) * b * 0.35 }), 128);
    }
  }
  cache.set(key, f);
  return f;
}

/** Point on the figure at arc length s (wraps). */
export function figurePoint(f: Figure, s: number): Vec2 {
  const L = f.length;
  let u = ((s % L) + L) % L;
  let lo = 0;
  let hi = f.cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (f.cum[mid] <= u) lo = mid;
    else hi = mid;
  }
  const seg = f.cum[hi] - f.cum[lo] || 1;
  u = (u - f.cum[lo]) / seg;
  const a = f.pts[lo];
  const b = f.pts[hi];
  return { x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u };
}

/** Arc length of the point on the figure closest to p. */
export function nearestS(f: Figure, p: Vec2): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < f.pts.length; i++) {
    const d = (f.pts[i].x - p.x) ** 2 + (f.pts[i].z - p.z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = f.cum[i];
    }
  }
  return best;
}

/** Jump phase 0..1 if the horse is crossing a jump at arc length s, else 0. */
export function jumpPhase(f: Figure, s: number, dir: number): number {
  const L = f.length;
  for (const j of f.jumps) {
    let d = (((s - j) % L) + L) % L;
    if (d > L / 2) d -= L;
    if (Math.abs(d) < 1.7) return Math.min(0.999, Math.max(0.001, (d * dir + 1.7) / 3.4));
  }
  return 0;
}
