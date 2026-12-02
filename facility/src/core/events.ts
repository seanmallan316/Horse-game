import type { Horse } from './types';

export interface ToastMsg {
  text: string;
  kind?: 'info' | 'good' | 'bad' | 'money';
}

export interface CompetitionResult {
  horseName: string;
  horseId: number;
  disciplineId: 'dressage' | 'jumping' | 'xc';
  discipline: string;
  tier: string;
  placing: number;
  field: { name: string; score: number; mine: boolean }[];
  prize: number;
  repGain: number;
  /** won the Best Dressed rosette (wearing wardrobe items) */
  bestDressed?: boolean;
  bestDressedPrize?: number;
}

export interface GameEvents {
  funds: number;
  reputation: number;
  structuresChanged: void;
  pathsChanged: void;
  horsesChanged: void;
  horseUpdated: Horse;
  toast: ToastMsg;
  newDay: number;
  connectivity: string[];
  gameOver: void;
  speed: number;
  competition: CompetitionResult;
  marketChanged: void;
  photosChanged: void;
  /** a building was painted (structure id) */
  paintChanged: number;
  /** a horse does a trick (practice or showing off) */
  trick: { id: number; trick: string };
  /** full-moon evening: time for the sky moment */
  fullMoon: void;
  jobsChanged: void;
  /** little hearts float up from a horse */
  hearts: number;
  /** a horse gained a friendship heart */
  bondUp: { id: number; hearts: number };
  staffChanged: void;
  sticker: string;
  foalBorn: number;
  /** play a sound effect, optionally positioned in the world */
  sfx: { name: string; x?: number; z?: number };
  celebrate: { x: number; z: number; big?: boolean };
  weather: void;
  log: void;
}

type Handler<T> = (payload: T) => void;

/** Minimal typed publish/subscribe bus. */
export class EventBus {
  private handlers = new Map<keyof GameEvents, Set<Handler<never>>>();

  on<K extends keyof GameEvents>(type: K, fn: Handler<GameEvents[K]>): () => void {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    set.add(fn as Handler<never>);
    return () => set!.delete(fn as Handler<never>);
  }

  emit<K extends keyof GameEvents>(type: K, payload: GameEvents[K]): void {
    const set = this.handlers.get(type);
    if (!set) return;
    for (const fn of set) (fn as Handler<GameEvents[K]>)(payload);
  }
}
