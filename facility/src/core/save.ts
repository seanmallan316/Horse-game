import type { GameState, Settings } from './types';
import { migrate } from './migrate';

const SAVE_KEY = 'meadowbrook.save.v2';
const SETTINGS_KEY = 'meadowbrook.settings.v1';

export function saveGame(state: GameState): boolean {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function loadGame(): GameState | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    return migrate(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function clearSave(): void {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch {
    /* ignore */
  }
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
