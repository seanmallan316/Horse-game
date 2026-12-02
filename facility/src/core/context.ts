import type { EventBus } from './events';
import type { GameState } from './types';
import type { GridIndex } from '../grid/grid';

/** Everything game logic needs: state, derived grid index, event bus and a PRNG. */
export interface Ctx {
  state: GameState;
  grid: GridIndex;
  bus: EventBus;
  rand: () => number;
}
