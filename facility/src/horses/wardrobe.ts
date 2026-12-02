import type { Ctx } from '../core/context';
import type { Horse, Outfit } from '../core/types';
import { bump } from '../core/progress';
import { S } from '../ui/strings';

/** Dress-up items, the horse.glb node each one shows, and how it is unlocked. */
export type WardrobeItem = 'tack' | 'bow' | 'crown' | 'blanket' | 'hat';

export interface WardrobeDef {
  id: WardrobeItem;
  node: string;
  /** takes a colour swatch (tints the item's main material) */
  tint?: string;
  unlock: { stickers?: number; stars?: number };
}

export const WARDROBE: WardrobeDef[] = [
  { id: 'tack', node: 'tack', unlock: {} },
  { id: 'bow', node: 'acc_bow', tint: 'bow', unlock: {} },
  { id: 'crown', node: 'acc_flower_crown', unlock: { stickers: 3 } },
  { id: 'blanket', node: 'acc_blanket', tint: 'rug', unlock: { stars: 2 } },
  { id: 'hat', node: 'acc_party_hat', unlock: { stickers: 8 } },
];

export const SWATCHES = ['#ff5c9a', '#9b6bff', '#3d9bff', '#2fbf86', '#ffc531', '#ff7b39', '#f4f1ea'];
export const SWATCH_NAMES = ['Pink', 'Purple', 'Blue', 'Green', 'Yellow', 'Orange', 'White'];

export function stickerCount(ctx: Ctx): number {
  return Object.keys(ctx.state.stickers ?? {}).length;
}

export function isUnlocked(ctx: Ctx, id: WardrobeItem): boolean {
  const d = WARDROBE.find((w) => w.id === id)!;
  if (d.unlock.stickers && stickerCount(ctx) < d.unlock.stickers) return false;
  if (d.unlock.stars && ctx.state.rating < d.unlock.stars) return false;
  return true;
}

export function lockText(id: WardrobeItem): string {
  const d = WARDROBE.find((w) => w.id === id)!;
  if (d.unlock.stickers) return S.wardrobe.lockStickers(d.unlock.stickers);
  if (d.unlock.stars) return S.wardrobe.lockStars(d.unlock.stars);
  return '';
}

export function isWearing(o: Outfit | undefined, id: WardrobeItem): boolean {
  if (!o) return false;
  if (id === 'bow') return !!o.bow;
  if (id === 'blanket') return !!o.blanket;
  return !!o[id];
}

/** Pretty things worn (the saddle does not count for Best Dressed). */
export function wornCount(h: Horse): number {
  const o = h.outfit;
  if (!o) return 0;
  return Number(!!o.crown) + Number(!!o.bow) + Number(!!o.blanket) + Number(!!o.hat);
}

/** Put an item on or take it off; colour items keep their last colour. */
export function dressHorse(ctx: Ctx, h: Horse, id: WardrobeItem, on: boolean, colour?: string): void {
  if (on && !isUnlocked(ctx, id)) return;
  const o = (h.outfit ??= {});
  if (id === 'bow') o.bow = on ? colour ?? o.bow ?? SWATCHES[0] : null;
  else if (id === 'blanket') o.blanket = on ? colour ?? o.blanket ?? SWATCHES[2] : null;
  else o[id] = on;
  if (on) bump(ctx, 'dressups');
  ctx.bus.emit('horseUpdated', h);
}

/** Small string that changes whenever the look changes (for cheap view syncing). */
export function lookSig(h: { outfit?: Outfit; unicorn?: boolean }): string {
  const o = h.outfit ?? {};
  return `${h.unicorn ? 'U' : ''}|${o.tack ? 1 : 0}|${o.bow ?? ''}|${o.crown ? 1 : 0}|${o.blanket ?? ''}|${o.hat ? 1 : 0}`;
}

/** Toast once when a wardrobe item becomes available (stickers or stars). */
export function announceUnlocks(ctx: Ctx): void {
  const c = (ctx.state.counters ??= {});
  for (const d of WARDROBE) {
    if (!d.unlock.stickers && !d.unlock.stars) continue;
    const key = `wr_${d.id}`;
    if (c[key] || !isUnlocked(ctx, d.id)) continue;
    c[key] = 1;
    ctx.bus.emit('toast', { text: S.wardrobe.newItem(S.wardrobe.items[d.id]), kind: 'good' });
    ctx.bus.emit('sfx', { name: 'star' });
  }
}
