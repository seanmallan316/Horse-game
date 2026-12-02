import type { Ctx } from '../core/context';
import { counters } from '../core/progress';
import { ICONS } from './icons';
import { S } from './strings';
import { canSpeak, speak } from './speech';

export interface TutorialHost {
  ctx: Ctx;
  root(): HTMLElement;
  readAloud(): boolean;
  /** screen position of a horse (for pointing at it), or null */
  horseScreen(): { x: number; y: number } | null;
  sfx(name: string): void;
}

interface Step {
  id: string;
  /** css selectors tried in order: the first visible one gets the bouncing arrow */
  targets: string[];
  /** point at the horse in the 3D world instead */
  horse?: boolean;
  done(ctx: Ctx, base: number): boolean;
  /** baseline remembered when the step starts (for "lay 3 more path tiles") */
  base?(ctx: Ctx): number;
}

const has = (ctx: Ctx, kind: string): boolean => ctx.state.structures.some((s) => s.kind === kind);

const STEPS: Step[] = [
  { id: 'stable', targets: ['[data-build="stable"]', '[data-k="build"]'], done: (c) => has(c, 'stable') },
  { id: 'buy', targets: ['[data-act="buy"]:not([disabled])', '[data-panel="market"]'], done: (c) => c.state.horses.length > 0 },
  { id: 'pet', targets: [], horse: true, done: (c) => (counters(c).pets ?? 0) > 0 || (counters(c).brushes ?? 0) > 0 },
  {
    id: 'path',
    targets: ['[data-tool="path"]'],
    base: (c) => c.state.paths.length,
    done: (c, base) => c.state.paths.length >= base + 3 || (base >= 6 && c.state.paths.length >= base),
  },
  { id: 'arena', targets: ['[data-build="arena"]', '[data-k="build"]'], done: (c) => has(c, 'arena') || has(c, 'jumping') || has(c, 'dressage') },
  {
    id: 'train',
    targets: ['[data-act="train"]:not([disabled])', '[data-panel="roster"]'],
    done: (c) => (counters(c).sessions ?? 0) > 0 || c.state.horses.some((h) => h.task === 'toArena' || h.task === 'training' || h.trainNext),
  },
];

/**
 * Biscuit the farm dog: a friendly first-play helper. A small speech bubble (never blocking) and a
 * bouncing arrow at the right button walk a new player through build a barn → buy a horse → pet it →
 * lay a path → build a ring → train. Steps already done are skipped; progress is saved; skippable.
 */
export class Tutorial {
  private el: HTMLElement | null = null;
  private arrow: HTMLElement | null = null;
  private step = -1;
  private base = 0;
  private finishT = 0;

  constructor(private host: TutorialHost) {}

  get active(): boolean {
    return !!this.el;
  }

  /** Start (or restart) Biscuit from the first unfinished step. */
  start(fromScratch = false): void {
    const st = this.host.ctx.state;
    if (fromScratch || st.tutorial === undefined) st.tutorial = 0;
    if (st.tutorial < 0) return;
    this.build();
    this.goTo(st.tutorial);
  }

  stop(done = true): void {
    if (done) this.host.ctx.state.tutorial = -1;
    this.el?.remove();
    this.arrow?.remove();
    this.el = null;
    this.arrow = null;
    this.step = -1;
  }

  private build(): void {
    if (this.el) return;
    const T = S.biscuit;
    const el = document.createElement('div');
    el.className = 'biscuit';
    el.setAttribute('role', 'status');
    el.innerHTML = `<div class="biscuit-dog">${ICONS.dog}</div><div class="biscuit-bubble"><b>${T.name}</b><p></p>
      <div class="biscuit-btns">${canSpeak() ? `<button class="btn small" data-b="say" aria-label="${S.speak.button}">${ICONS.sound}</button>` : ''}<button class="btn small" data-b="skip">${T.skip}</button></div></div>`;
    el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-b]');
      if (!b) return;
      if (b.dataset.b === 'skip') this.stop(true);
      else speak(this.text());
    });
    const arrow = document.createElement('div');
    arrow.className = 'biscuit-arrow';
    arrow.innerHTML = `<svg viewBox="0 0 40 52" width="40" height="52" aria-hidden="true"><path d="M20 50L4 28h10V2h12v26h10z" fill="#ffc53d" stroke="#4a2f1d" stroke-width="3" stroke-linejoin="round"/></svg>`;
    this.host.root().append(el, arrow);
    this.el = el;
    this.arrow = arrow;
  }

  private text(): string {
    const id = this.step >= STEPS.length ? 'done' : STEPS[this.step]?.id ?? 'done';
    return S.biscuit.steps[id];
  }

  private goTo(i: number): void {
    const ctx = this.host.ctx;
    // skip steps that are already done (e.g. the ready-made little farm)
    while (i < STEPS.length && STEPS[i].done(ctx, STEPS[i].base?.(ctx) ?? 0)) i++;
    this.step = i;
    ctx.state.tutorial = i;
    if (i < STEPS.length) this.base = STEPS[i].base?.(ctx) ?? 0;
    const p = this.el?.querySelector('.biscuit-bubble p');
    if (p) p.textContent = this.text();
    this.el?.classList.remove('hop');
    void this.el?.offsetWidth;
    this.el?.classList.add('hop');
    if (i >= STEPS.length) this.finishT = 6;
    if (this.host.readAloud()) speak(this.text());
  }

  /** Called a few times a second: advance when a step is done and keep the arrow on its target. */
  update(dt: number): void {
    if (!this.el || !this.arrow) return;
    const ctx = this.host.ctx;
    if (this.step >= STEPS.length) {
      this.arrow.style.display = 'none';
      this.finishT -= dt;
      if (this.finishT <= 0) this.stop(true);
      return;
    }
    const s = STEPS[this.step];
    if (s.done(ctx, this.base)) {
      this.host.sfx('woof');
      this.goTo(this.step + 1);
      return;
    }
    let pos: { x: number; y: number; below: boolean } | null = null;
    if (s.horse) {
      const h = this.host.horseScreen();
      if (h) pos = { x: h.x, y: h.y - 40, below: false };
    } else {
      for (const sel of s.targets) {
        const t = this.host.root().querySelector<HTMLElement>(sel);
        if (!t) continue;
        const r = t.getBoundingClientRect();
        if (r.width < 4 || r.height < 4 || !t.offsetParent) continue;
        // point down at things low on the screen, up at things near the top
        const below = r.top < 140;
        pos = { x: r.left + r.width / 2, y: below ? r.bottom + 6 : r.top - 6, below };
        break;
      }
    }
    this.arrow.style.display = pos ? 'block' : 'none';
    if (pos) {
      this.arrow.style.left = `${pos.x}px`;
      this.arrow.style.top = `${pos.y}px`;
      this.arrow.classList.toggle('up', pos.below);
    }
  }
}
