export type DecorKind = 'bench' | 'lamppost' | 'flowerbed' | 'bunting' | 'pumpkins' | 'trough';
export type FriendKind = 'coop' | 'goatpen' | 'hutch' | 'duckpond';
export type StructureKind = 'stable' | 'arena' | 'feedbarn' | 'washbay' | 'jumping' | 'dressage' | 'breeding' | 'paddock' | FriendKind | DecorKind;
export type VenueKind = 'arena' | 'jumping' | 'dressage';
export type Rot = 0 | 1 | 2 | 3;
export type ToolId = 'select' | 'path' | 'demolish' | StructureKind;

export interface Structure {
  id: number;
  kind: StructureKind;
  gx: number;
  gz: number;
  rot: Rot;
  /** per-stall cleanliness 0..100 (stables and breeding barns) */
  clean?: number[];
  /** eggs waiting to be collected (chicken coop) */
  eggs?: number;
  /** player's paint colours */
  paint?: { wall?: string | null; roof?: string | null };
}

/** Horse body type (proportions on the shared rig). */
export type HorseType = 'riding' | 'pony' | 'draft' | 'arabian';

export interface HorseStats {
  stamina: number;
  speed: number;
  agility: number;
  temperament: number;
}

export type HorseTask = 'resting' | 'toArena' | 'training' | 'toStall' | 'toWash' | 'washing' | 'toPasture' | 'grazing';
export type Gait = 'idle' | 'walk' | 'trot' | 'canter';
export type Surface = 'stall' | 'path' | 'sand' | 'grass';
export type TrainMode = 'lunge' | 'loop' | 'transitions' | 'course' | 'flatwork' | 'gridwork' | 'circles' | 'serpentine' | 'lateral';
export type VenuePref = 'auto' | VenueKind;
export type Sex = 'mare' | 'stallion';
export type CoatPattern = 'solid' | 'dapple';
export type Trait = 'cheeky' | 'sleepy' | 'brave' | 'shy' | 'greedy' | 'cuddly';

export interface Vec2 {
  x: number;
  z: number;
}

export interface Boarder {
  owner: string;
  fee: number;
  satisfaction: number;
}

export interface HorseSpec {
  name: string;
  breed: string;
  coat: string;
  mane: string;
  socks: boolean;
  blaze: boolean;
  star?: boolean;
  pattern?: CoatPattern;
  /** coat genotype, e.g. "Ee Aa gg nn" (Extension, Agouti, Grey, Cream) */
  genes?: string;
  sex?: Sex;
  age: number;
  price: number;
  stats: HorseStats;
  /** rare magical horse: horn, pearly coat, rainbow mane */
  unicorn?: boolean;
  /** body type: pony, draft, arabian or riding horse */
  type?: HorseType;
}

/** Dress-up wardrobe: what a horse is wearing (colours are hex strings). */
export interface Outfit {
  crown?: boolean;
  bow?: string | null;
  blanket?: string | null;
  hat?: boolean;
  tack?: boolean;
}

export interface Horse extends HorseSpec {
  id: number;
  energy: number; // 0..100 (100 = fresh)
  hunger: number; // 0..100 (100 = starving)
  morale: number; // 0..100
  fatigue: number; // 0..100 accumulated training strain
  injuryDays: number; // >0 = injured, days remaining
  retired: boolean;
  boarder: Boarder | null;
  /** days until a foal is grown (0 = adult) */
  growDays: number;
  /** paddock the horse is turned out in (0 = none) */
  pastureId?: number;
  grazeMinutes?: number;
  /** 0..1 while rolling in the grass */
  rollT?: number;
  nextWander?: number;
  /** genetic stat ceiling for bred horses (null = default) */
  potential: HorseStats | null;
  venuePref: VenuePref;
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
  /** outbound route stall -> venue, reversed to walk home if needed */
  outRoute: Vec2[];
  lane: number;
  arenaId: number;
  washId: number;
  washMinutes: number;
  trainMode: TrainMode;
  /** arc-length position along the current training figure */
  trainAngle: number;
  trainMinutes: number;
  advanced: boolean;
  /** 0 = not jumping, otherwise jump phase 0..1 */
  jumpT: number;
  restBoost: number; // minutes of boosted rest remaining
  lastVetDay?: number;
  lastTrainSlot: number;
  lastCompDay: number;
  wins: number;
  sessions: number;
  outfit?: Outfit;
  /** game minute of the last happy nicker */
  nickerAt?: number;
  /** personality (given once) */
  trait?: Trait;
  /** game minute of the last full brush and of the last wash */
  lastBrush?: number;
  lastWash?: number;
  /** shiny clean coat until this game minute (after a brush and a wash on the same day) */
  shinyUntil?: number;
  /** trick progress 0..100 (100 = learned) */
  tricks?: Record<string, number>;
  /** game minute of the last trick practice */
  trickAt?: number;
  /** day of the last Talent show */
  talentDay?: number;
  /** giving a riding lesson right now (lunging with a little rider) */
  lesson?: boolean;
  /** id of this horse's best friend (made by sharing a field) */
  bestFriend?: number;
  /** minutes grazed together, per other horse */
  friendTime?: Record<number, number>;
  /** friendship with the kid, 0..100 (20 per heart; core/bond.ts) */
  bond?: number;
  /** day and amount of friendship gained today (daily cap) */
  bondDay?: number;
  bondToday?: number;
  /** favourite treat, and whether the kid has found it out yet */
  favTreat?: 'carrot' | 'apple' | 'sugar';
  favKnown?: boolean;
  /** the kid asked for training while the horse was busy: go as soon as it is back in its stall */
  trainNext?: boolean;
  /** a 3- or 5-heart horse walking over to the kid (world point, until game minute) */
  lure?: { x: number; z: number; until: number; gate?: boolean };
}

