import type { Ctx } from '../core/context';
import { bump, STICKERS } from '../core/progress';
import { farmName } from '../core/save';
import { seasonOf } from '../world/seasons';
import { esc, ICONS } from './icons';
import { S } from './strings';

export interface PhotoHost {
  ctx: Ctx;
  root(): HTMLElement;
  /** render one frame and copy the 3D view into a 2D canvas */
  capture(): HTMLCanvasElement;
  sfx(name: string): void;
  blip(kind: 'click' | 'cash'): void;
  toast(text: string): void;
  /** open the Photo album (in the Stickers screen) */
  openAlbum(): void;
}

interface Frame {
  id: string;
  name: string;
  border: string;
  inner: string;
  stickers: string[];
}

const FRAMES: Frame[] = [
  { id: 'meadow', name: 'Meadow', border: '#8bd46a', inner: '#fff8e7', stickers: ['heart', 'horse', 'sparkle', 'carrot'] },
  { id: 'party', name: 'Party', border: '#ff7aa2', inner: '#fff1f6', stickers: ['partyhat', 'bow', 'star', 'heart'] },
  { id: 'magic', name: 'Magic', border: '#b388ff', inner: '#f6f0ff', stickers: ['unicorn', 'sparkle', 'moon', 'star'] },
];

/** album size and the biggest postcard we keep in the save */
export const MAX_POSTCARDS = 24;
const MAX_BYTES = 60_000;
const PW = 720;
const PH = 480;

