import type { GameState, Settings } from './types';
import { migrate } from './migrate';

const SAVE_KEY = 'meadowbrook.save.v2';
const SETTINGS_KEY = 'meadowbrook.settings.v1';
const SLOT_KEY = 'meadowbrook.slot';
const META_KEY = 'meadowbrook.slots.v1';
export const SLOT_COUNT = 3;

/** What the title screen shows for each farm slot. */
export interface SlotInfo {
  name: string;
  day: number;
  horses: number;
  stars: number;
  thumb?: string;
}

/** Slot 0 keeps the original save key, so farms from before save slots are still there. */
function keyFor(slot: number): string {
  return slot === 0 ? SAVE_KEY : `${SAVE_KEY}.s${slot}`;
}

export function activeSlot(): number {
  try {
    const n = Number(localStorage.getItem(SLOT_KEY) ?? 0);
    return n >= 0 && n < SLOT_COUNT ? n : 0;
  } catch {
    return 0;
  }
}

export function setActiveSlot(slot: number): void {
  try {
    localStorage.setItem(SLOT_KEY, String(slot));
  } catch {
    /* ignore */
  }
}

export function slotInfos(): (SlotInfo | null)[] {
  let meta: (SlotInfo | null)[] = [];
  try {
    meta = JSON.parse(localStorage.getItem(META_KEY) ?? '[]');
  } catch {
    meta = [];
  }
  const out: (SlotInfo | null)[] = [];
  for (let i = 0; i < SLOT_COUNT; i++) {
    let has = false;
    try {
      has = !!localStorage.getItem(keyFor(i));
    } catch {
      has = false;
    }
    out.push(has ? meta[i] ?? { name: `Farm ${i + 1}`, day: 1, horses: 0, stars: 1 } : null);
  }
  return out;
}

function writeMeta(slot: number, info: SlotInfo | null): void {
  try {
    const meta = slotInfos();
    meta[slot] = info;
    localStorage.setItem(META_KEY, JSON.stringify(meta));
  } catch {
    /* ignore (storage full) */
  }
}

/** Farm name for the slot card: the first horse's name, or "Farm N". */
export function farmName(state: GameState, slot = activeSlot()): string {
  const first = state.horses.find((h) => !h.boarder);
  return first ? `${first.name}'s Farm` : `Farm ${slot + 1}`;
}

export function saveGame(state: GameState, thumb?: string): boolean {
  const slot = activeSlot();
  try {
    try {
      localStorage.setItem(keyFor(slot), JSON.stringify(state));
    } catch (err) {
      // storage full: let the oldest postcards go (they can be saved to the device first) and try again
      if (!state.photos?.length) throw err;
      let ok = false;
      while (state.photos.length && !ok) {
        state.photos.pop();
        try {
          localStorage.setItem(keyFor(slot), JSON.stringify(state));
          ok = true;
        } catch {
          /* still too big */
        }
      }
      if (!ok) throw err;
    }
    const old = slotInfos()[slot];
    writeMeta(slot, {
      name: farmName(state, slot),
      day: Math.floor(state.minutes / 1440) + 1,
      horses: state.horses.length,
      stars: Math.round(state.rating * 10) / 10,
      thumb: thumb ?? old?.thumb,
    });
    return true;
  } catch {
    return false;
  }
}

export function loadGame(): GameState | null {
  try {
    const raw = localStorage.getItem(keyFor(activeSlot()));
    if (!raw) return null;
    return migrate(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function clearSave(slot = activeSlot()): void {
  try {
    localStorage.removeItem(keyFor(slot));
  } catch {
    /* ignore */
  }
  writeMeta(slot, null);
}

const prefersCalm = (): boolean => {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
};

export const DEFAULT_SETTINGS: Settings = { quality: 'ultra', volume: 0.7, music: 0.45, muted: false, readAloud: false, calmMotion: false };

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS, calmMotion: prefersCalm() };
    const s = JSON.parse(raw) as Partial<Settings>;
    return {
      quality: s.quality === 'performance' ? 'performance' : 'ultra',
      volume: typeof s.volume === 'number' ? Math.min(1, Math.max(0, s.volume)) : DEFAULT_SETTINGS.volume,
      music: typeof s.music === 'number' ? Math.min(1, Math.max(0, s.music)) : DEFAULT_SETTINGS.music,
      muted: !!s.muted,
      readAloud: !!s.readAloud,
      calmMotion: typeof s.calmMotion === 'boolean' ? s.calmMotion : prefersCalm(),
      textSize: s.textSize === 'big' ? 'big' : 'normal',
      bigButtons: !!s.bigButtons,
      leftHanded: !!s.leftHanded,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}
