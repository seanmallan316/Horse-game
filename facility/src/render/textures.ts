import * as THREE from 'three';
import { fbm, mulberry32, valueNoise } from '../core/rng';

/** All textures are generated procedurally on canvases at startup. */

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  return [c, g];
}

function toTexture(c: HTMLCanvasElement, srgb = true, repeat = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Per-pixel noise fill: fn returns rgb for (u,v) in [0,1). Tileable via wrapped noise. */
function noiseFill(g: CanvasRenderingContext2D, w: number, h: number, fn: (x: number, y: number) => [number, number, number]): void {
  const img = g.createImageData(w, h);
  const d = img.data;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, gg, b] = fn(x, y);
      const k = (y * w + x) * 4;
      d[k] = r;
      d[k + 1] = gg;
      d[k + 2] = b;
      d[k + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
}

/** Tileable fbm by blending 4 offset samples. */
function tileNoise(x: number, y: number, w: number, h: number, scale: number, oct = 4): number {
  const u = x / w;
  const v = y / h;
  const a = fbm(x * scale, y * scale, oct);
  const b = fbm((x - w) * scale, y * scale, oct);
  const c = fbm(x * scale, (y - h) * scale, oct);
  const d = fbm((x - w) * scale, (y - h) * scale, oct);
  return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
}

const cache = new Map<string, THREE.Texture>();
function cached<T extends THREE.Texture>(key: string, make: () => T): T {
  let t = cache.get(key);
  if (!t) {
    t = make();
    cache.set(key, t);
  }
  return t as T;
}

export function grassTexture(): THREE.CanvasTexture {
  return cached('grass', () => {
    const S = 512;
    const [c, g] = canvas(S, S);
    noiseFill(g, S, S, (x, y) => {
      const n = tileNoise(x, y, S, S, 0.03, 4);
      const f = tileNoise(x, y, S, S, 0.18, 2);
      const t = n * 0.7 + f * 0.3;
      return [Math.round(82 + t * 58), Math.round(120 + t * 56), Math.round(46 + t * 28)];
    });
    const rand = mulberry32(11);
    // grass blades
    for (let i = 0; i < 9000; i++) {
      const x = rand() * S;
      const y = rand() * S;
      const len = 3 + rand() * 6;
      const ang = -Math.PI / 2 + (rand() - 0.5) * 0.9;
      const light = rand();
      g.strokeStyle = light > 0.6 ? `rgba(170,190,90,${0.35 + rand() * 0.3})` : `rgba(40,70,25,${0.25 + rand() * 0.3})`;
      g.lineWidth = 0.8 + rand() * 0.8;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
      g.stroke();
    }
    // tiny flowers / clover
    for (let i = 0; i < 140; i++) {
      g.fillStyle = rand() < 0.5 ? 'rgba(245,240,210,0.8)' : 'rgba(235,205,80,0.75)';
      g.beginPath();
      g.arc(rand() * S, rand() * S, 0.9 + rand() * 0.9, 0, Math.PI * 2);
      g.fill();
    }
    return toTexture(c);
  });
}

export function dirtTexture(): THREE.CanvasTexture {
  return cached('dirt', () => {
    const S = 256;
    const [c, g] = canvas(S, S);
    noiseFill(g, S, S, (x, y) => {
      const n = tileNoise(x, y, S, S, 0.05, 4);
      const f = valueNoise(x * 0.9, y * 0.9);
      const t = n * 0.75 + f * 0.25;
      return [Math.round(124 + t * 46), Math.round(100 + t * 38), Math.round(74 + t * 30)];
    });
    const rand = mulberry32(5);
    for (let i = 0; i < 260; i++) {
      const r = 0.6 + rand() * 1.8;
      g.fillStyle = rand() < 0.5 ? 'rgba(170,150,120,0.8)' : 'rgba(70,50,35,0.55)';
      g.beginPath();
      g.ellipse(rand() * S, rand() * S, r, r * (0.6 + rand() * 0.4), rand() * 3, 0, Math.PI * 2);
      g.fill();
    }
    // hoof prints
    for (let i = 0; i < 40; i++) {
      const x = rand() * S;
      const y = rand() * S;
      g.strokeStyle = 'rgba(60,40,25,0.45)';
      g.lineWidth = 2;
      g.beginPath();
      g.arc(x, y, 4, Math.PI * 0.15, Math.PI * 1.85);
      g.stroke();
    }
    return toTexture(c);
  });
}

export function sandTexture(): THREE.CanvasTexture {
  return cached('sand', () => {
    const S = 512;
    const [c, g] = canvas(S, S);
    noiseFill(g, S, S, (x, y) => {
      const n = tileNoise(x, y, S, S, 0.02, 3);
      const grain = valueNoise(x * 1.7, y * 1.7);
      const rake = Math.sin((y / S) * Math.PI * 2 * 40 + n * 6) * 0.5 + 0.5;
      const t = n * 0.5 + grain * 0.3 + rake * 0.2;
      return [Math.round(196 + t * 36), Math.round(170 + t * 32), Math.round(128 + t * 28)];
    });
    const rand = mulberry32(9);
    for (let i = 0; i < 160; i++) {
      const x = rand() * S;
      const y = rand() * S;
      g.fillStyle = 'rgba(140,110,75,0.28)';
      g.beginPath();
      g.ellipse(x, y, 5, 6, rand() * 3, 0, Math.PI * 2);
      g.fill();
    }
    return toTexture(c);
  });
}

/** Vertical wooden boards with grain, knots and gaps. */
export function woodTexture(base = '#8a5a34', boards = 8, key = 'wood'): THREE.CanvasTexture {
  return cached(`${key}-${base}-${boards}`, () => {
    const W = 512;
    const H = 512;
    const [c, g] = canvas(W, H);
    const [br, bg, bb] = hexToRgb(base);
    const rand = mulberry32(base.length * 31 + boards);
    const bw = W / boards;
    const tint: number[] = [];
    for (let i = 0; i < boards; i++) tint.push(0.82 + rand() * 0.3);
    noiseFill(g, W, H, (x, y) => {
      const b = Math.floor(x / bw);
      const lx = x - b * bw;
      const grain = Math.sin((lx + b * 13) * 0.35 + valueNoise(lx * 0.08 + b * 7, y * 0.012) * 9) * 0.5 + 0.5;
      const n = valueNoise(x * 0.05, y * 0.4 + b * 50);
      let k = tint[b] * (0.84 + grain * 0.14 + n * 0.1);
      if (lx < 2.2 || lx > bw - 1.5) k *= 0.45; // gap
      return [Math.min(255, br * k), Math.min(255, bg * k), Math.min(255, bb * k)];
    });
    // knots and nails
    for (let i = 0; i < boards * 1.4; i++) {
      const x = rand() * W;
      const y = rand() * H;
      const grd = g.createRadialGradient(x, y, 0, x, y, 6);
      grd.addColorStop(0, 'rgba(50,28,12,0.85)');
      grd.addColorStop(1, 'rgba(50,28,12,0)');
      g.fillStyle = grd;
      g.beginPath();
      g.ellipse(x, y, 4, 9, 0, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = 'rgba(40,40,40,0.8)';
    for (let b = 0; b < boards; b++) {
      for (const y of [H * 0.12, H * 0.88]) {
        g.fillRect(b * bw + bw * 0.3, y, 2, 2);
        g.fillRect(b * bw + bw * 0.7, y, 2, 2);
      }
    }
    return toTexture(c);
  });
}

/** Standing-seam metal roof. */
export function roofTexture(base = '#2f4a38'): THREE.CanvasTexture {
  return cached(`roof-${base}`, () => {
    const S = 256;
    const [c, g] = canvas(S, S);
    const [r, gg, b] = hexToRgb(base);
    noiseFill(g, S, S, (x, y) => {
      const seam = x % 32;
      let k = 1;
      if (seam < 2) k = 1.35;
      else if (seam < 4) k = 0.7;
      const n = valueNoise(x * 0.04, y * 0.04) * 0.12 + valueNoise(x * 0.5, y * 0.02) * 0.05;
      const streak = valueNoise(x * 0.2, y * 0.01) * 0.08;
      k *= 0.9 + n - streak;
      return [Math.min(255, r * k), Math.min(255, gg * k), Math.min(255, b * k)];
    });
    return toTexture(c);
  });
}

/** Soft round particle sprite. */
export function dustSprite(): THREE.CanvasTexture {
  return cached('dust', () => {
    const S = 64;
    const [c, g] = canvas(S, S);
    const grd = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.4, 'rgba(255,255,255,0.5)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, S, S);
    return toTexture(c, false, false);
  });
}

/**
 * Alpha mask for a path tile with the given neighbour mask (N=1,E=2,S=4,W=8).
 * Canvas up = −Z (north). Edges are soft and irregular, arms reach the tile edge.
 */
export function pathMaskTexture(mask: number): THREE.CanvasTexture {
  return cached(`pathmask-${mask}`, () => {
    const S = 128;
    const [c, g] = canvas(S, S);
    const img = g.createImageData(S, S);
    const d = img.data;
    const half = S / 2;
    const w = S * 0.36; // half width of the dirt track
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const px = x + 0.5 - half;
        const py = y + 0.5 - half;
        // distance field to union of centre disc and arms
        let dist = Math.hypot(px, py) - w;
        if (mask & 1) dist = Math.min(dist, Math.max(Math.abs(px) - w, py > 0 ? Math.hypot(px, py) - w : -Infinity));
        if (mask & 4) dist = Math.min(dist, Math.max(Math.abs(px) - w, py < 0 ? Math.hypot(px, py) - w : -Infinity));
        if (mask & 2) dist = Math.min(dist, Math.max(Math.abs(py) - w, px < 0 ? Math.hypot(px, py) - w : -Infinity));
        if (mask & 8) dist = Math.min(dist, Math.max(Math.abs(py) - w, px > 0 ? Math.hypot(px, py) - w : -Infinity));
        // irregular edge using world-consistent-ish noise (seeded per mask edge but same along shared edges)
        const n = (valueNoise(x * 0.09, y * 0.09) - 0.5) * 10;
        const a = Math.max(0, Math.min(1, 0.5 - (dist + n) / 9));
        const k = (y * S + x) * 4;
        d[k] = d[k + 1] = d[k + 2] = Math.round(a * 255);
        d[k + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    const t = toTexture(c, false, false);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  });
}

/** Painted sign / letter boards. */
export function letterTexture(text: string): THREE.CanvasTexture {
  return cached(`letter-${text}`, () => {
    const [c, g] = canvas(64, 64);
    g.fillStyle = '#f4efe2';
    g.fillRect(0, 0, 64, 64);
    g.strokeStyle = '#2f4a32';
    g.lineWidth = 4;
    g.strokeRect(2, 2, 60, 60);
    g.fillStyle = '#1f2a1f';
    g.font = 'bold 40px Georgia, serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 32, 35);
    return toTexture(c, true, false);
  });
}

/** Leafy foliage colour variation used by trees and hedges. */
export function foliageTexture(): THREE.CanvasTexture {
  return cached('foliage', () => {
    const S = 128;
    const [c, g] = canvas(S, S);
    noiseFill(g, S, S, (x, y) => {
      const n = tileNoise(x, y, S, S, 0.15, 3);
      const leaf = valueNoise(x * 0.6, y * 0.6);
      const t = n * 0.6 + leaf * 0.4;
      return [Math.round(150 + t * 90), Math.round(170 + t * 85), Math.round(110 + t * 60)];
    });
    return toTexture(c);
  });
}

/** Dapple-grey coat: darker grey base with lighter rings of dapples. */
export function dappleTexture(base: string): THREE.CanvasTexture {
  return cached(`dapple-${base}`, () => {
    const S = 256;
    const [c, g] = canvas(S, S);
    const [r, gg, b] = hexToRgb(base);
    noiseFill(g, S, S, (x, y) => {
      const n = tileNoise(x, y, S, S, 0.05, 3);
      const k = 0.62 + n * 0.25;
      return [r * k, gg * k, b * k];
    });
    const rand = mulberry32(77);
    for (let i = 0; i < 120; i++) {
      const x = rand() * S;
      const y = rand() * S;
      const rad = 5 + rand() * 9;
      for (const ox of [-S, 0, S]) {
        for (const oy of [-S, 0, S]) {
          const grd = g.createRadialGradient(x + ox, y + oy, rad * 0.2, x + ox, y + oy, rad);
          grd.addColorStop(0, 'rgba(238,236,230,0.9)');
          grd.addColorStop(0.75, 'rgba(225,222,215,0.55)');
          grd.addColorStop(1, 'rgba(225,222,215,0)');
          g.fillStyle = grd;
          g.beginPath();
          g.arc(x + ox, y + oy, rad, 0, Math.PI * 2);
          g.fill();
        }
      }
    }
    const t = toTexture(c);
    t.repeat.set(2, 2);
    return t;
  });
}