export type StaffRole = 'groom' | 'trainer' | 'vet';
export type StaffTask = 'idle' | 'walking' | 'working';

export interface StaffSpec {
  name: string;
  role: StaffRole;
  skill: number; // 1..5
  wage: number; // per day
}

export interface StaffJob {
  kind: 'fetch' | 'groom' | 'coach' | 'treat' | 'rest';
  targetId: number; // structure id
  stall: number;
  horseId: number;
}

export interface Staff extends StaffSpec {
  id: number;
  x: number;
  z: number;
  heading: number;
  task: StaffTask;
  route: Vec2[];
  routeIdx: number;
  atId: number; // structure the staff member is currently at (0 = outside)
  job: StaffJob | null;
  timer: number; // game minutes of work remaining
  supplies: number; // groom: feed rounds carried
  thinkCooldown: number;
}

export type Discipline = 'dressage' | 'jumping' | 'xc';
export type Tier = 'local' | 'regional' | 'national';

export interface Trophy {
  day: number;
  horse: string;
  discipline: Discipline;
  tier: Tier;
  placing: number;
  prize: number;
}

export interface Pregnancy {
  mareId: number;
  sire: HorseSpec & { id: number };
  dueDay: number;
}

export type WeatherKind = 'clear' | 'overcast' | 'rain';

export interface WeatherState {
  kind: WeatherKind;
  auto: boolean;
  /** game minute when the auto cycle picks the next weather */
  until: number;
  /** 0..1 smoothed values used by logic and visuals */
  cloud: number;
  rain: number;
  wetness: number;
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
  /** facility rating 1..5 stars (smoothed) */
  rating: number;
  minutes: number; // total game minutes since day 1 00:00
  speed: 0 | 1 | 3;
  structures: Structure[];
  paths: number[]; // tile indices
  horses: Horse[];
  market: HorseSpec[];
  marketWeek: number;
  staff: Staff[];
  staffMarket: StaffSpec[];
  staffWeek: number;
  trophies: Trophy[];
  pregnancies: Pregnancy[];
  weather: WeatherState;
  pastureHealth: number; // 0..100
  nextId: number;
  log: LogEntry[];
  gameOver: boolean;
  /** how the farm was started */
  mode?: 'little' | 'empty';
  /** one-time money gift when funds run low early on */
  giftGiven?: boolean;
  /** sticker id -> day earned */
  stickers?: Record<string, number>;
  /** lifetime counters for stickers (pets, jumps, treats...) */
  counters?: Record<string, number>;
  /** what happened today, for the bedtime story */
  today?: Record<string, number>;
  lastStoryDay?: number;
  /** photo album thumbnails (newest first, max 12) */
  photos?: { day: number; img: string }[];
  /** today's little jobs */
  jobs?: { day: number; list: { id: string; done: boolean }[] };
  /** today's ride collectibles (indexes already found) */
  rideItems?: { day: number; got: number[] };
  /** day the last riding lesson was offered */
  lessonDay?: number;
  /** today's riding lesson, if any */
  lesson?: { day: number; horseId: number; kids: number; phase: 'arrive' | 'ride' | 'leave'; since: number; prevPref: string } | null;
  /** farm friends' positions per home id (and whether they are tucked up in bed) */
  animals?: Record<number, { x: number; z: number; h: number; in?: boolean }[]>;
  /** Grandma Rose's letters */
  letters?: { shown: string[]; gifts: string[]; lastDay: number };
  /** free decorations still to place (gifts) */
  freeDecor?: number;
  /** first-play helper (Biscuit) progress: step index, or -1 when finished/skipped */
  tutorial?: number;
  seed: number;
}

export type Quality = 'performance' | 'ultra';

export interface Settings {
  quality: Quality;
  volume: number; // 0..1
  music: number; // 0..1
  muted: boolean;
  readAloud: boolean;
  /** calmer camera moves, fewer confetti and sparkles */
  calmMotion?: boolean;
  /** bigger words everywhere */
  textSize?: 'normal' | 'big';
  /** bigger buttons for little hands */
  bigButtons?: boolean;
  /** left-handed: the bottom bar is mirrored (most-used buttons on the left) */
  leftHanded?: boolean;
}
