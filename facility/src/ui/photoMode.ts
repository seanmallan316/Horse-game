import type { Ctx } from '../core/context';
import { bump } from '../core/progress';
import { ICONS } from './icons';
import { S } from './strings';

export interface PhotoHost {
  ctx: Ctx;
  root(): HTMLElement;
  /** render one frame and copy the 3D view into a 2D canvas */
  capture(): HTMLCanvasElement;
  sfx(name: string): void;
  blip(kind: 'click' | 'cash'): void;
  toast(text: string): void;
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

const MAX_PHOTOS = 12;

function svgImage(svg: string, size: number): Promise<HTMLImageElement> {
  const src = svg.replace('<svg ', `<svg xmlns="http://www.w3.org/2000/svg" `).replace(/width="\d+" height="\d+"/, `width="${size}" height="${size}"`);
  return new Promise((res) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => res(img);
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(src)}`;
  });
}

/**
 * Photo mode: hides the game UI so kids can frame the farm with the normal camera controls,
 * then "Snap!" saves a framed PNG (download) and keeps a small thumbnail in the Photo album.
 */
export class PhotoMode {
  private layer: HTMLElement | null = null;
  private frame = FRAMES[0];
  private icons = new Map<string, HTMLImageElement>();

  constructor(private host: PhotoHost) {}

  get active(): boolean {
    return !!this.layer;
  }

  open(): void {
    if (this.layer) return;
    const P = S.photo;
    const L = document.createElement('div');
    L.className = 'photo-layer';
    L.innerHTML = `<div class="photo-frame"></div>
      <div class="photo-hint">${P.hint}</div>
      <div class="photo-bar">
        <div class="photo-frames">${FRAMES.map((f) => `<button class="photo-fr" data-f="${f.id}" style="--c:${f.border}" aria-label="${P.frame} ${f.name}">${ICONS[f.stickers[0]] ?? ''}</button>`).join('')}</div>
        <button class="btn primary big photo-snap" data-p="snap">${ICONS.camera ?? ''}${P.snap}</button>
        <button class="btn big" data-p="close">${P.done}</button>
      </div>`;
    this.host.root().appendChild(L);
    this.host.root().classList.add('photo');
    this.layer = L;
    this.setFrame(this.frame.id);
    L.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-p],[data-f]');
      if (!b) return;
      if (b.dataset.f) this.setFrame(b.dataset.f);
      else if (b.dataset.p === 'snap') void this.snap();
      else this.close();
    });
    window.addEventListener('keydown', this.onKey);
    (L.querySelector('.photo-snap') as HTMLElement).focus({ preventScroll: true });
    for (const f of FRAMES) for (const k of f.stickers) if (!this.icons.has(k) && ICONS[k]) void svgImage(ICONS[k], 96).then((img) => this.icons.set(k, img));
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
      this.close();
    }
  };

  private setFrame(id: string): void {
    this.frame = FRAMES.find((f) => f.id === id) ?? FRAMES[0];
    const L = this.layer;
    if (!L) return;
    (L.querySelector('.photo-frame') as HTMLElement).style.setProperty('--c', this.frame.border);
    L.querySelectorAll<HTMLElement>('.photo-fr').forEach((b) => b.classList.toggle('on', b.dataset.f === id));
  }

  /** Compose the framed photo, offer it as a PNG download and keep a thumbnail in the album. */
  async snap(): Promise<void> {
    const L = this.layer;
    if (!L) return;
    const shot = this.host.capture();
    const W = shot.width;
    const H = shot.height;
    const pad = Math.round(Math.min(W, H) * 0.045);
    const out = document.createElement('canvas');
    out.width = W;
    out.height = H;
    const g = out.getContext('2d')!;
    g.drawImage(shot, 0, 0);
    // chunky rounded frame
    g.lineWidth = pad * 2;
    g.strokeStyle = this.frame.border;
    g.strokeRect(0, 0, W, H);
    g.lineWidth = Math.max(3, pad * 0.18);
    g.strokeStyle = '#4a2f1d';
    g.strokeRect(pad, pad, W - pad * 2, H - pad * 2);
    // corner stickers
    const sz = pad * 2.6;
    const corners: [number, number][] = [
      [pad * 0.2, pad * 0.2],
      [W - sz - pad * 0.2, pad * 0.2],
      [pad * 0.2, H - sz - pad * 0.2],
      [W - sz - pad * 0.2, H - sz - pad * 0.2],
    ];
    corners.forEach(([x, y], i) => {
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(x + sz / 2, y + sz / 2, sz / 2, 0, Math.PI * 2);
      g.fill();
      g.lineWidth = 3;
      g.strokeStyle = '#4a2f1d';
      g.stroke();
      const img = this.icons.get(this.frame.stickers[i]);
      if (img && img.complete && img.naturalWidth) g.drawImage(img, x + sz * 0.15, y + sz * 0.15, sz * 0.7, sz * 0.7);
    });
    // caption
    const day = Math.floor(this.host.ctx.state.minutes / 1440) + 1;
    const text = S.photo.caption(day);
    g.font = `600 ${Math.round(pad * 0.9)}px Fredoka, Nunito, sans-serif`;
    const tw = g.measureText(text).width + pad;
    g.fillStyle = this.frame.inner;
    g.fillRect(W / 2 - tw / 2, H - pad * 1.55, tw, pad * 1.3);
    g.fillStyle = '#4a2f1d';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, W / 2, H - pad * 0.9);

    // camera flash
    const flash = document.createElement('div');
    flash.className = 'photo-flash';
    L.appendChild(flash);
    setTimeout(() => flash.remove(), 600);
    this.host.blip('click');
    this.host.sfx('star');

    // small thumbnail for the album (kept in the save, capped)
    const th = document.createElement('canvas');
    th.width = 200;
    th.height = Math.round((200 * H) / W);
    th.getContext('2d')!.drawImage(out, 0, 0, th.width, th.height);
    const st = this.host.ctx.state;
    st.photos = [{ day, img: th.toDataURL('image/jpeg', 0.7) }, ...(st.photos ?? [])].slice(0, MAX_PHOTOS);
    bump(this.host.ctx, 'photos');
    this.host.ctx.bus.emit('photosChanged', undefined);
    this.host.toast(S.photo.saved);

    // download the full-size framed picture
    await new Promise<void>((res) =>
      out.toBlob((blob) => {
        if (blob) {
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `meadowbrook-day-${day}.png`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 4000);
        }
        res();
      }, 'image/png'),
    );
  }
}
