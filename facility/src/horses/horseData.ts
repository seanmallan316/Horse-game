import type { HorseSpec } from '../core/types';
import { clamp } from '../core/rng';

export const STARTER_HORSES: HorseSpec[] = [
  {
    name: 'Copper Penny',
    breed: 'Quarter Horse',
    coat: '#8b4a22',
    mane: '#5a2a10',
    socks: true,
    blaze: true,
    age: 6,
    price: 6_500,
    stats: { stamina: 46, speed: 50, agility: 44, temperament: 72 },
  },
  {
    name: 'Midnight Sonata',
    breed: 'Friesian Cross',
    coat: '#1d1915',
    mane: '#0c0a08',
    socks: false,
    blaze: false,
    age: 7,
    price: 9_400,
    stats: { stamina: 58, speed: 47, agility: 52, temperament: 60 },
  },
  {
    name: 'Willow Mist',
    breed: 'Thoroughbred',
    coat: '#b8b2a6',
    mane: '#e6e1d6',
    socks: false,
    blaze: true,
    age: 5,
    price: 11_800,
    stats: { stamina: 50, speed: 63, agility: 55, temperament: 41 },
  },
];

const NAMES = [
  'Bramble', 'Juniper Gale', 'Saffron Rose', 'Harvest Moon', 'Duke of Ashby', 'Tamarind', 'Morning Glory',
  'Rowan Hill', 'Sterling Silk', 'Captain Oak', 'Hazel Brook', 'Lady Marigold', 'Thistledown', 'Crimson Fable',
  'Biscuit', 'Wren Song', 'Golden Fern', 'Northern Ember', 'Velvet Storm', 'Quill', 'Seabright', 'Calico Jack',
];
const BREEDS = ['Hanoverian', 'Thoroughbred', 'Quarter Horse', 'Irish Sport Horse', 'Morgan', 'Arabian', 'Connemara Cross', 'Warmblood'];
const COATS: [string, string, string][] = [
  ['Bay', '#5c3118', '#15100c'],
  ['Chestnut', '#93501f', '#6b3410'],
  ['Grey', '#a9a59c', '#d8d4cb'],
  ['Palomino', '#c9a15a', '#efe3c4'],
  ['Buckskin', '#b98c50', '#1a130d'],
  ['Black', '#1e1a16', '#0d0b09'],
  ['Dun', '#a98a5c', '#3a2a1a'],
  ['Liver Chestnut', '#5a2d18', '#3a1a0c'],
];

export function randomHorse(rand: () => number, reputation: number): HorseSpec {
  const base = 38 + Math.min(25, reputation * 0.25);
  const stat = (): number => Math.round(clamp(base + (rand() - 0.5) * 28, 20, 85));
  const stats = { stamina: stat(), speed: stat(), agility: stat(), temperament: Math.round(clamp(30 + rand() * 55, 20, 90)) };
  const quality = (stats.stamina + stats.speed + stats.agility) / 3;
  const coat = COATS[Math.floor(rand() * COATS.length)];
  return {
    name: NAMES[Math.floor(rand() * NAMES.length)],
    breed: BREEDS[Math.floor(rand() * BREEDS.length)],
    coat: coat[1],
    mane: coat[2],
    socks: rand() < 0.4,
    blaze: rand() < 0.5,
    age: 4 + Math.floor(rand() * 9),
    price: Math.round((2_500 + quality * quality * 3.2 + stats.temperament * 20) / 100) * 100,
    stats,
  };
}

export function horseValue(h: HorseSpec & { wins?: number }): number {
  const q = (h.stats.stamina + h.stats.speed + h.stats.agility) / 3;
  return Math.round((2_000 + q * q * 3 + h.stats.temperament * 20 + (h.wins ?? 0) * 400) / 100) * 100;
}
