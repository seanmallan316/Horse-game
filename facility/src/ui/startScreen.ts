import { S } from './strings';
import { esc, ICONS } from './icons';
import type { SlotInfo } from '../core/save';

export interface StartHandlers {
  hasSave: boolean;
  /** the three farm slots (null = empty) and which one is loaded */
  slots: (SlotInfo | null)[];
  active: number;
  onPlay(): void;
  onNewFarm(mode: 'little' | 'empty', slot: number): void;
  onOpenSlot(slot: number): void;
  onDeleteSlot(slot: number): void;
  onSettings(): void;
  onFirstTap(): void;
}

const HORSESHOE = `<svg class="logo-shoe" viewBox="0 0 64 64" aria-hidden="true"><path d="M16 56c-6-8-7-20-2-29 4-8 11-12 18-12s14 4 18 12c5 9 4 21-2 29" fill="none" stroke="#4a2f1d" stroke-width="13" stroke-linecap="round"/><path d="M16 56c-6-8-7-20-2-29 4-8 11-12 18-12s14 4 18 12c5 9 4 21-2 29" fill="none" stroke="#ffc53d" stroke-width="8" stroke-linecap="round"/><g fill="#4a2f1d"><circle cx="14" cy="41" r="1.8"/><circle cx="15" cy="30" r="1.8"/><circle cx="22" cy="21" r="1.8"/><circle cx="42" cy="21" r="1.8"/><circle cx="49" cy="30" r="1.8"/><circle cx="50" cy="41" r="1.8"/></g></svg>`;

/**
 * Title screen over a slowly panning illustrated farm: logo, Play / New farm / Settings, and the
 * Little farm vs Empty field choice. Removes itself when the player starts.
 */
export class StartScreen {
  readonly el: HTMLElement;
  private tapped = false;
  private target = 0;

  private slotCards(): string {
    const T = S.start;
    return this.h.slots
      .map((info, i) => {
        const pic = info?.thumb ? `<img src="${info.thumb}" alt=""/>` : `<span class="slot-pic">${info ? ICONS.stable : ICONS.paddock}</span>`;
        const body = info
          ? `<b>${esc(info.name)}</b><span>${T.slotLine(info.day, info.horses)}</span>`
          : `<b>${T.emptySlot}</b><span>${T.newHere}</span>`;
        return `<div class="slot ${i === this.h.active ? 'on' : ''} ${info ? '' : 'empty'}"><button class="slot-main" data-slot="${i}" aria-label="${esc(info ? info.name : T.emptySlot)}">${pic}${body}</button>${
          info ? `<button class="slot-del" data-del="${i}" aria-label="${T.del}" title="${T.del}">&times;</button>` : ''
        }</div>`;
      })
      .join('');
  }

  constructor(parent: HTMLElement, private h: StartHandlers) {
    this.el = document.createElement('div');
    this.el.className = 'start-screen';
    const sparks = Array.from({ length: 14 }, (_, i) => {
      const left = (i * 37) % 100;
      const delay = (i * 0.83) % 7;
      const dur = 7 + ((i * 1.7) % 5);
      return `<i class="drift ${i % 3 === 0 ? 'fly' : ''}" style="left:${left}%;animation-delay:-${delay}s;animation-duration:${dur}s">${i % 3 === 0 ? ICONS.breeding : ICONS.sparkle}</i>`;
    }).join('');
    this.el.innerHTML = `
      <div class="start-bg"></div>
      <div class="start-sparks">${sparks}</div>
      <div class="start-logo">${HORSESHOE}<div><h1>${S.gameShort}</h1><p>${S.gameSub}</p></div></div>
      <div class="start-menu">
        <button class="btn primary huge" data-s="play">${ICONS.play}${h.hasSave ? S.start.continue : S.start.play}</button>
        <div class="slot-row">${this.slotCards()}</div>
        <button class="btn big" data-s="new">${ICONS.stable}${S.start.newFarm}</button>
        <button class="btn big" data-s="settings">${ICONS.gear}${S.start.settings}</button>
      </div>
      <div class="start-choice hidden">
        <h2>${S.start.choose}</h2>
        <div class="choice-cards">
          <button class="choice-card" data-s="little"><span class="badge-best">${S.start.best}</span>${ICONS.stable}<b>${S.start.little}</b><span>${S.start.littleText}</span></button>
          <button class="choice-card" data-s="empty">${ICONS.paddock}<b>${S.start.empty}</b><span>${S.start.emptyText}</span></button>
        </div>
        <button class="btn" data-s="back">${S.start.back}</button>
      </div>`;
    parent.appendChild(this.el);
    this.el.addEventListener('pointerdown', () => {
      if (!this.tapped) {
        this.tapped = true;
        this.h.onFirstTap();
      }
    });
    this.target = this.h.active;
    this.el.addEventListener('click', (e) => {
      const slotBtn = (e.target as HTMLElement).closest<HTMLElement>('[data-slot],[data-del]');
      if (slotBtn) {
        const menu = this.el.querySelector('.start-menu') as HTMLElement;
        const choice = this.el.querySelector('.start-choice') as HTMLElement;
        if (slotBtn.dataset.del !== undefined) {
          const i = Number(slotBtn.dataset.del);
          if (confirm(S.start.confirmDel(this.h.slots[i]?.name ?? ''))) this.h.onDeleteSlot(i);
          return;
        }
        const i = Number(slotBtn.dataset.slot);
        if (this.h.slots[i]) {
          if (i === this.h.active) {
            this.close();
            this.h.onPlay();
          } else this.h.onOpenSlot(i);
        } else {
          this.target = i;
          menu.classList.add('hidden');
          choice.classList.remove('hidden');
        }
        return;
      }
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-s]');
      if (!b) return;
      const menu = this.el.querySelector('.start-menu') as HTMLElement;
      const choice = this.el.querySelector('.start-choice') as HTMLElement;
      switch (b.dataset.s) {
        case 'play':
          if (this.h.hasSave) {
            this.close();
            this.h.onPlay();
          } else this.pick('little');
          break;
        case 'new':
          this.target = this.h.active;
          menu.classList.add('hidden');
          choice.classList.remove('hidden');
          break;
        case 'back':
          choice.classList.add('hidden');
          menu.classList.remove('hidden');
          break;
        case 'settings':
          this.h.onSettings();
          break;
        case 'little':
        case 'empty':
          if (this.h.slots[this.target] && !confirm(S.start.replace)) return;
          this.pick(b.dataset.s);
          break;
      }
    });
  }

  private pick(mode: 'little' | 'empty'): void {
    this.close();
    this.h.onNewFarm(mode, this.target);
  }

  close(): void {
    this.el.classList.add('leaving');
    setTimeout(() => this.el.remove(), 600);
  }
}