function svgImage(svg: string, size: number): Promise<HTMLImageElement> {
  const src = svg.replace('<svg ', `<svg xmlns="http://www.w3.org/2000/svg" `).replace(/width="\d+" height="\d+"/, `width="${size}" height="${size}"`);
  return new Promise((res) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => res(img);
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(src)}`;
  });
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** Save a data-URL picture as a file on the device. */
export function downloadDataUrl(url: string, name: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/**
 * Postcards: hides the game UI so kids can frame the farm with the normal camera controls, then "Snap!"
 * makes a postcard (the picture, a cute frame, the farm name and date, a stamp and an optional sticker)
 * that goes into the Photo album (small JPEG kept in the save). "Save to device" downloads it.
 */
export class PhotoMode {
  private layer: HTMLElement | null = null;
  private frame = FRAMES[0];
  private sticker = '';
  private icons = new Map<string, HTMLImageElement>();

  constructor(private host: PhotoHost) {}

  get active(): boolean {
    return !!this.layer;
  }

  private ownedStickers(): { id: string; icon: string; bg: string; name: string }[] {
    const got = this.host.ctx.state.stickers ?? {};
    return STICKERS.filter((d) => got[d.id] !== undefined).slice(-8).reverse();
  }

  open(): void {
    if (this.layer) return;
    const P = S.photo;
    const L = document.createElement('div');
    L.className = 'photo-layer';
    const mine = this.ownedStickers();
    L.innerHTML = `<div class="photo-frame"></div>
      <div class="photo-hint">${P.hint}</div>
      <div class="photo-bar">
        <div class="photo-frames" role="group" aria-label="${P.frame}">${FRAMES.map((f) => `<button class="photo-fr" data-f="${f.id}" style="--c:${f.border}" aria-label="${P.frame} ${f.name}">${ICONS[f.stickers[0]] ?? ''}</button>`).join('')}</div>
        ${mine.length ? `<div class="photo-stickers" role="group" aria-label="${P.sticker}"><button class="photo-st on" data-s="" aria-label="${P.noSticker}">✕</button>${mine.map((d) => `<button class="photo-st" data-s="${d.id}" style="--bg:${d.bg}" aria-label="${esc(d.name)}">${ICONS[d.icon] ?? ICONS.star}</button>`).join('')}</div>` : ''}
        <button class="btn primary big photo-snap" data-p="snap">${ICONS.camera ?? ''}${P.snap}</button>
        <button class="btn big" data-p="close">${P.done}</button>
      </div>`;
    this.host.root().appendChild(L);
    this.host.root().classList.add('photo');
    this.layer = L;
    this.sticker = '';
    this.setFrame(this.frame.id);
    L.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-p],[data-f],[data-s]');
      if (!b) return;
      if (b.dataset.f) this.setFrame(b.dataset.f);
      else if (b.dataset.s !== undefined) {
        this.sticker = b.dataset.s;
        L.querySelectorAll<HTMLElement>('.photo-st').forEach((x) => x.classList.toggle('on', x === b));
        this.host.blip('click');
      } else if (b.dataset.p === 'snap') void this.snap();
      else if (b.dataset.p === 'save') this.saveLast();
      else if (b.dataset.p === 'again') L.querySelector('.postcard-preview')?.remove();
      else if (b.dataset.p === 'album') {
        this.close();
        this.host.openAlbum();
      } else this.close();
    });
    window.addEventListener('keydown', this.onKey);
    (L.querySelector('.photo-snap') as HTMLElement).focus({ preventScroll: true });
    const need = new Set<string>(['horse']);
    for (const f of FRAMES) for (const k of f.stickers) need.add(k);
    for (const d of mine) need.add(d.icon);
    for (const k of need) if (!this.icons.has(k) && ICONS[k]) void svgImage(ICONS[k], 128).then((img) => this.icons.set(k, img));
  }

  close(): void {
    window.removeEventListener('keydown', this.onKey);
    this.layer?.remove();
    this.layer = null;
    this.host.root().classList.remove('photo');
  }

  private onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.stopImmediatePropagation();
      const prev = this.layer?.querySelector('.postcard-preview');
      if (prev) prev.remove();
      else this.close();
    }
  };

  private setFrame(id: string): void {
    this.frame = FRAMES.find((f) => f.id === id) ?? FRAMES[0];
    const L = this.layer;
    if (!L) return;
    (L.querySelector('.photo-frame') as HTMLElement).style.setProperty('--c', this.frame.border);
    L.querySelectorAll<HTMLElement>('.photo-fr').forEach((b) => b.classList.toggle('on', b.dataset.f === id));
  }

  private icon(k: string): HTMLImageElement | null {
    const img = this.icons.get(k);
    return img && img.complete && img.naturalWidth ? img : null;
  }

  /** Draw the postcard (720x480): picture, frame, stamp, sticker, farm name and date. */
  private compose(shot: HTMLCanvasElement): HTMLCanvasElement {
    const st = this.host.ctx.state;
    const f = this.frame;
    const out = document.createElement('canvas');
    out.width = PW;
    out.height = PH;
    const g = out.getContext('2d')!;
    // card
    g.fillStyle = f.border;
    roundRect(g, 0, 0, PW, PH, 26);
    g.fill();
    g.fillStyle = f.inner;
    roundRect(g, 12, 12, PW - 24, PH - 24, 18);
    g.fill();
    // the picture (cropped to fill)
    const px = 28;
    const py = 28;
    const pw = PW - 56;
    const ph = 336;
    const sa = shot.width / shot.height;
    const ta = pw / ph;
    let sw = shot.width;
    let sh = shot.height;
    if (sa > ta) sw = sh * ta;
    else sh = sw / ta;
    g.save();
    roundRect(g, px, py, pw, ph, 12);
    g.clip();
    g.drawImage(shot, (shot.width - sw) / 2, (shot.height - sh) / 2, sw, sh, px, py, pw, ph);
    g.restore();
    g.lineWidth = 4;
    g.strokeStyle = '#4a2f1d';
    roundRect(g, px, py, pw, ph, 12);
    g.stroke();
    // little frame charms in the corners of the picture
    f.stickers.slice(0, 2).forEach((k, i) => {
      const img = this.icon(k);
      const x = i ? px + pw - 46 : px - 10;
      const y = py - 12;
      g.fillStyle = '#fff';
      g.beginPath();
      g.arc(x + 28, y + 28, 26, 0, Math.PI * 2);
      g.fill();
      g.lineWidth = 3;
      g.strokeStyle = '#4a2f1d';
      g.stroke();
      if (img) g.drawImage(img, x + 9, y + 9, 38, 38);
    });
    // postage stamp (a horse, wavy edge)
    const sx = PW - 128;
    const sy = PH - 124;
    g.save();
    g.translate(sx + 50, sy + 54);
    g.rotate(0.06);
    g.fillStyle = '#fff';
    g.beginPath();
    const R = 46;
    for (let i = 0; i <= 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      const r = R + Math.sin(a * 16) * 3;
      const x = Math.cos(a) * r * 1.0;
      const y = Math.sin(a) * r * 1.12;
      if (i) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
    g.closePath();
    g.fill();
    g.lineWidth = 2.5;
    g.strokeStyle = '#4a2f1d';
    g.stroke();
    g.fillStyle = f.border;
    roundRect(g, -32, -36, 64, 62, 8);
    g.fill();
    const horse = this.icon('horse');
    if (horse) g.drawImage(horse, -26, -32, 52, 52);
    g.fillStyle = '#4a2f1d';
    g.font = '700 11px Fredoka, Nunito, sans-serif';
    g.textAlign = 'center';
    g.fillText('MEADOWBROOK', 0, 42);
    g.restore();
    // the kid's sticker, slapped on the picture
    const sd = STICKERS.find((d) => d.id === this.sticker);
    if (sd) {
      const img = this.icon(sd.icon);
      g.save();
      g.translate(px + pw - 86, py + ph - 70);
      g.rotate(-0.18);
      g.fillStyle = sd.bg;
      g.beginPath();
      g.arc(0, 0, 54, 0, Math.PI * 2);
      g.fill();
      g.lineWidth = 6;
      g.strokeStyle = '#fff';
      g.stroke();
      g.lineWidth = 2.5;
      g.strokeStyle = '#4a2f1d';
      g.beginPath();
      g.arc(0, 0, 57, 0, Math.PI * 2);
      g.stroke();
      if (img) g.drawImage(img, -36, -36, 72, 72);
      g.restore();
    }
    // farm name and date
    const day = Math.floor(st.minutes / 1440) + 1;
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    g.fillStyle = '#4a2f1d';
    g.font = '600 34px Fredoka, Nunito, sans-serif';
    const name = farmName(st);
    g.fillText(name.length > 26 ? `${name.slice(0, 25)}…` : name, 34, PH - 62);
    g.font = '500 21px Nunito, Fredoka, sans-serif';
    g.fillStyle = '#7a5a3a';
    g.fillText(S.photo.date(day, S.seasons.name[seasonOf(st.minutes)] ?? ''), 36, PH - 30);
    return out;
  }

  /** JPEG small enough for the save (about 60 KB at most). */
  private encode(c: HTMLCanvasElement): string {
    let url = '';
    for (const q of [0.82, 0.74, 0.66, 0.58, 0.5, 0.42]) {
      url = c.toDataURL('image/jpeg', q);
      if (url.length * 0.75 <= MAX_BYTES) return url;
    }
    // still too big (very busy picture): shrink it a little
    const s = document.createElement('canvas');
    s.width = Math.round(PW * 0.8);
    s.height = Math.round(PH * 0.8);
    s.getContext('2d')!.drawImage(c, 0, 0, s.width, s.height);
    return s.toDataURL('image/jpeg', 0.6);
  }

  private last = '';
  private lastDay = 1;

  async snap(): Promise<void> {
    const L = this.layer;
    if (!L) return;
    const shot = this.host.capture();
    const card = this.compose(shot);
    const url = this.encode(card);
    const st = this.host.ctx.state;
    const day = Math.floor(st.minutes / 1440) + 1;
    this.last = url;
    this.lastDay = day;
    // camera flash
    const flash = document.createElement('div');
    flash.className = 'photo-flash';
    L.appendChild(flash);
    setTimeout(() => flash.remove(), 600);
    this.host.sfx('camera_click');
    const before = (st.photos ?? []).length;
    st.photos = [{ day, img: url }, ...(st.photos ?? [])].slice(0, MAX_POSTCARDS);
    bump(this.host.ctx, 'photos');
    this.host.ctx.bus.emit('photosChanged', undefined);
    this.host.toast(before >= MAX_POSTCARDS ? S.photo.savedFull : S.photo.saved);
    // a look at the postcard, with "Save to device"
    L.querySelector('.postcard-preview')?.remove();
    const P = S.photo;
    const prev = document.createElement('div');
    prev.className = 'postcard-preview';
    prev.innerHTML = `<img src="${url}" alt="${esc(P.postcard)}"/><div class="pc-actions">
      <button class="btn gold big" data-p="save">${ICONS.save}${P.saveDevice}</button>
      <button class="btn big" data-p="album">${ICONS.star}${P.album}</button>
      <button class="btn primary big" data-p="again">${ICONS.camera ?? ''}${P.again}</button></div>`;
    L.appendChild(prev);
  }

  private saveLast(): void {
    if (!this.last) return;
    downloadDataUrl(this.last, `meadowbrook-postcard-day-${this.lastDay}.jpg`);
    this.host.blip('click');
  }
}
