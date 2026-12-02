import { MINUTES_PER_DAY, WEEKDAYS } from '../core/constants';

export const dayOf = (minutes: number): number => Math.floor(minutes / MINUTES_PER_DAY) + 1;
export const weekdayOf = (minutes: number): number => (dayOf(minutes) - 1) % 7;
export const hourOf = (minutes: number): number => (minutes % MINUTES_PER_DAY) / 60;
export const isWeekend = (minutes: number): boolean => weekdayOf(minutes) >= 5;
export const weekOf = (minutes: number): number => Math.floor((dayOf(minutes) - 1) / 7);

export function formatClock(minutes: number): string {
  const m = Math.floor(minutes % MINUTES_PER_DAY);
  const hh = Math.floor(m / 60);
  const mm = m % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function formatDate(minutes: number): string {
  return `${WEEKDAYS[weekdayOf(minutes)]} · Day ${dayOf(minutes)}`;
}
