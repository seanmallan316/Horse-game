import type { HorseSpec, Sex } from '../core/types';
import { clamp } from '../core/rng';
import { phenotype, randomGenotype } from '../breeding/genetics';

export const STARTER_HORSES: HorseSpec[] = [
  {
    name: 'Copper Penny',
    breed: 'Quarter Horse',
    coat: '#8b4a22',
    mane: '#5a2a10',
    socks: true,
    blaze: true,
    star: false,
    pattern: 'solid',
    genes: 'ee Aa gg nn',
    sex: 'mare',
    age: 6,
    price: 6_500,
    stats: { stamina: 46, speed: 50, agility: 44, temperament: 72 },
  },
  {
    name: 'Midnight Sonata',
    breed: 'Friesian Cross',
    coat: '#2b231d',
    mane: '#100c0a',
    socks: false,
    blaze: false,
    star: true,
    pattern: 'solid',
    genes: 'Ee aa gg nn',
    sex: 'stallion',
    age: 7,
    price: 9_400,
    stats: { stamina: 58, speed: 47, agility: 52, temperament: 60 },
  },
  {
    name: 'Willow Mist',
    breed: 'Thoroughbred',
    coat: '#b4b0a8',
    mane: '#e2ded6',
    socks: false,
    blaze: true,
    star: false,
    pattern: 'dapple',
    genes: 'Ee Aa Gg nn',
    sex: 'mare',
    age: 5,
    price: 11_800,
    stats: { stamina: 50, speed: 63, agility: 55, temperament: 41 },
  },
];

const NAMES = [
  'Bramble', 'Juniper Gale', 'Saffron Rose', 'Harvest Moon', 'Duke of Ashby', 'Tamarind', 'Morning Glory',
  'Rowan Hill', 'Sterling Silk', 'Captain Oak', 'Hazel Brook', 'Lady Marigold', 'Thistledown', 'Crimson Fable',
  'Biscuit', 'Wren Song', 'Golden Fern', 'Northern Ember', 'Velvet Storm', 'Quill', 'Seabright', 'Calico Jack',
  'Bellwether', 'Odessa Lane', 'Kestrel', 'Sorrel Ridge', 'Ivory Tide', 'Maple Reign', 'Foxglove', 'Admiral Fitz',
];
const BREEDS = ['Hanoverian', 'Thoroughbred', 'Quarter Horse', 'Irish Sport Horse', 'Morgan', 'Arabian', 'Connemara Cross', 'Warmblood', 'Trakehner', 'Oldenburg'];
const OWNERS = [
  'Mrs. Ashworth', 'Mr. Pemberton', 'Lady Fairhaven', 'Dr. Okafor', 'The Whitcombe Family', 'Ms. Delacroix', 'Col. Hargreaves',
  'Mr. & Mrs. Tanaka', 'Sir Reginald Moss', 'Ms. Lindqvist', 'Mrs. Castellano', 'Mr. Abernathy', 'Countess Valmont', 'Dr. Rhys-Evans',
];

export function randomName(rand: () => number): string {
  return NAMES[Math.floor(rand() * NAMES.length)];
}

export function randomOwner(rand: () => number): string {
  return OWNERS[Math.floor(rand() * OWNERS.length)];
}

export function randomHorse(rand: () => number, reputation: number, quality = 0): HorseSpec {
  const base = 38 + Math.min(25, reputation * 0.25) + quality;
  const stat = (): number => Math.round(clamp(base + (rand() - 0.5) * 28, 20, 92));
  const stats = { stamina: stat(), speed: stat(), agility: stat(), temperament: Math.round(clamp(30 + rand() * 55, 20, 90)) };
  const genes = randomGenotype(rand);
  const ph = phenotype(genes);
  const blaze = rand() < 0.45;
  const sex: Sex = rand() < 0.55 ? 'mare' : 'stallion';
  return {
    name: randomName(rand),
    breed: BREEDS[Math.floor(rand() * BREEDS.length)],
    coat: ph.coat,
    mane: ph.mane,
    pattern: ph.pattern,
    genes,
    socks: rand() < 0.4,
    blaze,
    star: !blaze && rand() < 0.4,
    sex,
    age: 4 + Math.floor(rand() * 9),
    price: priceFor(stats),
    stats,
  };
}

export function priceFor(stats: HorseSpec['stats']): number {
  const q = (stats.stamina + stats.speed + stats.agility) / 3;
  return Math.round((2_500 + q * q * 3.2 + stats.temperament * 20) / 100) * 100;
}

export function horseValue(h: HorseSpec & { wins?: number }): number {
  const q = (h.stats.stamina + h.stats.speed + h.stats.agility) / 3;
  return Math.round((2_000 + q * q * 3 + h.stats.temperament * 20 + (h.wins ?? 0) * 400) / 100) * 100;
}

export function colorName(h: HorseSpec): string {
  if (h.unicorn) return 'Pearly';
  return h.genes ? phenotype(h.genes).color : 'Bay';
}

const UNICORN_NAMES = ['Sparkle', 'Moonbeam', 'Stardust', 'Twinkle', 'Rainbow Dream', 'Silver Wish', 'Glimmer'];
export const UNICORN_PRICE = 40_000;

/** A rare, gentle unicorn for the Horse Shop. */
export function unicornSpec(rand: () => number): HorseSpec {
  const r = (lo: number, hi: number): number => Math.round(lo + rand() * (hi - lo));
  return {
    name: UNICORN_NAMES[Math.floor(rand() * UNICORN_NAMES.length)],
    breed: 'Unicorn',
    coat: '#f7f3fb',
    mane: '#ffffff',
    pattern: 'solid',
    genes: 'Ee Aa Gg nn',
    socks: false,
    blaze: false,
    star: false,
    sex: rand() < 0.5 ? 'mare' : 'stallion',
    age: r(4, 7),
    price: UNICORN_PRICE,
    stats: { stamina: r(60, 74), speed: r(62, 76), agility: r(66, 80), temperament: r(86, 96) },
    unicorn: true,
  };
}

/** Every tenth night is a full moon (day 5, 15, 25...). */
export function isFullMoon(day: number): boolean {
  return day % 10 === 5;
}
