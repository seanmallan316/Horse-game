import type { CoatPattern } from '../core/types';

/**
 * Simple coat-colour genetics with four loci:
 *  E/e  Extension  (ee = chestnut / red base)
 *  A/a  Agouti     (restricts black to the points: bay; aa = black)
 *  G/g  Grey       (dominant; horse greys out to dapple grey)
 *  Cr/n Cream      (one copy dilutes: chestnut -> palomino, bay -> buckskin)
 * Genotype string format: "Ee Aa gg nn".
 */
export interface Genotype {
  E: [boolean, boolean];
  A: [boolean, boolean];
  G: [boolean, boolean];
  C: [boolean, boolean];
}

export interface Phenotype {
  color: string;
  coat: string;
  mane: string;
  pattern: CoatPattern;
}

const LOCI: { key: keyof Genotype; dom: string; rec: string }[] = [
  { key: 'E', dom: 'E', rec: 'e' },
  { key: 'A', dom: 'A', rec: 'a' },
  { key: 'G', dom: 'G', rec: 'g' },
  { key: 'C', dom: 'Cr', rec: 'n' },
];

export function encode(g: Genotype): string {
  return LOCI.map(({ key, dom, rec }) => {
    const [a, b] = g[key];
    // dominant allele first
    const s = [a, b].sort((x, y) => Number(y) - Number(x));
    return s.map((v) => (v ? dom : rec)).join('');
  }).join(' ');
}

export function decode(s: string): Genotype {
  const parts = s.split(' ');
  const g = { E: [false, false], A: [false, false], G: [false, false], C: [false, false] } as Genotype;
  LOCI.forEach(({ key, dom, rec }, i) => {
    let p = parts[i] ?? rec + rec;
    const alleles: boolean[] = [];
    while (p.length) {
      if (p.startsWith(dom)) {
        alleles.push(true);
        p = p.slice(dom.length);
      } else {
        alleles.push(false);
        p = p.slice(rec.length || 1);
      }
    }
    g[key] = [!!alleles[0], !!alleles[1]];
  });
  return g;
}

const has = (pair: [boolean, boolean]): boolean => pair[0] || pair[1];

export function phenotype(genes: string): Phenotype {
  const g = decode(genes);
  if (has(g.G)) return { color: 'Dapple Grey', coat: '#b4b0a8', mane: '#e2ded6', pattern: 'dapple' };
  const cream = has(g.C);
  if (!has(g.E)) {
    return cream
      ? { color: 'Palomino', coat: '#cfa45a', mane: '#f1e6c9', pattern: 'solid' }
      : { color: 'Chestnut', coat: '#93501f', mane: '#6b3410', pattern: 'solid' };
  }
  if (has(g.A)) {
    return cream
      ? { color: 'Buckskin', coat: '#bd9152', mane: '#1a130d', pattern: 'solid' }
      : { color: 'Bay', coat: '#5c3118', mane: '#15100c', pattern: 'solid' };
  }
  return { color: 'Black', coat: '#2b231d', mane: '#100c0a', pattern: 'solid' };
}

/** Random genotype consistent with a named colour (hidden alleles random). */
export function genotypeFor(color: string, rand: () => number): string {
  const r = (): boolean => rand() < 0.5;
  const g: Genotype = { E: [true, r()], A: [true, r()], G: [false, false], C: [false, false] };
  switch (color) {
    case 'Chestnut':
      g.E = [false, false];
      break;
    case 'Palomino':
      g.E = [false, false];
      g.C = [true, false];
      break;
    case 'Buckskin':
      g.C = [true, false];
      break;
    case 'Black':
      g.A = [false, false];
      break;
    case 'Dapple Grey':
    case 'Grey':
      g.G = [true, rand() < 0.2];
      break;
  }
  return encode(g);
}

export function randomGenotype(rand: () => number): string {
  const p = (q: number): [boolean, boolean] => [rand() < q, rand() < q];
  return encode({ E: p(0.6), A: p(0.55), G: p(0.12), C: p(0.1) });
}

/** Mendelian inheritance: one random allele per locus from each parent. */
export function inherit(a: string, b: string, rand: () => number): string {
  const ga = decode(a);
  const gb = decode(b);
  const pick = (p: [boolean, boolean]): boolean => p[rand() < 0.5 ? 0 : 1];
  return encode({
    E: [pick(ga.E), pick(gb.E)],
    A: [pick(ga.A), pick(gb.A)],
    G: [pick(ga.G), pick(gb.G)],
    C: [pick(ga.C), pick(gb.C)],
  });
}

/** Best-effort colour name for a legacy coat hex (old saves without genes). */
export function colorFromHex(hex: string): string {
  const n = parseInt(hex.replace('#', ''), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const lum = (r + g + b) / 3;
  if (lum < 55) return 'Black';
  if (Math.abs(r - g) < 20 && Math.abs(g - b) < 20 && lum > 120) return 'Dapple Grey';
  if (r > 180 && g > 140) return 'Palomino';
  if (r > 170 && g > 120) return 'Buckskin';
  if (r > 120) return 'Chestnut';
  return 'Bay';
}
