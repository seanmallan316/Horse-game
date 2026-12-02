import { START_FUNDS, START_HOUR } from './constants';
import type { GameState } from './types';
import { STARTER_HORSES } from '../horses/horseData';
import { staffCandidates } from '../staff/staffData';
import { mulberry32 } from './rng';

export const STATE_VERSION = 3;

export function createInitialState(seed = (Math.random() * 1e9) | 0): GameState {
  return {
    version: STATE_VERSION,
    funds: START_FUNDS,
    reputation: 0,
    rating: 1,
    minutes: Math.round(START_HOUR * 60),
    speed: 1,
    structures: [],
    paths: [],
    horses: [],
    market: STARTER_HORSES.map((h) => ({ ...h, stats: { ...h.stats } })),
    marketWeek: 0,
    staff: [],
    staffMarket: staffCandidates(mulberry32(seed ^ 0x9e3779b9), 0),
    staffWeek: 0,
    trophies: [],
    pregnancies: [],
    weather: { kind: 'clear', auto: false, until: 0, cloud: 0, rain: 0, wetness: 0 },
    pastureHealth: 70,
    nextId: 1,
    log: [],
    gameOver: false,
    seed,
  };
}
