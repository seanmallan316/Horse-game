import type { Ctx } from '../core/context';
import type { CompetitionResult } from '../core/events';
import {
  buyHorse,
  feedHorse,
  fireStaff,
  fmtMoney,
  hireStaff,
  pastureHorse,
  restHorse,
  retireHorse,
  returnBoarder,
  sellHorse,
  setVenuePref,
  toggleSchedule,
  trainHorse,
} from '../core/actions';
import type { Discipline, Settings, StructureKind, Tier, ToolId, VenuePref, WeatherKind } from '../core/types';
import { startBreeding } from '../breeding/breeding';
import { enterCompetition, ordinal } from '../sim/competition';
import { formatClock, formatDate, hourOf } from '../sim/clock';
import { computeRating } from '../sim/rating';
import { BUILD_ORDER, DECOR_ORDER, DEFS, FRIEND_ORDER } from '../structures/defs';
import { WEATHER_LABEL } from '../weather/weather';
import { CREST, esc, GUIDE_PICS, ICONS } from './icons';
import { S } from './strings';
import { seasonOf } from '../world/seasons';
import { nextStep } from './nextStep';
import { canSpeak, speak } from './speech';
import { bump, STICKERS } from '../core/progress';
import { JOB_REWARD, JOBS, jobProgress } from '../core/jobs';
import { practiseTrick, type Trick } from '../horses/tricks';
import { ROOF_COLOURS, WALL_COLOURS } from '../structures/paint';
import { renameHorse } from '../core/actions';
import {
  PANEL_ICONS,
  PANEL_TITLES,
  refreshRoster,
  refreshStaff,
  renderBreeding,
  renderFacility,
  renderLedger,
  renderMarket,
  renderRoster,
  renderSettings,
  renderShows,
  renderStaff,
  starsHtml,
  type PanelId,
  type UIState,
} from './panels';

export interface UIHost {
  ctx: Ctx;
  settings: Settings;
  setTool(t: ToolId): void;
  setSpeed(s: 0 | 1 | 3): void;
  setMuted(m: boolean): void;
  setVolume(v: number): void;
  setQuality(q: Settings['quality']): void;
  saveNow(): void;
  photoMode(): void;
  openRide(id: number): void;
  talentShow(id: number): void;
  restartTutorial(): void;
  newGame(): void;
  focusHorse(id: number): void;
  selectHorse(id: number): void;
  selectedHorse(): number;
  cycleWeather(): void;
  setWeather(k: WeatherKind | 'auto'): void;
  blip(kind: 'build' | 'cash' | 'error' | 'click'): void;
  sfx(name: string): void;
  setMusic(v: number): void;
  setReadAloud(v: boolean): void;
  setCalm(v: boolean): void;
  setLook(v: { textSize?: 'normal' | 'big'; bigButtons?: boolean; leftHanded?: boolean }): void;
  openCare(id: number, mode?: 'pet' | 'dress'): void;
}

const BUILD_HINT = (k: StructureKind): string => S.hints.build(DEFS[k].name);

const TOOL_HINTS = {
  select: S.hints.select,
  path: S.hints.path,
  demolish: S.hints.demolish,
  ...(Object.fromEntries((Object.keys(DEFS) as StructureKind[]).map((k) => [k, DEFS[k].decor ? S.hints.decor(DEFS[k].name) : BUILD_HINT(k)])) as Record<StructureKind, string>),
} as Record<ToolId, string>;

const WEATHER_ICON: Record<WeatherKind | 'auto', string> = { clear: ICONS.sun, overcast: ICONS.cloud, rain: ICONS.rain, auto: ICONS.auto };

/** Builds and updates all DOM UI. Reads state; changes go through actions or the host. */
export class HUD {
  private root: HTMLElement;
  private el: Record<string, HTMLElement> = {};
  private panel: PanelId | null = null;
  private panelBody!: HTMLElement;
  private palette!: HTMLElement;
  private lastClock = '';
  private lastFunds = NaN;
  private lastRating = -1;
  private lastRatingShown = -1;
  private moneyAnim = 0;
  private refreshTimer = 0;
  private dirtyPanel = false;
  private warnings: string[] = [];
  private tool: ToolId = 'select';
  private panelChanged = false;
  private lastGoal = '';
  /** optional hook (show-day scene) run before the results modal */
  beforeResult: ((r: CompetitionResult, done: () => void) => void) | null = null;
  /** set when the show scene already played the cheers */
  quietResult = false;
  readonly ui: UIState = { selectedHorse: 0, discipline: 'jumping', tier: 'local', showTab: 'enter', mare: 0, sire: 0 };

