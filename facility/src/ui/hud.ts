import { PATH_COST } from '../core/constants';
import type { Ctx } from '../core/context';
import type { CompetitionResult } from '../core/events';
import {
  buyHorse,
  feedHorse,
  fireStaff,
  fmtMoney,
  hireStaff,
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
import { BUILD_ORDER, DEFS } from '../structures/defs';
import { WEATHER_LABEL } from '../weather/weather';
import { CREST, esc, ICONS } from './icons';
import {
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
  newGame(): void;
  focusHorse(id: number): void;
  selectHorse(id: number): void;
  selectedHorse(): number;
  cycleWeather(): void;
  setWeather(k: WeatherKind | 'auto'): void;
  blip(kind: 'build' | 'cash' | 'error' | 'click'): void;
}

const BUILD_HINT = (k: StructureKind): string =>
  `<b>Click</b> to build ${DEFS[k].name} · <b>R</b> rotate · the brass marker is the entrance: connect it to a path`;

const TOOL_HINTS: Record<ToolId, string> = {
  select: '<b>Drag</b> to pan · <b>Wheel</b> zoom · <b>Q/E</b> rotate · click a horse to select it',
  path: '<b>Click &amp; drag</b> to lay dirt paths · paths auto-connect · link building entrances',
  demolish: '<b>Click</b> a building or <b>drag</b> over paths to demolish · 50% refund',
  stable: BUILD_HINT('stable'),
  arena: BUILD_HINT('arena'),
  feedbarn: BUILD_HINT('feedbarn'),
  washbay: BUILD_HINT('washbay'),
  jumping: BUILD_HINT('jumping'),
  dressage: BUILD_HINT('dressage'),
  breeding: BUILD_HINT('breeding'),
};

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
  private refreshTimer = 0;
  private dirtyPanel = false;
  private warnings: string[] = [];
  private tool: ToolId = 'select';
  readonly ui: UIState = { selectedHorse: 0, discipline: 'jumping', tier: 'local', showTab: 'enter', mare: 0, sire: 0 };

  constructor(container: HTMLElement, private host: UIHost) {
    this.root = document.createElement('div');
    this.root.className = 'ui-layer';
    container.appendChild(this.root);
    this.buildTopBar();
    this.buildToolbar();
    this.buildPanel();
    const banners = this.div('banners');
    banners.id = 'banners';
    const toasts = this.div('toasts');
    toasts.id = 'toasts';
    const hint = this.div('hint');
    hint.id = 'hint';
    this.root.append(banners, toasts, hint);
    this.el.banners = banners;
    this.el.toasts = toasts;
    this.el.hint = hint;

    const bus = host.ctx.bus;
    bus.on('toast', (t) => this.toast(t.text, t.kind));
    bus.on('funds', () => this.updateFunds());
    bus.on('connectivity', (w) => {
      this.warnings = w;
      this.renderBanners();
    });
    bus.on('horsesChanged', () => this.markDirty(['roster', 'market', 'shows', 'breeding', 'facility']));
    bus.on('marketChanged', () => this.markDirty(['market']));
    bus.on('staffChanged', () => this.markDirty(['staff', 'facility']));
    bus.on('horseUpdated', () => this.markDirty(['shows', 'breeding']));
    bus.on('structuresChanged', () => {
      this.markDirty(['market', 'ledger', 'breeding', 'facility']);
      this.renderPalette();
    });
    bus.on('log', () => this.markDirty(['ledger']));
    bus.on('newDay', () => this.markDirty(['shows', 'ledger', 'market', 'staff', 'breeding', 'facility']));
    bus.on('competition', (r) => this.showCompetition(r));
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
    bar.innerHTML = `
      <div class="crest">${CREST}<div><div class="title">Meadowbrook Equestrian</div><div class="sub">Training Facility</div></div></div>
      <div class="stat-chip" title="Funds"><span style="color:var(--brass-2)">${ICONS.coin}</span><div><span class="lbl">Funds</span><span class="val" data-k="funds">$0</span></div></div>
      <button class="stat-chip chip-btn" data-k="ratingchip" title="Facility rating"><span style="color:var(--brass-2)">${ICONS.star}</span><div><span class="lbl">Facility</span><span class="val" data-k="rating"></span></div></button>
      <div class="stat-chip" title="Horses / stalls"><span style="color:var(--brass-2)">${ICONS.horse}</span><div><span class="lbl">Horses</span><span class="val" data-k="horses">0/0</span></div></div>
      <div class="spacer"></div>
      <button class="stat-chip chip-btn" data-k="weather" title="Weather: click to change (Clear, Overcast, Rain, Auto)"><span style="color:var(--brass-2)" data-k="wicon">${ICONS.sun}</span><div><span class="lbl">Weather</span><span class="val small" data-k="wlabel">Clear</span></div></button>
      <div class="stat-chip clock"><span style="color:var(--brass-2)" data-k="sky">${ICONS.sun}</span><div><span class="lbl" data-k="date">Mon · Day 1</span><span class="val" data-k="time">07:00</span></div></div>
      <div class="btn-group" role="group" aria-label="Game speed">
        <button class="tb-btn" data-speed="0" title="Pause (Space)">${ICONS.pause}</button>
        <button class="tb-btn" data-speed="1" title="Normal speed (1)">1x</button>
        <button class="tb-btn" data-speed="3" title="Fast (2)">3x</button>
      </div>
      <div class="btn-group">
        <button class="tb-btn" data-k="mute" title="Mute / unmute">${ICONS.sound}</button>
        <input class="vol" type="range" min="0" max="100" data-k="vol" title="Volume"/>
        <button class="tb-btn" data-k="save" title="Save game">${ICONS.save}</button>
        <button class="tb-btn" data-k="settings" title="Settings">${ICONS.gear}</button>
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
    this.el.settings.addEventListener('click', () => this.togglePanel('settings'));
    this.el.ratingchip.addEventListener('click', () => this.togglePanel('facility'));
    this.el.weather.addEventListener('click', () => {
      this.host.blip('click');
      this.host.cycleWeather();
    });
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
    this.el.wlabel.textContent = `${WEATHER_LABEL[w.kind]}${w.auto ? ' · auto' : ''}`;
  }

  private updateFunds(): void {
    const f = this.host.ctx.state.funds;
    if (f === this.lastFunds) return;
    this.lastFunds = f;
    this.el.funds.textContent = fmtMoney(f);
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
    this.el.rating.innerHTML = `${r.toFixed(1)} ${starsHtml(r)}`;
    const b = computeRating(this.host.ctx);
    const pc = (v: number): string => `${Math.round(v * 100)}%`;
    this.el.ratingchip.title = `Facility rating ${r.toFixed(2)} stars\nCleanliness ${pc(b.cleanliness)} · Care ${pc(b.care)} · Competition ${pc(b.wins)} · Staff ${pc(b.staff)} · Amenities ${pc(b.facilities)}\nClick for the full breakdown.`;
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
    bar.innerHTML = [
      tool('select', ICONS.select, 'Select', 'Pan & inspect', 'Esc'),
      '<div class="tool-sep"></div>',
      `<button class="tool" data-k="build" title="Build structures">${ICONS.build}<span class="name">Build</span><span class="cost">7 structures</span></button>`,
      tool('path', ICONS.path, 'Dirt Path', `${fmtMoney(PATH_COST)}/tile`, 'P'),
      tool('demolish', ICONS.demolish, 'Demolish', '50% refund', 'X'),
      '<div class="tool-sep"></div>',
      mgmt('market', ICONS.horse, 'Buy Horse', 'Sales yard'),
      mgmt('roster', ICONS.roster, 'Roster', 'Care & train'),
      mgmt('staff', ICONS.staff, 'Staff', 'Hire & fire'),
      mgmt('shows', ICONS.trophy, 'Shows', 'Weekends'),
      mgmt('breeding', ICONS.breeding, 'Breeding', 'Foals'),
      mgmt('ledger', ICONS.ledger, 'Ledger', 'Finances'),
    ].join('');
    this.root.appendChild(bar);
    bar.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) =>
      b.addEventListener('click', () => {
        this.host.blip('click');
        this.palette.classList.add('hidden');
        this.host.setTool(b.dataset.tool as ToolId);
      }),
    );
    bar.querySelectorAll<HTMLButtonElement>('[data-panel]').forEach((b) =>
      b.addEventListener('click', () => {
        this.host.blip('click');
        this.togglePanel(b.dataset.panel as PanelId);
      }),
    );
    this.el.build = bar.querySelector('[data-k="build"]') as HTMLElement;
    this.el.build.addEventListener('click', () => {
      this.host.blip('click');
      this.renderPalette();
      this.palette.classList.toggle('hidden');
    });

    this.palette = this.div('wood hidden');
    this.palette.id = 'palette';
    this.root.appendChild(this.palette);
    this.palette.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-build]');
      if (!b || b.disabled) return;
      this.host.blip('click');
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

  private renderPalette(): void {
    if (!this.palette) return;
    const st = this.host.ctx.state;
    this.palette.innerHTML =
      `<div class="pal-title">Build</div>` +
      BUILD_ORDER.map((k) => {
        const d = DEFS[k];
        const locked = !!d.minRating && st.rating < d.minRating;
        const icon = (ICONS as Record<string, string>)[k] ?? ICONS.build;
        return `<button class="pal-item ${locked ? 'locked' : ''} ${this.tool === k ? 'active' : ''}" data-build="${k}" ${locked ? 'disabled' : ''} title="${esc(d.description)}">
          <span class="pi-icon">${icon}</span><span class="pi-body"><b>${d.name}</b><span class="meta">${d.w}×${d.d} tiles · ${fmtMoney(d.upkeep)}/day upkeep</span>
          <span class="meta">${esc(d.description)}</span></span>
          <span class="pi-cost">${locked ? `${ICONS.lock} ${d.minRating}★` : fmtMoney(d.cost)}</span></button>`;
      }).join('');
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
    p.innerHTML = `<div class="panel-head wood"><h2></h2><button class="close" aria-label="Close">&times;</button></div><div class="panel-body"></div>`;
    this.root.appendChild(p);
    this.el.panel = p;
    this.panelBody = p.querySelector('.panel-body') as HTMLElement;
    (p.querySelector('.close') as HTMLElement).addEventListener('click', () => this.togglePanel(null));
    this.panelBody.addEventListener('click', (e) => this.onPanelClick(e));
    this.panelBody.addEventListener('change', (e) => this.onPanelChange(e));
    this.panelBody.addEventListener('input', (e) => {
      const t = e.target as HTMLInputElement;
      if (t.dataset.act === 'volume') {
        this.host.setVolume(Number(t.value) / 100);
        (this.el.vol as HTMLInputElement).value = t.value;
      }
    });
  }

  togglePanel(id: PanelId | null): void {
    this.panel = id === this.panel ? null : id;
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
    (this.el.panel.querySelector('h2') as HTMLElement).textContent = PANEL_TITLES[this.panel];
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
      case 'train':
        trainHorse(ctx, id);
        this.host.selectHorse(id);
        break;
      case 'focus':
        this.host.focusHorse(id);
        break;
      case 'sell':
        if (confirm('Sell this horse?')) sellHorse(ctx, id);
        break;
      case 'retire':
        if (confirm('Retire this horse from competition? Retired horses can be used for breeding.')) retireHorse(ctx, id);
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
      case 'newgame':
        if (confirm('Start a new game? Your current progress will be lost.')) this.host.newGame();
        break;
      default:
        return;
    }
    this.host.blip('click');
    this.dirtyPanel = true;
  }

  private onPanelChange(e: Event): void {
    const t = e.target as HTMLInputElement;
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
    if (f < 0) html += `<div class="banner danger">${ICONS.warn} Bankruptcy warning: your account is overdrawn. The bank forecloses below -$10,000.</div>`;
    for (const w of this.warnings.slice(0, 3)) html += `<div class="banner warn">${ICONS.warn} ${esc(w)}</div>`;
    this.el.banners.innerHTML = html;
  }

  toast(text: string, kind: 'info' | 'good' | 'bad' | 'money' = 'info'): void {
    const t = this.div(`toast ${kind}`);
    t.textContent = text;
    this.el.toasts.prepend(t);
    while (this.el.toasts.children.length > 5) this.el.toasts.lastElementChild!.remove();
    setTimeout(() => t.classList.add('out'), 4200);
    setTimeout(() => t.remove(), 4800);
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
    return wrap;
  }

  showWelcome(onClose: () => void): void {
    this.modal(
      'Welcome to Meadowbrook',
      `<p>You have inherited a rolling pasture and <b>$50,000</b>. Build a training yard that wins at the weekend shows.</p>
      <ol>
        <li><b>Build</b> Stables and a Riding Arena (press <span class="kbd">R</span> to rotate). The brass marker shows each entrance.</li>
        <li><b>Dirt Path</b>: drag paths linking entrances. Horses and staff walk on them.</li>
        <li><b>Buy Horse</b>, then press <b>Train</b> or enable the daily schedule. Pick a venue per horse.</li>
        <li><b>Staff</b>: grooms clean stalls and feed, trainers coach, vets prevent injuries.</li>
        <li>Grow your <b>Facility rating</b> for boarders, harder shows and the Breeding Barn.</li>
      </ol>
      <p class="panel-note">Feed, wages and upkeep are charged each midnight. Fall below -$10,000 and the bank forecloses.</p>`,
      [{ label: 'Saddle up', cls: 'primary', onClick: onClose }],
    );
  }

  private showCompetition(r: CompetitionResult): void {
    const rows = r.field
      .map(
        (f, i) =>
          `<tr class="${f.mine ? 'mine' : ''}"><td>${i < 3 ? `<span class="rosette r${i + 1}">${i + 1}</span>` : ordinal(i + 1)}</td><td>${esc(f.name)}</td><td style="text-align:right">${f.score.toFixed(1)}</td></tr>`,
      )
      .join('');
    const head =
      r.placing <= 3
        ? `<p><b>${esc(r.horseName)}</b> placed <b>${ordinal(r.placing)}</b> in the ${r.tier} ${r.discipline} and won <b class="pos">${fmtMoney(r.prize)}</b>! A trophy joins the cabinet. Reputation +${r.repGain}.</p>`
        : `<p><b>${esc(r.horseName)}</b> finished ${ordinal(r.placing)} in the ${r.tier} ${r.discipline}. ${r.repGain ? `Reputation +${r.repGain}.` : 'No prize this time; keep training.'}</p>`;
    this.host.blip(r.placing <= 3 ? 'cash' : 'click');
    this.modal(`${r.tier} ${r.discipline}`, `${head}<table class="placings">${rows}</table>`, [{ label: 'Back to the yard', cls: 'primary' }]);
    this.markDirty(['shows', 'roster']);
  }

  private showGameOver(): void {
    const st = this.host.ctx.state;
    this.modal(
      'Foreclosure',
      `<p>The bank has called in your loans. With debts of <b class="neg">${fmtMoney(st.funds)}</b>, Meadowbrook Equestrian has been sold at auction.</p>
       <p class="panel-note">You kept the yard running until Day ${Math.floor(st.minutes / 1440) + 1} with ${st.horses.length} horse${st.horses.length === 1 ? '' : 's'}, ${st.trophies.length} trophies and a ${st.rating.toFixed(1)}-star rating.</p>`,
      [{ label: 'Start again', cls: 'primary', onClick: () => this.host.newGame() }],
    );
  }

  // ---------------------------------------------------------------- per-frame
  update(dt: number, nightFactor: number): void {
    const st = this.host.ctx.state;
    const clock = formatClock(st.minutes);
    if (clock !== this.lastClock) {
      this.lastClock = clock;
      this.el.time.textContent = clock;
      this.el.date.textContent = formatDate(st.minutes);
      const h = hourOf(st.minutes);
      this.el.sky.innerHTML = nightFactor > 0.5 || h < 5.5 || h > 20.5 ? ICONS.moon : ICONS.sun;
      const stalls = st.structures.filter((s) => s.kind === 'stable').length * 4 + st.structures.filter((s) => s.kind === 'breeding').length * 2;
      this.el.horses.textContent = `${st.horses.length}/${stalls}`;
      this.updateRating();
    }
    this.refreshTimer -= dt;
    if (this.refreshTimer <= 0) {
      this.refreshTimer = 0.3;
      if (this.panel === 'roster' && !this.dirtyPanel) refreshRoster(this.panelBody, this.host.ctx);
      if (this.panel === 'staff' && !this.dirtyPanel) refreshStaff(this.panelBody, this.host.ctx);
    }
    if (this.dirtyPanel) this.renderPanel();
  }
}
