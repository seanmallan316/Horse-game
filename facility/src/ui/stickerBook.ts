import type { Ctx } from '../core/context';
import { STICKERS } from '../core/progress';
import { esc, ICONS } from './icons';
import { S } from './strings';

/** Sticker book + photo album (its own chunk: loaded the first time the album opens). */
export function renderStickers(ctx: Ctx): string {
  const got = ctx.state.stickers ?? {};
  const n = STICKERS.filter((d) => got[d.id] !== undefined).length;
  let html = `<div class="card album-head"><b>${S.stickers.count(n, STICKERS.length)}</b><div class="bar care"><i style="width:${(n / STICKERS.length) * 100}%"></i></div></div><div class="album">`;
  for (const d of STICKERS) {
    const have = got[d.id] !== undefined;
    html += `<div class="album-slot ${have ? 'have' : ''}" title="${esc(d.how)}"><div class="sticker" style="--bg:${have ? d.bg : '#eee6d4'}">${have ? ICONS[d.icon] ?? ICONS.star : '<span class="q">?</span>'}</div>
      <b>${have ? esc(d.name) : S.stickers.locked}</b><span class="meta">${esc(d.how)}</span></div>`;
  }
  html += '</div>';
  const photos = ctx.state.photos ?? [];
  html += `<h4 class="section-title">${ICONS.camera}${S.photo.album}</h4>`;
  html += photos.length
    ? `<div class="photo-album">${photos.map((p) => `<figure class="polaroid"><img src="${p.img}" alt="${esc(S.photo.caption(p.day))}"/><figcaption>${esc(S.photo.caption(p.day).split('·')[1] ?? '')}</figcaption></figure>`).join('')}</div>`
    : `<p class="panel-note">${S.photo.empty}</p>`;
  return html;
}
