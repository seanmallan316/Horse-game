import type { Ctx } from '../core/context';
import type { Horse, Trait } from '../core/types';
import { bump } from '../core/progress';
import { S } from '../ui/strings';

export const TRAITS: Trait[] = ['cheeky', 'sleepy', 'brave', 'shy', 'greedy', 'cuddly'];
export const TRAIT_ICON: Record<Trait, string> = { cheeky: 'wink', sleepy: 'moon', brave: 'shield', shy: 'blush', greedy: 'carrot', cuddly: 'heart' };

/** Every horse has one personality trait (given once, kept in the save). */
export function traitOf(h: Horse): Trait {
  if (!h.trait) h.trait = TRAITS[(h.id * 7 + h.name.length * 3) % TRAITS.length];
  return h.trait;
}

/** Minutes two horses must graze in the same field before they become best friends. */
const FRIEND_MINUTES = 180;

/**
 * Horses grazing in the same field slowly become best friends (one best friend each). Called from
 * the simulation with sim minutes.
 */
export function updateFriendships(ctx: Ctx, simMin: number): void {
  const grazing = ctx.state.horses.filter((h) => h.task === 'grazing' && h.pastureId);
  for (let i = 0; i < grazing.length; i++) {
    for (let j = i + 1; j < grazing.length; j++) {
      const a = grazing[i];
      const b = grazing[j];
      if (a.pastureId !== b.pastureId) continue;
      if (a.bestFriend || b.bestFriend) continue;
      const fa = (a.friendTime ??= {});
      fa[b.id] = (fa[b.id] ?? 0) + simMin;
      if (fa[b.id] >= FRIEND_MINUTES) {
        a.bestFriend = b.id;
        b.bestFriend = a.id;
        ctx.bus.emit('toast', { text: S.traits.friends(a.name, b.name), kind: 'good' });
        ctx.bus.emit('hearts', a.id);
        ctx.bus.emit('hearts', b.id);
        bump(ctx, 'friends');
      }
    }
  }
}

/** Best friend in the same field (for grazing side by side), if any. */
export function friendInField(ctx: Ctx, h: Horse): Horse | null {
  if (!h.bestFriend) return null;
  const f = ctx.state.horses.find((x) => x.id === h.bestFriend);
  return f && f.task === 'grazing' && f.pastureId === h.pastureId ? f : null;
}
