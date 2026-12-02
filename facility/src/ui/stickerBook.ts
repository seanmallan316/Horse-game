import type { Ctx } from '../core/context';
import { STICKERS } from '../core/progress';
import { esc, ICONS } from './icons';
import { S } from './strings';

/** Sticker book + photo album (its own chunk: loaded the first time the album opens). */
export function renderStickers(ctx: Ctx): string {
  const got = ctx.state.stickers ?? {};
  const n = STICKERS.filter((d) => got[d.id] !== undefined).length;
  let html = `${albumButton(ctx)}<div class="card album-head"><b>${S.stickers.count(n, STICKERS.length)}</b><div class="bar care"><i style="width:${(n / STICKERS.length) * 100}%"></i></div></div><div class="album">`;
  for (const d of STICKERS) {
    const have = got[d.id] !== undefined;
    html += `<div class="album-slot ${have ? 'have' : ''}" title="${esc(d.how)}"><div class="sticker" style="--bg:${have ? d.bg : '#eee6d4'}">${have ? ICONS[d.icon] ?? ICONS.star : '<span class="q">?</span>'}</div>
      <b>${have ? esc(d.name) : S.stickers.locked}</b><span class="meta">${esc(d.how)}</span></div>`;
  }
  html += '</div>';
  const photos = ctx.state.photos ?? [];
  html += `<h4 class="section-title">${ICONS.camera}${S.photo.album}</h4>`;
  html += photos.length
    ? `<div class="photo-album">${photos.map((p, i) => `<button class="polaroid" data-act="album" data-id="${i}" aria-label="${esc(S.photo.postcard)} ${i + 1}"><img src="${p.img}" alt=""/><span class="pc-cap">${esc(S.photo.caption(p.day).split('·')[1] ?? '')}</span></button>`).join('')}</div>`
    : `<p class="panel-note">${S.photo.empty}</p>`;
  return html;
}

/** The album button that sits at the top of the Stickers screen. */
export function albumButton(ctx: Ctx): string {
  const n = (ctx.state.photos ?? []).length;
  return `<button class="btn gold big album-open" data-act="album" data-id="0">${ICONS.camera}${S.photo.albumOpen(n)}</button>`;
}

export interface AlbumHost {
  ctx: Ctx;
  root: HTMLElement;
  sfx(name: string): void;
  blip(kind: 'click'): void;
  speak?(text: string): void;
}

/** Full-screen Photo album: one big postcard at a time, page through, save to the device, throw away. */
export function openAlbum(host: AlbumHost, start = 0): void {
  host.root.querySelector('.album-viewer')?.remove();
  const P = S.photo;
  const w = document.createElement('div');
  w.className = 'album-viewer';
  w.setAttribute('role', 'dialog');
  w.setAttribute('aria-label', P.album);
  host.root.appendChild(w);
  let i = start;
  const list = (): { day: number; img: string }[] => host.ctx.state.photos ?? [];
  const close = (): void => {
    w.remove();
    window.removeEventListener('keydown', onKey, true);
  };
  const render = (): void => {
    const l = list();
    if (!l.length) {
      w.innerHTML = `<div class="av-card"><h2>${ICONS.camera}${P.album}</h2><p class="big-text">${P.empty}</p><div class="av-actions"><button class="btn primary big" data-a="close">${P.close}</button></div></div>`;
      return;
    }
    i = Math.max(0, Math.min(l.length - 1, i));
    const p = l[i];
    w.innerHTML = `<div class="av-card">
      <h2>${ICONS.camera}${P.album} <span class="meta">${P.count(i + 1, l.length)}</span></h2>
      <div class="av-page"><button class="btn big av-nav" data-a="prev" ${i === 0 ? 'disabled' : ''} aria-label="${P.prev}">‹</button>
        <img class="av-img" src="${p.img}" alt="${esc(P.postcard)}"/>
        <button class="btn big av-nav" data-a="next" ${i >= l.length - 1 ? 'disabled' : ''} aria-label="${P.next}">›</button></div>
      <div class="av-actions">
        <button class="btn gold big" data-a="save">${ICONS.save}${P.saveDevice}</button>
        <button class="btn big danger" data-a="del">${P.del}</button>
        <button class="btn primary big" data-a="close">${P.close}</button>
      </div></div>`;
  };
  const turn = (d: number): void => {
    const n = i + d;
    if (n < 0 || n >= list().length) return;
    i = n;
    host.sfx('page_turn');
    render();
    w.querySelector('.av-img')?.classList.add(d > 0 ? 'from-right' : 'from-left');
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.stopImmediatePropagation();
      close();
    } else if (e.key === 'ArrowRight') turn(1);
    else if (e.key === 'ArrowLeft') turn(-1);
  };
  window.addEventListener('keydown', onKey, true);
  w.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-a]');
    if (!b) {
      if (e.target === w) close();
      return;
    }
    const a = b.dataset.a;
    if (a === 'close') close();
    else if (a === 'prev') turn(-1);
    else if (a === 'next') turn(1);
    else if (a === 'save') {
      const p = list()[i];
      if (p) {
        const link = document.createElement('a');
        link.href = p.img;
        link.download = `meadowbrook-postcard-day-${p.day}.jpg`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        host.blip('click');
      }
    } else if (a === 'del') {
      if (!confirm(P.delAsk)) return;
      host.ctx.state.photos = list().filter((_, k) => k !== i);
      host.ctx.bus.emit('photosChanged', undefined);
      host.sfx('page_turn');
      render();
    }
  });
  host.sfx('page_turn');
  render();
  (w.querySelector('[data-a="close"]') as HTMLElement | null)?.focus({ preventScroll: true });
}
