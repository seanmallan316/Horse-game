export type StructureKind = 'stable' | 'arena';
export type Rot = 0 | 1 | 2 | 3;
export type ToolId = 'select' | 'stable' | 'arena' | 'path' | 'demolish';

export interface Structure {
  id: number;
  kind: StructureKind;
  gx: number;
  gz: number;
  rot: Rot;
}

export interface HorseStats {
  stamina: number;
  speed: number;
  agility: number;
  temperament: number;
}

export type HorseTask = 'resting' | 'toArena' | 'training' | 'toStall';
export type Gait = 'idle' | 'walk' | 'trot' | 'canter';
export type Surface = 'stall' | 'path' | 'sand' | 'grass';
export type TrainMode = 'lunge' | 'loop';

export interface Vec2 {
  x: number;
  z: number;
}

export interface HorseSpec {
  name: string;
  breed: string;
  coat: string;
  mane: string;
  socks: boolean;
  blaze: boolean;
  age: number;
  price: number;
  stats: HorseStats;
}

export interface Horse extends HorseSpec {
  id: number;
  energy: number; // 0..100 (100 = fresh)
  hunger: number; // 0..100 (100 = starving)
  morale: number; // 0..100
  stableId: number;
  stall: number;
  scheduled: boolean;
  task: HorseTask;
  x: number;
  z: number;
  heading: number; // radians, 0 = facing +Z
  gait: Gait;
  surface: Surface;
  route: Vec2[];
  routeIdx: number;
  /** outbound route stall -> arena, reversed to walk home */
  outRoute: Vec2[];
  lane: number;
  arenaId: number;
  trainMode: TrainMode;
  trainAngle: number;
  trainMinutes: number;
  restBoost: number; // minutes of boosted rest remaining
  lastTrainSlot: number;
  lastCompDay: number;
  wins: number;
  sessions: number;
}

export interface LogEntry {
  day: number;
  text: string;
  amount: number;
}

export interface GameState {
  version: number;
  funds: number;
  reputation: number;
  minutes: number; // total game minutes since day 1 00:00
  speed: 0 | 1 | 3;
  structures: Structure[];
  paths: number[]; // tile indices
  horses: Horse[];
  market: HorseSpec[];
  marketWeek: number;
  nextId: number;
  log: LogEntry[];
  gameOver: boolean;
  seed: number;
}

export type Quality = 'performance' | 'ultra';

export interface Settings {
  quality: Quality;
  volume: number; // 0..1
  muted: boolean;
}
