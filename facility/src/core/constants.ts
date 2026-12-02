/** Size of one grid tile in metres. */
export const TILE = 2;
/** Number of tiles per side of the buildable grid. */
export const GRID = 48;
/** Half extent of the buildable area in metres. */
export const HALF = (GRID * TILE) / 2;

export const START_FUNDS = 50_000;
export const GAME_OVER_FUNDS = -10_000;

/** In-game minutes that pass per real second at 1x speed. */
export const GAME_MIN_PER_SEC = 2;
/** Game starts on Monday of week 1 at this hour. */
export const START_HOUR = 7.25;
export const MINUTES_PER_DAY = 24 * 60;

export const DEMOLISH_REFUND = 0.5;
export const PATH_COST = 25;
export const PATH_UPKEEP = 1;
export const FEED_COST_PER_HORSE = 60;
export const EXTRA_FEED_COST = 25;
export const COMPETITION_ENTRY_FEE = 300;

export const WALK_SPEED = 1.7; // m/s
export const TROT_SPEED = 3.4;
export const CANTER_SPEED = 5.8;

/** Training session length in game minutes. */
export const TRAINING_MINUTES = 100;
/** Hour at which scheduled horses head out for training. */
export const TRAINING_HOURS = [8, 14];

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Feed barn discount on daily feed costs. */
export const FEED_BARN_DISCOUNT = 0.15;
/** Breeding: vet / stud fee and gestation length in days. */
export const BREEDING_FEE = 1_500;
export const GESTATION_DAYS = 5;
export const FOAL_GROW_DAYS = 6;
export const WASH_MINUTES = 35;
export const STAFF_SPEED = 1.45; // m/s
