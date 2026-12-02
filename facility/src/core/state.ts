import { START_FUNDS, START_HOUR } from './constants';
import type { GameState } from './types';
import { STARTER_HORSES } from '../horses/horseData';

export const STATE_VERSION = 2;

export function createInitialState(seed = (Math.random() * 1e9) | 0): GameState {
  return {
    version: STATE_VERSION,
    funds: START_FUNDS,
    reputation: 0,
    minutes: Math.round(START_HOUR * 60),
    speed: 1,
    structures: [],
    paths: [],
    horses: [],
    market: STARTER_HORSES.map((h) => ({ ...h, stats: { ...h.stats } })),
    marketWeek: 0,
    nextId: 1,
    log: [],
    gameOver: false,
    seed,
  };
}