  constructor(container: HTMLElement, private host: UIHost) {
    this.root = document.createElement('div');
    this.root.className = 'ui-layer';
    container.appendChild(this.root);
    this.buildTopBar();
    this.buildToolbar();
    this.buildJobs();
    this.buildPanel();
    const banners = this.div('banners');
    banners.id = 'banners';
    const toasts = this.div('toasts');
    toasts.id = 'toasts';
    const hint = this.div('hint');
    hint.id = 'hint';
    const goal = this.div('goal');
    goal.id = 'goal';
    this.root.append(banners, toasts, hint, goal);
    this.el.goal = goal;
    this.el.banners = banners;
    this.el.toasts = toasts;
    this.el.hint = hint;

    const bus = host.ctx.bus;
    bus.on('toast', (t) => this.toast(t.text, t.kind));
    // every button clicks (mouse, touch or keyboard) and gives a tiny pop
    this.root.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('button, .pick, [role="button"], .switch');
      if (!b || (b as HTMLButtonElement).disabled) return;
      host.blip('click');
      if (host.settings.calmMotion || b.classList.contains('care-stage')) return;
      const tf = getComputedStyle(b).transform;
      if (tf !== 'none' && !b.classList.contains('tap-pop')) return;
      b.classList.remove('tap-pop');
      void b.offsetWidth;
      b.classList.add('tap-pop');
    });
    window.addEventListener('keydown', (e) => this.onEscape(e));
    for (const ev of ['pointerdown', 'keydown', 'wheel'] as const) window.addEventListener(
        ev,
        () => {
          this.lastActivity = performance.now();
          this.idleHinted = false;
        },
        { passive: true },
      );
    bus.on('funds', () => this.updateFunds());
    bus.on('connectivity', (w) => {
      this.warnings = w;
      this.renderBanners();
    });
    bus.on('horsesChanged', () => this.markDirty(['roster', 'market', 'shows', 'breeding', 'facility']));
    bus.on('marketChanged', () => this.markDirty(['market']));
    bus.on('photosChanged', () => this.markDirty(['stickers']));
    bus.on('jobsChanged', () => this.updateJobs());
    bus.on('staffChanged', () => this.markDirty(['staff', 'facility']));
    bus.on('horseUpdated', () => this.markDirty(['shows', 'breeding']));
    bus.on('structuresChanged', () => {
      this.markDirty(['market', 'ledger', 'breeding', 'facility']);
      this.renderPalette();
    });
    bus.on('log', () => this.markDirty(['ledger']));
    bus.on('newDay', () => this.markDirty(['shows', 'ledger', 'market', 'staff', 'breeding', 'facility']));
    bus.on('competition', (r) => {
      this.togglePanel(null); // the results card gets the stage to itself
      if (this.beforeResult) this.beforeResult(r, () => this.showCompetition(r));
      else this.showCompetition(r);
    });
    bus.on('sticker', (id) => this.stickerPop(id));
    bus.on('foalBorn', (id) => this.namePopup(id, true));
    bus.on('gameOver', () => this.showGameOver());
    bus.on('speed', () => this.updateSpeedButtons());
    bus.on('weather', () => {
      this.updateWeatherButton();
      this.markDirty(['settings', 'facility']);
    });
    this.updateFunds();
    this.updateRating();
    this.updateWeatherButton();
    this.setToolActive('select');
  }

  private div(cls: string): HTMLElement {
    const d = document.createElement('div');
    d.className = cls;
    return d;
  }

  // ---------------------------------------------------------------- top bar
  private buildTopBar(): void {
    const bar = this.div('wood');
    bar.id = 'topbar';
    const H = S.hud;
    bar.innerHTML = `
      <div class="crest" title="${S.gameTitle}">${CREST}<div class="crest-text"><div class="title">${S.gameShort}</div><div class="sub">${S.gameSub}</div></div></div>
      <div class="stat-chip money" title="${H.money}">${ICONS.coin}<div><span class="lbl">${H.money}</span><span class="val" data-k="funds">$0</span></div></div>
      <button class="stat-chip chip-btn starchip" data-k="ratingchip" title="${H.starsTip}">${ICONS.star}<div><span class="lbl">${H.stars}</span><span class="val" data-k="rating"></span></div></button>
      <div class="stat-chip" title="${H.horses}">${ICONS.horse}<div><span class="lbl">${H.horses}</span><span class="val" data-k="horses">0/0</span></div></div>
      <div class="spacer"></div>
      <button class="stat-chip chip-btn" data-k="weather" title="${H.weatherTip}"><span data-k="wicon">${ICONS.sun}</span><div><span class="lbl">${H.weather}</span><span class="val small" data-k="wlabel"></span></div></button>
      <div class="stat-chip clock"><span data-k="sky">${ICONS.sun}</span><div><span class="lbl" data-k="date"></span><span class="val" data-k="time">07:00</span></div></div>
      <div class="btn-group" role="group">
        <button class="tb-btn" data-speed="0" title="${H.pause}">${ICONS.pause}</button>
        <button class="tb-btn" data-speed="1" title="${H.play}">${ICONS.play}</button>
        <button class="tb-btn" data-speed="3" title="${H.fast}">${ICONS.fast}</button>
      </div>
      <div class="btn-group">
        <button class="tb-btn" data-k="mute" title="${H.sound}">${ICONS.sound}</button>
        <input class="vol" type="range" min="0" max="100" data-k="vol" title="${H.volume}"/>
        <button class="tb-btn" data-k="photo" title="${S.photo.button}" aria-label="${S.photo.button}">${ICONS.camera}</button>
        <button class="tb-btn" data-k="save" title="${H.save}">${ICONS.save}</button>
        <button class="tb-btn" data-k="settings" title="${H.settings}">${ICONS.gear}</button>
      </div>`;
    this.root.appendChild(bar);
    for (const k of ['funds', 'rating', 'ratingchip', 'horses', 'date', 'time', 'sky', 'mute', 'vol', 'save', 'settings', 'weather', 'wicon', 'wlabel']) {
      this.el[k] = bar.querySelector(`[data-k="${k}"]`) as HTMLElement;
    }
    bar.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((b) =>
      b.addEventListener('click', () => this.host.setSpeed(Number(b.dataset.speed) as 0 | 1 | 3)),
    );
    const vol = this.el.vol as HTMLInputElement;
    vol.value = String(Math.round(this.host.settings.volume * 100));
    vol.addEventListener('input', () => this.host.setVolume(Number(vol.value) / 100));
    this.el.mute.addEventListener('click', () => {
      this.host.setMuted(!this.host.settings.muted);
      this.updateMute();
    });
    this.el.save.addEventListener('click', () => this.host.saveNow());
    bar.querySelector('[data-k="photo"]')?.addEventListener('click', () => {
      this.togglePanel(null);
      this.host.photoMode();
    });
    this.el.settings.addEventListener('click', () => this.togglePanel('settings'));
    this.el.ratingchip.addEventListener('click', () => this.togglePanel('facility'));
    this.el.weather.addEventListener('click', () => this.host.cycleWeather());
    this.updateMute();
    this.updateSpeedButtons();
  }

  updateMute(): void {
    this.el.mute.innerHTML = this.host.settings.muted ? ICONS.mute : ICONS.sound;
  }

  updateSpeedButtons(): void {
    const sp = this.host.ctx.state.speed;
    this.root.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((b) => b.classList.toggle('active', Number(b.dataset.speed) === sp));
  }

  private updateWeatherButton(): void {
    const w = this.host.ctx.state.weather;
    this.el.wicon.innerHTML = WEATHER_ICON[w.kind];
    this.el.wlabel.textContent = w.auto ? `${WEATHER_LABEL[w.kind]}*` : WEATHER_LABEL[w.kind];
  }

  private updateFunds(): void {
    const f = this.host.ctx.state.funds;
    if (f === this.lastFunds) return;
    const from = Number.isNaN(this.lastFunds) ? f : this.lastFunds;
    this.lastFunds = f;
    this.rollMoney(from, f);
    this.el.funds.classList.toggle('neg', f < 0);
    this.renderBanners();
    this.markDirty(['market', 'shows', 'staff', 'breeding']);
  }

  private updateRating(): void {
    const st = this.host.ctx.state;
    const r = Math.round(st.rating * 20) / 20;
    if (r === this.lastRating) return;
    const crossed = Math.floor(r) !== Math.floor(this.lastRating) && this.lastRating >= 0;
    this.lastRating = r;
    const rising = r > this.lastRatingShown && this.lastRatingShown >= 0;
    this.lastRatingShown = r;
    this.el.rating.innerHTML = `${starsHtml(r)}`;
    const b = computeRating(this.host.ctx);
    const pc = (v: number): string => `${Math.round(v * 100)}%`;
    const F = S.facility;
    this.el.ratingchip.title = `${S.hud.starsTip}\n${F.clean} ${pc(b.cleanliness)} · ${F.care} ${pc(b.care)} · ${F.wins} ${pc(b.wins)} · ${F.staff} ${pc(b.staff)}`;
    if (rising && Math.floor(r * 2) > Math.floor((r - 0.05) * 2)) {
      this.sparkleAt(this.el.ratingchip);
      this.host.sfx('star');
    }
    if (crossed) {
      this.renderPalette();
      this.markDirty(['breeding', 'shows']);
    }
  }

  // ---------------------------------------------------------------- toolbar & build palette
  private buildToolbar(): void {
    const bar = this.div('wood');
    bar.id = 'toolbar';
    const tool = (id: ToolId, icon: string, name: string, cost: string, key: string): string =>
      `<button class="tool" data-tool="${id}" title="${name} (${key})">${icon}<span class="name">${name}</span><span class="cost">${cost}</span></button>`;
    const mgmt = (id: PanelId, icon: string, name: string, sub: string): string =>
      `<button class="tool mgmt" data-panel="${id}">${icon}<span class="name">${name}</span><span class="cost" data-sub="${id}">${sub}</span></button>`;
    const T = S.tools;
    bar.innerHTML = [
      tool('select', ICONS.select, T.select.name, T.select.sub, 'Esc'),
      '<div class="tool-sep"></div>',
      `<button class="tool" data-k="build" title="${T.build.name}">${ICONS.build}<span class="name">${T.build.name}</span><span class="cost">${T.build.sub}</span></button>`,
      tool('path', ICONS.path, T.path.name, T.path.sub, 'P'),
      tool('demolish', ICONS.demolish, T.demolish.name, T.demolish.sub, 'X'),
      '<div class="tool-sep"></div>',
      mgmt('market', ICONS.market, T.market.name, T.market.sub),
      mgmt('roster', ICONS.horse, T.roster.name, T.roster.sub),
      mgmt('staff', ICONS.staff, T.staff.name, T.staff.sub),
      mgmt('shows', ICONS.trophy, T.shows.name, T.shows.sub),
      mgmt('breeding', ICONS.breeding, T.breeding.name, T.breeding.sub),
      mgmt('stickers', ICONS.star, S.stickers.button, S.stickers.sub),
      mgmt('ledger', ICONS.ledger, T.ledger.name, T.ledger.sub),
    ].join('');
    this.root.appendChild(bar);
    // everything that floats above the bar (jobs, hint, Biscuit, toasts) is placed from its real height
    const measure = (): void => {
      const r = bar.getBoundingClientRect();
      if (r.height) this.root.style.setProperty('--bar-h', `${Math.round(window.innerHeight - r.top)}px`);
    };
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(measure).observe(bar);
    window.addEventListener('resize', measure);
    requestAnimationFrame(measure);
    bar.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) =>
      b.addEventListener('click', () => {
        this.palette.classList.add('hidden');
        this.host.setTool(b.dataset.tool as ToolId);
      }),
    );
    bar.querySelectorAll<HTMLButtonElement>('[data-panel]').forEach((b) =>
      b.addEventListener('click', () => {
        const p = b.dataset.panel as PanelId;
        // the Next hint names a horse: open My Horses right at that horse's card
        if (p === 'roster' && this.panel !== 'roster' && this.nextHorse && this.host.ctx.state.horses.some((h) => h.id === this.nextHorse)) {
          const id = this.nextHorse;
          this.host.selectHorse(id);
          requestAnimationFrame(() => this.panelBody.querySelector(`[data-horse="${id}"]`)?.scrollIntoView({ block: 'start', behavior: this.host.settings.calmMotion ? 'auto' : 'smooth' }));
          return;
        }
        this.togglePanel(p);
      }),
    );
    this.el.build = bar.querySelector('[data-k="build"]') as HTMLElement;
    this.el.build.addEventListener('click', () => {
      this.renderPalette();
      this.palette.classList.toggle('hidden');
    });

    this.palette = this.div('wood hidden');
    this.palette.id = 'palette';
    this.root.appendChild(this.palette);
    this.palette.addEventListener('click', (e) => {
      const tb = (e.target as HTMLElement).closest<HTMLElement>('[data-paltab]');
      if (tb) {
        this.palTab = tb.dataset.paltab as 'build' | 'friends' | 'pretty';
        this.renderPalette();
        return;
      }
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-build]');
      if (!b || b.disabled) return;
      this.palette.classList.add('hidden');
      this.host.setTool(b.dataset.build as ToolId);
    });
    this.renderPalette();
    document.addEventListener(
      'pointerdown',
      (e) => {
        const el = e.target as HTMLElement;
        if (!this.palette.contains(el) && !this.el.build.contains(el)) this.palette.classList.add('hidden');
      },
      true,
    );
  }

  private palTab: 'build' | 'friends' | 'pretty' = 'build';
  private goalUntil = 0;
  private lastActivity = performance.now();
  private idleHinted = false;

  private renderPalette(): void {
    if (!this.palette) return;
    const st = this.host.ctx.state;
    const item = (k: StructureKind): string => {
      const d = DEFS[k];
      const locked = !!d.minRating && st.rating < d.minRating;
      const icon = ICONS[k] ?? ICONS.sparkle;
      return `<button class="pal-item ${d.decor ? 'decor' : ''} ${locked ? 'locked' : ''} ${this.tool === k ? 'active' : ''}" data-build="${k}" ${locked ? 'disabled' : ''} title="${esc(d.description)}">
          <span class="pi-icon">${icon}</span><span class="pi-body"><b>${d.name}</b>
          <span class="meta">${esc(d.description)}</span>${d.decor ? '' : `<span class="meta dim">${S.build.size(d.w, d.d, fmtMoney(d.upkeep))}</span>`}</span>
          <span class="pi-cost">${locked ? `${ICONS.lock} ${S.build.locked(d.minRating ?? 0)}` : d.decor && (st.freeDecor ?? 0) > 0 ? `<b class="free-tag">${S.build.freeDecor(st.freeDecor ?? 0)}</b>` : fmtMoney(d.cost)}</span></button>`;
    };
    const B = S.build;
    const tab = this.palTab;
    const tabs = `<div class="seg pal-tabs">${(['build', 'friends', 'pretty'] as const)
      .map((t) => `<button data-paltab="${t}" class="${tab === t ? 'on' : ''}">${t === 'build' ? ICONS.stable : t === 'friends' ? ICONS.coop : ICONS.flowerbed}${t === 'build' ? B.tabBuild : t === 'friends' ? B.tabFriends : B.tabPretty}</button>`)
      .join('')}</div>`;
    this.palette.innerHTML =
      `<div class="pal-title">${B.title}</div>${tabs}` +
      (tab === 'build'
        ? BUILD_ORDER.map(item).join('')
        : tab === 'friends'
          ? `<p class="pal-note">${B.friendsNote}</p>${FRIEND_ORDER.map(item).join('')}`
          : `<p class="pal-note">${B.decorNote}</p><div class="decor-row">${DECOR_ORDER.map(item).join('')}</div>`);
  }

  setToolActive(t: ToolId): void {
    this.tool = t;
    this.palette.classList.add('hidden');
    const isBuild = t in DEFS;
    this.root.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
    this.el.build.classList.toggle('active', isBuild);
    this.el.hint.innerHTML = TOOL_HINTS[t];
    this.renderPalette();
  }

  setHint(html: string | null, tool: ToolId): void {
    this.el.hint.innerHTML = html ?? TOOL_HINTS[tool];
  }

  // ---------------------------------------------------------------- side panel
  private buildPanel(): void {
    const p = this.div('');
    p.id = 'panel';
    p.classList.add('hidden');
    p.innerHTML = `<div class="panel-head wood"><h2></h2>${canSpeak() ? `<button class="close speak" data-speak="panel" title="${S.speak.button}">${ICONS.sound}</button>` : ''}<button class="close" data-close="1" aria-label="Close">&times;</button></div><div class="panel-body"></div>`;
    this.root.appendChild(p);
    this.el.panel = p;
    this.panelBody = p.querySelector('.panel-body') as HTMLElement;
    (p.querySelector('[data-close]') as HTMLElement).addEventListener('click', () => this.togglePanel(null));
    p.querySelector('[data-speak]')?.addEventListener('click', () => {
      const body = this.panelBody.innerText.slice(0, 700);
      speak(`${PANEL_TITLES[this.panel ?? 'roster']}. ${body}`);
    });
    this.panelBody.addEventListener('click', (e) => this.onPanelClick(e));
    this.panelBody.addEventListener('change', (e) => this.onPanelChange(e));
    this.panelBody.addEventListener('input', (e) => {
      const t = e.target as HTMLInputElement;
      if (t.dataset.act === 'music') this.host.setMusic(Number(t.value) / 100);
      if (t.dataset.act === 'volume') {
        this.host.setVolume(Number(t.value) / 100);
        (this.el.vol as HTMLInputElement).value = t.value;
      }
    });
  }

  togglePanel(id: PanelId | null): void {
    this.panel = id === this.panel ? null : id;
    this.panelChanged = true;
    this.el.panel.classList.toggle('hidden', !this.panel);
    this.palette.classList.add('hidden');
    this.root.querySelectorAll<HTMLButtonElement>('[data-panel]').forEach((b) => b.classList.toggle('active', b.dataset.panel === this.panel));
    if (this.panel) this.renderPanel();
  }

  openPanel(id: PanelId): void {
    if (this.panel !== id) this.togglePanel(id);
    else this.renderPanel();
  }

  get openPanelId(): PanelId | null {
    return this.panel;
  }

  private markDirty(ids: PanelId[]): void {
    if (this.panel && ids.includes(this.panel)) this.dirtyPanel = true;
  }

  renderPanel(): void {
    if (!this.panel) return;
    const ctx = this.host.ctx;
    this.ui.selectedHorse = this.host.selectedHorse();
    (this.el.panel.querySelector('h2') as HTMLElement).innerHTML = `${ICONS[PANEL_ICONS[this.panel]]}<span>${PANEL_TITLES[this.panel]}</span>`;
    this.el.panel.classList.remove('popin');
    void this.el.panel.offsetWidth;
    if (this.panelChanged) this.el.panel.classList.add('popin');
    this.panelChanged = false;
    const scroll = this.panelBody.scrollTop;
    const html: Record<PanelId, () => string> = {
      market: () => renderMarket(ctx),
      roster: () => renderRoster(ctx, this.ui),
      staff: () => renderStaff(ctx),
      shows: () => renderShows(ctx, this.ui),
      breeding: () => renderBreeding(ctx, this.ui),
      facility: () => renderFacility(ctx),
      ledger: () => renderLedger(ctx),
      settings: () => renderSettings(this.host.settings, ctx),
      stickers: () => this.stickerBook(),
    };
    this.panelBody.innerHTML = html[this.panel]();
    this.panelBody.scrollTop = scroll;
    this.dirtyPanel = false;
  }

  private onPanelClick(e: Event): void {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
    const ctx = this.host.ctx;
    if (!t) {
      const card = (e.target as HTMLElement).closest<HTMLElement>('[data-horse]');
      if (card) this.host.selectHorse(Number(card.dataset.horse));
      return;
    }
    if (t.tagName === 'SELECT' || (t as HTMLInputElement).type === 'checkbox' || (t as HTMLInputElement).type === 'range') return;
    const id = Number(t.dataset.id);
    switch (t.dataset.act) {
      case 'buy':
        if (buyHorse(ctx, id)) {
          this.host.blip('cash');
          this.openPanel('roster');
          const nh = ctx.state.horses[ctx.state.horses.length - 1];
          if (nh) this.namePopup(nh.id, false);
          return;
        }
        this.host.blip('error');
        break;
      case 'feed':
        feedHorse(ctx, id);
        break;
      case 'rest':
        restHorse(ctx, id);
        break;
      case 'field':
        pastureHorse(ctx, id);
        break;
      case 'train':
        trainHorse(ctx, id);
        this.host.selectHorse(id);
        break;
      case 'care':
        this.host.openCare(id);
        return;
      case 'dress':
        this.host.openCare(id, 'dress');
        return;
      case 'ride':
        this.togglePanel(null);
        this.host.openRide(id);
        return;
      case 'trick-teach': {
        const h = ctx.state.horses.find((x) => x.id === id);
        if (h) practiseTrick(ctx, h, t.dataset.trick as Trick);
        break;
      }
      case 'trick-show': {
        ctx.bus.emit('trick', { id, trick: t.dataset.trick ?? 'bow' });
        this.host.sfx('nicker');
        ctx.bus.emit('hearts', id);
        this.host.focusHorse(id);
        break;
      }
      case 'textsize':
        this.host.setLook({ textSize: t.dataset.id === 'big' ? 'big' : 'normal' });
        break;
      case 'talent':
        this.togglePanel(null);
        this.host.talentShow(id);
        return;
      case 'rename':
        this.namePopup(id, false);
        return;
      case 'album':
        this.openAlbum(id || 0);
        return;
      case 'readaloud':
        this.host.setReadAloud(!this.host.settings.readAloud);
        break;
      case 'focus':
        this.host.focusHorse(id);
        break;
      case 'sell':
        if (confirm(S.roster.confirmSell)) sellHorse(ctx, id);
        break;
      case 'retire':
        if (confirm(S.roster.confirmRetire)) retireHorse(ctx, id);
        break;
      case 'return':
        returnBoarder(ctx, id);
        break;
      case 'hire':
        if (hireStaff(ctx, id)) this.host.blip('cash');
        break;
      case 'fire':
        fireStaff(ctx, id);
        break;
      case 'enter':
        enterCompetition(ctx, id, this.ui.discipline, this.ui.tier);
        break;
      case 'disc':
        this.ui.discipline = t.dataset.id as Discipline;
        break;
      case 'tier':
        this.ui.tier = t.dataset.id as Tier;
        break;
      case 'showtab':
        this.ui.showTab = t.dataset.id === 'trophies' ? 'trophies' : 'enter';
        break;
      case 'mare':
        this.ui.mare = id;
        break;
      case 'sire':
        this.ui.sire = id;
        break;
      case 'breed':
        if (startBreeding(ctx, this.ui.mare, this.ui.sire)) {
          this.ui.mare = 0;
          this.ui.sire = 0;
          this.host.blip('cash');
        }
        break;
      case 'weather':
        this.host.setWeather(t.dataset.id as WeatherKind | 'auto');
        break;
      case 'quality':
        this.host.setQuality(t.dataset.id === 'performance' ? 'performance' : 'ultra');
        break;
      case 'save':
        this.host.saveNow();
        break;
      case 'guide':
        this.togglePanel(null);
        this.host.restartTutorial();
        return;
      case 'newgame':
        if (confirm(S.settings.confirmNew)) this.host.newGame();
        break;
      default:
        return;
    }
    this.dirtyPanel = true;
  }

  private onPanelChange(e: Event): void {
    const t = e.target as HTMLInputElement;
    if (t.dataset.act === 'readaloud') this.host.setReadAloud(t.checked);
    if (t.dataset.act === 'calm') this.host.setCalm(t.checked);
    if (t.dataset.act === 'bigbuttons') this.host.setLook({ bigButtons: t.checked });
    if (t.dataset.act === 'lefthand') this.host.setLook({ leftHanded: t.checked });
    if (t.dataset.act === 'schedule') toggleSchedule(this.host.ctx, Number(t.dataset.id));
    if (t.dataset.act === 'venue') setVenuePref(this.host.ctx, Number(t.dataset.id), t.value as VenuePref);
    if (t.dataset.act === 'mute') {
      this.host.setMuted(!t.checked);
      this.updateMute();
    }
  }

  // ---------------------------------------------------------------- banners & toasts
  private renderBanners(): void {
    const f = this.host.ctx.state.funds;
    let html = '';
    if (f < 0) html += `<div class="banner danger">${ICONS.sad} ${S.banners.broke}</div>`;
    for (const w of this.warnings.slice(0, 3)) html += `<div class="banner warn">${ICONS.warn} ${esc(w)}</div>`;
    this.el.banners.innerHTML = html;
  }

  private celebrateQueue: { text: string; kind: 'good' | 'money' }[] = [];
  private celebrateBusyUntil = 0;
  private celebrateTimer = 0;

  /** Is a celebration (sticker pop, cheerful toast, confetti) happening right now? */
  private get celebrating(): boolean {
    return performance.now() < this.celebrateBusyUntil || !!this.root.querySelector('.sticker-pop');
  }

  /** Happy news shows one at a time, a moment apart, never on top of a sticker pop. */
  private pumpCelebrations(): void {
    clearTimeout(this.celebrateTimer);
    if (!this.celebrateQueue.length) return;
    if (this.celebrating) {
      this.celebrateTimer = window.setTimeout(() => this.pumpCelebrations(), 600);
      return;
    }
    const next = this.celebrateQueue.shift()!;
    this.celebrateBusyUntil = performance.now() + 1800;
    this.showToast(next.text, next.kind);
    if (this.celebrateQueue.length) this.celebrateTimer = window.setTimeout(() => this.pumpCelebrations(), 1900);
  }

  toast(text: string, kind: 'info' | 'good' | 'bad' | 'money' = 'info'): void {
    if (kind === 'good' || kind === 'money') {
      this.celebrateQueue.push({ text, kind });
      if (this.celebrateQueue.length > 4) this.celebrateQueue.shift();
      this.pumpCelebrations();
      return;
    }
    this.showToast(text, kind);
  }

  private showToast(text: string, kind: 'info' | 'good' | 'bad' | 'money'): void {
    const t = this.div(`toast ${kind}`);
    t.textContent = text;
    if (canSpeak()) {
      const b = document.createElement('button');
      b.className = 'toast-speak';
      b.innerHTML = ICONS.sound;
      b.title = S.speak.button;
      b.addEventListener('click', () => speak(text));
      t.appendChild(b);
    }
    this.el.toasts.prepend(t);
    while (this.el.toasts.children.length > 5) this.el.toasts.lastElementChild!.remove();
    setTimeout(() => t.classList.add('out'), 4200);
    setTimeout(() => t.remove(), 4800);
  }

  // ---------------------------------------------------------------- daily jobs card
  private jobsEl!: HTMLElement;
  private jobsSig = '';

  private buildJobs(): void {
    const el = this.div('jobs-card');
    if (window.innerWidth < 600) el.classList.add('folded');
    el.innerHTML = `<button class="jobs-head" aria-expanded="${!el.classList.contains('folded')}">${ICONS.star}<b>${S.dailyJobs.title}</b><span class="jobs-count"></span></button><ul class="jobs-list"></ul>`;
    el.querySelector('.jobs-head')!.addEventListener('click', () => {
      el.classList.toggle('folded');
      el.querySelector('.jobs-head')!.setAttribute('aria-expanded', String(!el.classList.contains('folded')));
    });
    this.root.appendChild(el);
    this.jobsEl = el;
  }

  /** Refresh the jobs card; `fresh` are ids just finished (they get a cheerful tick). */
  updateJobs(fresh: string[] = []): void {
    const ctx = this.host.ctx;
    const jobs = ctx.state.jobs;
    if (!this.jobsEl || !jobs) return;
    const rows = jobs.list.map((j) => {
      const def = JOBS.find((d) => d.id === j.id);
      const p = jobProgress(ctx, j.id);
      return { j, def, p };
    });
    const sig = rows.map((r) => `${r.j.id}${r.j.done ? 1 : 0}${r.p.have}/${r.p.need}`).join('|');
    if (sig === this.jobsSig && !fresh.length) return;
    this.jobsSig = sig;
    const doneN = jobs.list.filter((j) => j.done).length;
    (this.jobsEl.querySelector('.jobs-count') as HTMLElement).textContent = `${doneN}/${jobs.list.length}`;
    this.jobsEl.classList.toggle('all-done', doneN === jobs.list.length);
    this.jobsEl.querySelector('.jobs-list')!.innerHTML = rows
      .map(
        ({ j, def, p }) =>
          `<li class="${j.done ? 'done' : ''} ${fresh.includes(j.id) ? 'just' : ''}"><span class="jb-ico">${ICONS[def?.icon ?? 'star'] ?? ICONS.star}</span><span class="jb-text">${S.dailyJobs.text[j.id](p.need)}</span><span class="jb-prog">${j.done ? S.dailyJobs.reward(JOB_REWARD) : `${p.have}/${p.need}`}</span><span class="jb-tick" aria-label="${j.done ? 'done' : 'not done yet'}">${j.done ? '✓' : ''}</span></li>`,
      )
      .join('');
    if (fresh.length) {
      this.sparkleAt(this.jobsEl);
      // a folded (phone) card peeks open for a moment so the new tick can be seen and matches the voice
      if (this.jobsEl.classList.contains('folded')) {
        this.jobsEl.classList.remove('folded');
        clearTimeout(this.jobsPeekTimer);
        this.jobsPeekTimer = window.setTimeout(() => this.jobsEl?.classList.add('folded'), 4500);
      }
      if (this.host.settings.readAloud && this.jobsEl.getClientRects().length) speak(fresh.map((id) => `${S.dailyJobs.text[id](jobProgress(ctx, id).need)}. ${S.dailyJobs.reward(JOB_REWARD)}`).join('. '));
    }
  }

  private jobsPeekTimer = 0;
  /** horse the Next hint is about (My Horses opens at its card) */
  private nextHorse = 0;
  private stickerMod: typeof import('./stickerBook') | null = null;

  /** Photo album (full screen, from the Stickers screen or after a postcard). */
  openAlbum(start = 0): void {
    void import('./stickerBook').then((m) => {
      this.stickerMod = m;
      m.openAlbum({ ctx: this.host.ctx, root: this.root, sfx: (n) => this.host.sfx(n), blip: () => this.host.blip('click') }, start);
    });
  }

  /** The sticker book lives in its own chunk; the first open shows a moment of "loading". */
  private stickerBook(): string {
    if (this.stickerMod) return this.stickerMod.renderStickers(this.host.ctx);
    void import('./stickerBook').then((m) => {
      this.stickerMod = m;
      if (this.panel === 'stickers') this.renderPanel();
    });
    return `<div class="empty">${ICONS.star}<br/>${S.loading.tips[0]}</div>`;
  }

  /** Esc: skip the show, press the main button of the top card, or close the open panel. */
  private onEscape(e: KeyboardEvent): void {
    if (e.key !== 'Escape' || this.root.classList.contains('caring')) return;
    const skip = this.root.querySelector<HTMLElement>('.show-skip');
    if (skip) {
      skip.click();
      return;
    }
    const wraps = this.root.querySelectorAll<HTMLElement>('.modal-wrap');
    const top = wraps[wraps.length - 1];
    if (top) {
      (top.querySelector<HTMLElement>('[data-act="guide-skip"]') ?? top.querySelector<HTMLElement>('.foot .btn:last-child'))?.click();
      return;
    }
    if (this.panel) {
      const from = this.panel;
      this.togglePanel(null);
      this.root.querySelector<HTMLElement>(`[data-panel="${from}"]`)?.focus({ preventScroll: true });
      return;
    }
    this.palette.classList.add('hidden');
  }

  // ---------------------------------------------------------------- modals
  modal(title: string, body: string, buttons: { label: string; cls?: string; onClick?: () => void }[]): HTMLElement {
    const wrap = this.div('modal-wrap');
    wrap.innerHTML = `<div class="modal"><div class="panel-head wood"><h2>${esc(title)}</h2></div><div class="content">${body}<div class="foot"></div></div></div>`;
    const foot = wrap.querySelector('.foot') as HTMLElement;
    for (const b of buttons) {
      const btn = document.createElement('button');
      btn.className = `btn ${b.cls ?? ''}`;
      btn.textContent = b.label;
      btn.addEventListener('click', () => {
        wrap.remove();
        b.onClick?.();
      });
      foot.appendChild(btn);
    }
    this.root.appendChild(wrap);
    wrap.setAttribute('role', 'dialog');
    // keyboard players land on the main button
    setTimeout(() => (foot.lastElementChild as HTMLElement | null)?.focus({ preventScroll: true }), 60);
    return wrap;
  }

  showWelcome(onClose: () => void, little = false): void {
    this.showGuide(onClose, little ? S.guide.little : S.guide.steps);
  }

  /** Short, skippable picture guide (build a barn, make a path, buy a horse, train, win a show). */
  showGuide(onClose: () => void, steps: { title: string; text: string; pic: string }[] = S.guide.steps): void {
    const G = { ...S.guide, steps };
    let step = 0;
    const wrap = this.div('modal-wrap guide');
    const render = (): void => {
      const st = G.steps[step];
      const last = step === G.steps.length - 1;
      wrap.innerHTML = `<div class="modal guide-card pop">
        <div class="guide-pic-wrap">${GUIDE_PICS[st.pic]}</div>
        <div class="guide-step">${G.steps.map((_, i) => `<i class="${i === step ? 'on' : i < step ? 'done' : ''}"></i>`).join('')}</div>
        <h2>${step + 1}. ${st.title}</h2><p>${st.text}</p>${canSpeak() ? `<button class="btn small speak-btn" data-act="guide-speak">${ICONS.sound}${S.speak.button}</button>` : ''}
        <div class="foot"><button class="btn" data-act="guide-skip">${G.skip}</button><button class="btn primary big" data-act="guide-next">${last ? G.done : G.next}</button></div>
      </div>`;
    };
    const say = (): void => {
      if (this.host.settings.readAloud) speak(`${G.steps[step].title}. ${G.steps[step].text}`);
    };
    render();
    say();
    wrap.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
      if (!b) return;
      if (b.dataset.act === 'guide-speak') {
        speak(`${G.steps[step].title}. ${G.steps[step].text}`);
        return;
      }
      if (b.dataset.act === 'guide-next' && step < G.steps.length - 1) {
        step++;
        render();
        say();
        return;
      }
      wrap.remove();
      onClose();
    });
    this.root.appendChild(wrap);
  }

  private showCompetition(r: CompetitionResult): void {
    const rows = r.field
      .map(
        (f, i) =>
          `<tr class="${f.mine ? 'mine' : ''}"><td>${i < 3 ? `<span class="rosette r${i + 1}">${i + 1}</span>` : ordinal(i + 1)}</td><td>${esc(f.name)}</td><td style="text-align:right">${f.score.toFixed(1)}</td></tr>`,
      )
      .join('');
    const win = r.placing <= 3;
    const head = win
      ? `<p class="big-text">${S.shows.resultWin(esc(r.horseName), ordinal(r.placing), fmtMoney(r.prize))}</p>`
      : `<p class="big-text">${S.shows.resultLose(esc(r.horseName), ordinal(r.placing))}</p>`;
    this.host.blip(win ? 'cash' : 'click');
    if (win && !this.quietResult) {
      this.host.sfx('cheer');
      setTimeout(() => this.host.sfx('fanfare'), 300);
    }
    const dressed = r.bestDressed
      ? `<div class="best-dressed">${ICONS.bow}<div><b>${S.show.bestDressed}</b><br/>${S.show.bestDressedLine(esc(r.horseName), fmtMoney(r.bestDressedPrize ?? 0))}</div></div>`
      : '';
    this.modal(`${r.tier}: ${r.discipline}`, `${win ? `<div class="result-cup">${ICONS.trophy}</div>` : ''}${head}${dressed}<table class="placings">${rows}</table>`, [{ label: S.shows.back, cls: 'primary big' }]);
    if (win || r.bestDressed) this.confetti();
    if (r.bestDressed && !win) this.host.sfx('star');
    this.quietResult = false;
    this.markDirty(['shows', 'roster']);
  }

  private showGameOver(): void {
    const st = this.host.ctx.state;
    const G = S.gameOver;
    this.modal(
      G.title,
      `<div class="result-cup">${ICONS.sad}</div><p class="big-text">${G.body}</p>
       <p class="panel-note">${G.stats(Math.floor(st.minutes / 1440) + 1, st.horses.length, st.trophies.length)}</p>`,
      [{ label: G.again, cls: 'primary big', onClick: () => this.host.newGame() }],
    );
  }

  // ---------------------------------------------------------------- juice
  /** Money counter rolls to the new value. */
  private rollMoney(from: number, to: number): void {
    const el = this.el.funds;
    const id = ++this.moneyAnim;
    const t0 = performance.now();
    const dur = Math.min(700, 200 + Math.abs(to - from) / 40);
    el.classList.remove('bump-up', 'bump-down');
    void el.offsetWidth;
    if (to !== from) el.classList.add(to > from ? 'bump-up' : 'bump-down');
    const tick = (): void => {
      if (id !== this.moneyAnim) return;
      const k = Math.min(1, (performance.now() - t0) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      el.textContent = fmtMoney(from + (to - from) * e);
      if (k < 1) requestAnimationFrame(tick);
    };
    tick();
  }

  private tag: HTMLElement | null = null;
  /** Floating name tag (hover). Pass null to hide. */
  nameTag(html: string | null, x = 0, y = 0): void {
    if (!html) {
      this.tag?.classList.add('hidden');
      return;
    }
    if (!this.tag) {
      this.tag = this.div('name-tag hidden');
      this.root.appendChild(this.tag);
    }
    if (this.tag.innerHTML !== html) this.tag.innerHTML = html;
    this.tag.classList.remove('hidden');
    this.tag.style.left = `${x}px`;
    this.tag.style.top = `${y}px`;
  }

  /** Cute naming popup (buying a horse, a new foal, or renaming from the horse card). */
  namePopup(id: number, foal: boolean): void {
    const ctx = this.host.ctx;
    const h = ctx.state.horses.find((x) => x.id === id);
    if (!h) return;
    const N = S.naming;
    const wrap = this.div('modal-wrap');
    wrap.innerHTML = `<div class="modal name-card"><div class="panel-head wood"><h2>${ICONS.horse}<span>${foal ? N.foalTitle : N.title}</span></h2></div>
      <div class="content"><p class="big-text">${N.text}</p>
      <div class="name-row"><input class="name-input" maxlength="22" value="${esc(h.name)}" aria-label="${N.title}"/>
      <button class="btn gold big" data-n="dice">${DICE}${N.dice}</button></div>
      <div class="foot"><button class="btn primary big" data-n="ok">${ICONS.heart}${N.ok}</button></div></div></div>`;
    this.root.appendChild(wrap);
    const input = wrap.querySelector('.name-input') as HTMLInputElement;
    setTimeout(() => input.select(), 50);
    if (this.host.settings.readAloud) speak(`${foal ? N.foalTitle : N.title} ${N.text}`);
    const finish = (): void => {
      renameHorse(ctx, id, input.value);
      wrap.remove();
      this.host.blip('cash');
      this.markDirty(['roster', 'breeding']);
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' || e.key === 'Escape') finish();
    });
    wrap.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-n]');
      if (!b) return;
      if (b.dataset.n === 'dice') {
        const taken = new Set(ctx.state.horses.map((x) => x.name));
        const free = N.names.filter((n) => !taken.has(n));
        input.value = (free.length ? free : N.names)[Math.floor(Math.random() * (free.length || N.names.length))];
        input.classList.remove('wiggle');
        void input.offsetWidth;
        input.classList.add('wiggle');
        this.host.blip('click');
      } else finish();
    });
  }

  /** "New sticker!" pop with confetti (doesn't block play). */
  private stickerQueue: string[] = [];
  private stickerShowing = false;
  private stickerTimer = 0;
  private stickerWaits = 0;

  /** New stickers pop one at a time, and wait until no card, show or care screen is in the way. */
  stickerPop(id: string): void {
    if (!STICKERS.some((s) => s.id === id)) return;
    this.stickerQueue.push(id);
    this.markDirty(['stickers']);
    this.pumpStickers();
  }

  private pumpStickers(): void {
    if (this.stickerShowing || !this.stickerQueue.length) return;
    const busy = this.root.querySelector('.modal-wrap') || this.root.classList.contains('showing') || this.root.classList.contains('caring') || performance.now() < this.celebrateBusyUntil;
    if (busy) {
      clearTimeout(this.stickerTimer);
      this.stickerTimer = window.setTimeout(() => this.pumpStickers(), 700);
      return;
    }
    const id = this.stickerQueue.shift();
    const def = STICKERS.find((s) => s.id === id);
    if (!def) return this.pumpStickers();
    this.stickerShowing = true;
    const el = this.div('sticker-pop');
    el.innerHTML = `<div class="sticker big" style="--bg:${def.bg}">${ICONS[def.icon] ?? ICONS.star}</div><div><span class="lbl">${S.stickers.newOne}</span><b>${def.name}</b><span class="meta">${def.how}</span></div>`;
    this.root.appendChild(el);
    // never cover Biscuit's pointing arrow or bubble: try the lower slot, otherwise wait a moment
    if (this.overlapsHelper(el)) {
      el.classList.add('alt');
      if (this.overlapsHelper(el) && this.stickerWaits++ > 6) {
        // waited long enough: show it and tuck the arrow away for these few seconds
        this.root.classList.add('pop-quiet');
        setTimeout(() => this.root.classList.remove('pop-quiet'), 4400);
      } else if (this.overlapsHelper(el)) {
        el.remove();
        this.stickerQueue.unshift(def.id);
        this.stickerShowing = false;
        clearTimeout(this.stickerTimer);
        this.stickerTimer = window.setTimeout(() => this.pumpStickers(), 900);
        return;
      }
    }
    this.stickerWaits = 0;
    this.celebrateBusyUntil = performance.now() + 4400;
    this.confetti();
    this.host.sfx('star');
    if (this.host.settings.readAloud && getComputedStyle(el).display !== 'none') speak(`${S.stickers.newOne} ${def.name}!`);
    let hiddenByCard = false;
    setTimeout(() => {
      hiddenByCard = getComputedStyle(el).display === 'none';
      el.classList.add('out');
    }, 3800);
    setTimeout(() => {
      el.remove();
      this.stickerShowing = false;
      // a card covered it: show it again once the card is closed
      if (hiddenByCard) this.stickerQueue.unshift(def.id);
      this.pumpStickers();
    }, 4400);
  }

  /** Does this element overlap the tutorial helper (arrow or speech bubble)? */
  private overlapsHelper(el: HTMLElement): boolean {
    const r = el.getBoundingClientRect();
    for (const sel of ['.biscuit-arrow', '.biscuit-bubble']) {
      const h = this.root.querySelector<HTMLElement>(sel);
      if (!h || h.offsetParent === null || getComputedStyle(h).display === 'none') continue;
      const q = h.getBoundingClientRect();
      if (r.left < q.right + 6 && r.right > q.left - 6 && r.top < q.bottom + 6 && r.bottom > q.top - 6) return true;
    }
    return false;
  }

  /** A little "Paint" button that pops up where a building was tapped. */
  paintChip(id: number, x: number, y: number): void {
    this.root.querySelector('.paint-chip')?.remove();
    const el = this.div('paint-chip');
    el.innerHTML = `<button class="btn gold">${ICONS.paint}${S.paint.button}</button>`;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    this.root.appendChild(el);
    el.querySelector('button')!.addEventListener('click', () => {
      el.remove();
      this.paintCard(id);
    });
    setTimeout(() => el.remove(), 4000);
  }

  /** Paint card: 8 wall colours and 8 roof colours, applied straight away. */
  paintCard(id: number): void {
    const ctx = this.host.ctx;
    const s = ctx.state.structures.find((x) => x.id === id);
    if (!s) return;
    const P = S.paint;
    const row = (part: 'wall' | 'roof', cols: string[]): string =>
      `<div class="paint-row"><b>${part === 'wall' ? P.walls : P.roof}</b><div class="swatches">${cols.map((c) => `<button class="wr-swatch ${s.paint?.[part] === c ? 'on' : ''}" data-part="${part}" data-col="${c}" style="--c:${c}" aria-label="${part} ${c}"></button>`).join('')}<button class="btn small" data-part="${part}" data-col="">${P.reset}</button></div></div>`;
    const w = this.modal(P.title(DEFS[s.kind].name), `${row('wall', WALL_COLOURS)}${s.kind === 'goatpen' ? '' : ''}${row('roof', ROOF_COLOURS)}`, [{ label: P.done, cls: 'primary big' }]);
    w.classList.add('paint');
    w.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-part]');
      if (!b) return;
      const part = b.dataset.part as 'wall' | 'roof';
      s.paint = { ...(s.paint ?? {}), [part]: b.dataset.col || null };
      ctx.bus.emit('paintChanged', s.id);
      w.querySelectorAll<HTMLElement>(`[data-part="${part}"].wr-swatch`).forEach((x) => x.classList.toggle('on', x.dataset.col === b.dataset.col));
      this.host.sfx('star');
      bump(ctx, 'paints');
    });
  }

  /** Result card after a Talent show. */
  talentResult(name: string, tricks: string, money: string): void {
    const T = S.tricks;
    this.modal(T.talentTitle, `<div class="result-cup">${ICONS.medal ?? ICONS.trophy}</div><p class="big-text">${T.talentResult(esc(name), tricks, money)}</p>`, [{ label: S.shows.back, cls: 'primary big' }]);
    this.confetti();
    this.host.sfx('cheer');
    if (this.host.settings.readAloud) speak(T.talentResult(name, tricks, money));
  }

  /** A cosy letter from Grandma Rose with one small goal and the gift for doing it. */
  letterCard(id: string, gift: { money?: number; decor?: number }, onClose: () => void): void {
    const G = S.grandma;
    const L = G.letters[id];
    this.togglePanel(null);
    const giftText = [gift.money ? fmtMoney(gift.money) : '', gift.decor ? G.giftDecor(gift.decor) : ''].filter(Boolean).join(' + ');
    const final = id === 'stars';
    const body = `<div class="letter-paper"><div class="letter-ico">${ICONS.letter}</div><p class="letter-text">${L.text}</p>
      <div class="letter-goal"><b>${final ? '' : G.goal}</b> ${L.goal}</div>
      ${final ? '' : `<div class="letter-gift">${ICONS.heart}<span>${G.gift} <b>${giftText}</b></span></div>`}
      <p class="letter-sign">${G.sign}</p></div>
      ${canSpeak() ? `<button class="btn small speak-btn" data-letter="speak">${ICONS.sound}${S.speak.button}</button>` : ''}`;
    const w = this.modal(G.from, body, [{ label: G.ok, cls: 'primary big', onClick: onClose }]);
    w.classList.add('letter');
    const text = `${L.text} ${final ? '' : `${G.goal} ${L.goal}.`} ${G.sign}`;
    w.querySelector('[data-letter]')?.addEventListener('click', () => speak(text));
    if (this.host.settings.readAloud) speak(text);
    this.host.sfx('star');
  }

  /** Gentle bedtime summary. */
  storyCard(title: string, lines: string[], tomorrow: string, onClose: () => void): void {
    const T = S.story;
    this.togglePanel(null);
    // "Farm Day" at a glance: big friendly numbers with little pictures
    const t = this.host.ctx.state.today ?? {};
    const tiles: [string, number | string, string][] = [
      ['egg', t.eggs ?? 0, T.tiles.eggs],
      ['ride', t.rides ?? 0, T.tiles.rides],
      ['staff', t.lessons ?? 0, T.tiles.lessons],
      ['trophy', t.shows ?? 0, T.tiles.shows],
      ['sparkle', t.trickPractice ?? 0, T.tiles.tricks],
      ['coin', fmtMoney(t.earned ?? 0), T.tiles.money],
    ];
    const grid = `<div class="farm-day"><b class="fd-title">${T.farmDay}</b><div class="fd-grid">${tiles
      .map(([ic, n, label]) => `<div class="fd-tile ${n === 0 ? 'zero' : ''}">${ICONS[ic] ?? ICONS.star}<b>${n}</b><span>${label}</span></div>`)
      .join('')}</div></div>`;
    const body = `<div class="story-moon">${ICONS.moon}</div>${grid}<p class="big-text"><b>${T.intro}</b></p><ul class="story-list">${lines.map((l) => `<li>${ICONS.star}<span>${l}</span></li>`).join('')}</ul>
      <p class="story-tomorrow"><b>${T.tomorrow}</b> ${tomorrow}</p>${canSpeak() ? `<button class="btn small speak-btn" data-story="speak">${ICONS.sound}${S.speak.button}</button>` : ''}`;
    const w = this.modal(title, body, [{ label: T.night, cls: 'primary big', onClick: onClose }]);
    w.classList.add('story');
    const text = `${title}. ${T.intro} ${lines.join(' ')} ${T.tomorrow} ${tomorrow}`;
    w.querySelector('[data-story]')?.addEventListener('click', () => speak(text));
    if (this.host.settings.readAloud) speak(text);
  }

  /** Speech bubble at a screen position (pets). */
  bubble(text: string, x: number, y: number): void {
    const b = this.div('pet-bubble');
    b.textContent = text;
    b.style.left = `${x}px`;
    b.style.top = `${y}px`;
    this.root.appendChild(b);
    setTimeout(() => b.remove(), 2100);
  }

  /** Little burst of sparkles over an element (stars going up). */
  sparkleAt(el: HTMLElement): void {
    const r = el.getBoundingClientRect();
    for (let i = 0; i < 10; i++) {
      const s = this.div('spark');
      s.innerHTML = ICONS.sparkle;
      s.style.left = `${r.left + r.width / 2}px`;
      s.style.top = `${r.top + r.height / 2}px`;
      s.style.setProperty('--dx', `${(Math.random() - 0.5) * 160}px`);
      s.style.setProperty('--dy', `${-20 - Math.random() * 90}px`);
      s.style.animationDelay = `${Math.random() * 0.15}s`;
      this.root.appendChild(s);
      setTimeout(() => s.remove(), 1300);
    }
  }

  /** Confetti shower for show wins. */
  private confettiAt = -1e9;

  confetti(): void {
    // one confetti shower at a time (several happy things at once share it)
    const now = performance.now();
    if (now - this.confettiAt < 3500) return;
    this.confettiAt = now;
    const cols = ['#ff5c8a', '#ffc53d', '#42a5f5', '#8bd46a', '#b388ff', '#ff8a3d'];
    const calm = !!this.host.settings.calmMotion;
    // reduce motion: no confetti burst at all (the sticker / toast still says well done)
    if (calm) return;
    for (let i = 0; i < 90; i++) {
      const c = this.div('confetti');
      c.style.left = `${Math.random() * 100}vw`;
      c.style.background = cols[i % cols.length];
      c.style.animationDuration = `${1.8 + Math.random() * 1.6}s`;
      c.style.animationDelay = `${Math.random() * 0.6}s`;
      c.style.setProperty('--rot', calm ? '0deg' : `${Math.random() * 720 - 360}deg`);
      c.style.setProperty('--drift', calm ? '0px' : `${(Math.random() - 0.5) * 120}px`);
      this.root.appendChild(c);
      setTimeout(() => c.remove(), 4200);
    }
  }

  // ---------------------------------------------------------------- per-frame
  update(dt: number, nightFactor: number): void {
    const st = this.host.ctx.state;
    const clock = formatClock(st.minutes);
    if (clock !== this.lastClock) {
      this.lastClock = clock;
      this.el.time.textContent = clock;
      this.el.date.textContent = `${formatDate(st.minutes).replace(' · ', ' ')} · ${S.seasons.name[seasonOf(st.minutes)]}`;
      const h = hourOf(st.minutes);
      this.el.sky.innerHTML = nightFactor > 0.5 || h < 5.5 || h > 20.5 ? ICONS.moon : ICONS.sun;
      this.updateRating();
    }
    this.refreshTimer -= dt;
    if (this.refreshTimer <= 0) {
      this.refreshTimer = 0.3;
      const stalls = st.structures.filter((s) => s.kind === 'stable').length * 4 + st.structures.filter((s) => s.kind === 'breeding').length * 2;
      this.el.horses.textContent = `${st.horses.length}/${stalls}`;
      const ns = nextStep(this.host.ctx, this.warnings);
      this.nextHorse = ns.horse ?? 0;
      const html = `${ICONS[ns.icon] ?? ''}<span><b>${S.next.title}</b> ${ns.text}</span>`;
      if (html !== this.lastGoal) {
        this.lastGoal = html;
        this.el.goal.innerHTML = html + (canSpeak() ? `<button class="goal-speak" title="${S.speak.button}">${ICONS.sound}</button>` : '');
        this.el.goal.querySelector('.goal-speak')?.addEventListener('click', () => speak(`${S.next.title} ${ns.text}`));
        // only read the hint out when it can be seen (not during care games, shows or Biscuit's tips)
        if (this.host.settings.readAloud && this.lastGoal !== '' && this.el.goal.getClientRects().length) speak(`${S.next.title} ${ns.text}`);
        this.el.goal.classList.remove('pop');
        void this.el.goal.offsetWidth;
        this.el.goal.classList.add('pop');
        this.goalUntil = performance.now() + 8000;
      }
      // the hint only shows when it is new, or when the player seems stuck (idle a while); then it fades
      const now = performance.now();
      const idle = now - this.lastActivity > 30_000;
      // once per quiet spell: a gentle reminder for 8 s, then it fades again
      if (idle && !this.idleHinted) {
        this.idleHinted = true;
        this.goalUntil = now + 8000;
      }
      this.el.goal.classList.toggle('goal-hidden', now > this.goalUntil);
      if (this.panel === 'roster' && !this.dirtyPanel) refreshRoster(this.panelBody, this.host.ctx);
      if (this.panel === 'staff' && !this.dirtyPanel) refreshStaff(this.panelBody, this.host.ctx);
    }
    if (this.dirtyPanel) this.renderPanel();
  }
}

const DICE = `<svg class="ico" width="26" height="26" viewBox="0 0 32 32" stroke="#4a2f1d" stroke-width="1.8" stroke-linejoin="round"><rect x="5" y="5" width="22" height="22" rx="5" fill="#fff"/><g fill="#4a2f1d" stroke="none"><circle cx="11" cy="11" r="2.2"/><circle cx="21" cy="11" r="2.2"/><circle cx="16" cy="16" r="2.2"/><circle cx="11" cy="21" r="2.2"/><circle cx="21" cy="21" r="2.2"/></g></svg>`;
