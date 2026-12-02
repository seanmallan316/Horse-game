import { COMPETITION_ENTRY_FEE, EXTRA_FEED_COST, TRAINING_HOURS, WEEKDAYS } from '../core/constants';
import type { Ctx } from '../core/context';
import { fmtMoney, freeStall } from '../core/actions';
import type { Horse, HorseSpec, Settings } from '../core/types';
import { horseValue } from '../horses/horseData';
import { eligibility, performanceScore, PRIZES } from '../sim/competition';
import { estimateDaily } from '../sim/economy';
import { weekdayOf } from '../sim/clock';
import { esc } from './icons';

export type PanelId = 'market' | 'roster' | 'shows' | 'ledger' | 'settings';

export const PANEL_TITLES: Record<PanelId, string> = {
  market: 'Sales Yard',
  roster: 'Horse Roster',
  shows: 'Weekend Shows',
  ledger: 'Ledger',
  settings: 'Settings',
};

function statBlock(label: string, v: number): string {
  return `<div class="stat"><div class="row"><span>${label}</span><b>${Math.round(v)}</b></div><div class="bar"><i style="width:${v}%"></i></div></div>`;
}

function careBlock(label: string, v: number, invert: boolean, key: string): string {
  const good = invert ? 100 - v : v;
  const cls = good < 30 ? 'low' : good < 55 ? 'mid' : '';
  return `<div class="stat"><div class="row"><span>${label}</span><b data-m="${key}">${Math.round(v)}</b></div><div class="bar care ${cls}" data-mb="${key}"><i style="width:${v}%"></i></div></div>`;
}

function swatch(h: Pick<HorseSpec, 'coat' | 'mane'>): string {
  return `<div class="swatch" style="background:${h.coat};--mane:${h.mane}"></div>`;
}

export function taskLabel(h: Horse): [string, string] {
  switch (h.task) {
    case 'resting':
      return [h.restBoost > 0 ? 'Resting+' : 'In stall', ''];
    case 'toArena':
      return ['To arena', 'moving'];
    case 'training':
      return h.routeIdx < h.route.length ? ['Warming up', 'training'] : [h.trainMode === 'lunge' ? 'Lunging' : 'Cantering', 'training'];
    case 'toStall':
      return ['Heading home', 'moving'];
  }
}

export function renderMarket(ctx: Ctx): string {
  const st = ctx.state;
  const slot = freeStall(ctx);
  let html = `<p class="panel-note">Fresh horses arrive every Monday. A horse needs a free stall in one of your stables.</p>`;
  if (!slot) html += `<p class="why">${st.structures.some((s) => s.kind === 'stable') ? 'All stalls are full. Build another stable.' : 'Build a stable before buying horses.'}</p>`;
  if (!st.market.length) html += `<div class="empty">The sales yard is empty this week.<br/>New horses arrive on Monday.</div>`;
  st.market.forEach((h, i) => {
    const afford = st.funds >= h.price;
    html += `<div class="card">
      <div class="card-top">${swatch(h)}<div><h3>${esc(h.name)}</h3><div class="meta">${esc(h.breed)} · ${h.age} yrs</div></div><div class="price">${fmtMoney(h.price)}</div></div>
      <div class="stats">${statBlock('Stamina', h.stats.stamina)}${statBlock('Speed', h.stats.speed)}${statBlock('Agility', h.stats.agility)}${statBlock('Temperament', h.stats.temperament)}</div>
      <div class="actions"><button class="btn primary" data-act="buy" data-id="${i}" ${!slot || !afford ? 'disabled' : ''}>Buy ${esc(h.name.split(' ')[0])}</button>
      ${!afford ? '<span class="why">Insufficient funds</span>' : ''}</div>
    </div>`;
  });
  return html;
}

export function renderRoster(ctx: Ctx, selected: number): string {
  const st = ctx.state;
  if (!st.horses.length) return `<div class="empty">No horses yet.<br/>Visit the Sales Yard to buy your first horse.</div>`;
  let html = `<p class="panel-note">Scheduled horses train at ${TRAINING_HOURS.map((h) => `${String(h).padStart(2, '0')}:00`).join(' & ')} when rested. Grooms feed everyone at 06:00 and 17:00.</p>`;
  for (const h of st.horses) {
    const [label, cls] = taskLabel(h);
    html += `<div class="card ${h.id === selected ? 'selected' : ''}" data-horse="${h.id}">
      <div class="card-top">${swatch(h)}<div><h3>${esc(h.name)}</h3><div class="meta">${esc(h.breed)} · ${h.age} yrs · ${h.sessions} session${h.sessions === 1 ? '' : 's'}${h.wins ? ` · ${h.wins} win${h.wins > 1 ? 's' : ''}` : ''}</div></div>
      <span class="status ${cls}" data-status="${h.id}">${label}</span></div>
      <div class="stats">${statBlock('Stamina', h.stats.stamina)}${statBlock('Speed', h.stats.speed)}${statBlock('Agility', h.stats.agility)}${statBlock('Temperament', h.stats.temperament)}</div>
      <div class="care-grid">${careBlock('Energy', h.energy, false, `e${h.id}`)}${careBlock('Hunger', h.hunger, true, `h${h.id}`)}${careBlock('Morale', h.morale, false, `m${h.id}`)}</div>
      <div class="actions">
        <button class="btn" data-act="feed" data-id="${h.id}" title="Extra feed (${fmtMoney(EXTRA_FEED_COST)})">Feed</button>
        <button class="btn" data-act="rest" data-id="${h.id}">Rest</button>
        <button class="btn primary" data-act="train" data-id="${h.id}">Train</button>
        <button class="btn small" data-act="focus" data-id="${h.id}">Find</button>
        <label class="switch" title="Train automatically each day"><input type="checkbox" data-act="schedule" data-id="${h.id}" ${h.scheduled ? 'checked' : ''}/><span class="knob"></span>Schedule</label>
      </div>
      <div class="actions"><span class="meta">Value ~${fmtMoney(horseValue(h))}</span><button class="btn small danger" data-act="sell" data-id="${h.id}" style="margin-left:auto">Sell</button></div>
    </div>`;
  }
  return html;
}

/** In-place refresh of meters/status so buttons keep hover/focus. */
export function refreshRoster(root: HTMLElement, ctx: Ctx): void {
  for (const h of ctx.state.horses) {
    const vals: [string, number, boolean][] = [
      [`e${h.id}`, h.energy, false],
      [`h${h.id}`, h.hunger, true],
      [`m${h.id}`, h.morale, false],
    ];
    for (const [k, v, inv] of vals) {
      const num = root.querySelector<HTMLElement>(`[data-m="${k}"]`);
      const bar = root.querySelector<HTMLElement>(`[data-mb="${k}"]`);
      if (num) num.textContent = String(Math.round(v));
      if (bar) {
        const good = inv ? 100 - v : v;
        bar.className = `bar care ${good < 30 ? 'low' : good < 55 ? 'mid' : ''}`;
        (bar.firstElementChild as HTMLElement).style.width = `${v}%`;
      }
    }
    const s = root.querySelector<HTMLElement>(`[data-status="${h.id}"]`);
    if (s) {
      const [label, cls] = taskLabel(h);
      s.textContent = label;
      s.className = `status ${cls}`;
    }
    const card = root.querySelector<HTMLElement>(`[data-horse="${h.id}"]`);
    if (card) {
      const bars = card.querySelectorAll<HTMLElement>('.stats .stat');
      const vals2 = [h.stats.stamina, h.stats.speed, h.stats.agility, h.stats.temperament];
      bars.forEach((b, i) => {
        (b.querySelector('b') as HTMLElement).textContent = String(Math.round(vals2[i]));
        (b.querySelector('.bar > i') as HTMLElement).style.width = `${vals2[i]}%`;
      });
    }
  }
}

export function renderShows(ctx: Ctx): string {
  const st = ctx.state;
  const wd = weekdayOf(st.minutes);
  const weekend = wd >= 5;
  let html = `<div class="card"><div class="summary">
    <span>Entry fee</span><b>${fmtMoney(COMPETITION_ENTRY_FEE)}</b>
    <span>1st / 2nd / 3rd prize</span><b>${PRIZES.map((p) => fmtMoney(p)).join(' / ')}</b>
    <span>Facility reputation</span><b>${st.reputation.toFixed(1)}</b>
  </div><p class="panel-note" style="margin-top:8px">Local shows run every Saturday and Sunday. Results combine Speed, Agility, Stamina and Temperament, scaled by Energy, Hunger and Morale, plus a little luck. Rivals get tougher as your reputation grows.</p></div>`;
  if (!weekend) {
    const days = 5 - wd;
    html += `<div class="empty">Today is ${WEEKDAYS[wd]}. The next show is on Saturday, in ${days} day${days > 1 ? 's' : ''}.<br/>Keep training!</div>`;
    return html;
  }
  if (!st.horses.length) return html + `<div class="empty">You have no horses to enter.</div>`;
  html += `<h4 class="section-title">Today's entries</h4>`;
  for (const h of st.horses) {
    const why = eligibility(ctx, h);
    html += `<div class="card"><div class="card-top">${swatch(h)}<div><h3>${esc(h.name)}</h3><div class="meta">Form rating ${performanceScore(h).toFixed(1)}</div></div>
      <button class="btn gold" style="margin-left:auto" data-act="enter" data-id="${h.id}" ${why ? 'disabled' : ''}>Enter</button></div>
      ${why ? `<div class="why" style="margin-top:6px">${why}</div>` : ''}</div>`;
  }
  return html;
}

export function renderLedger(ctx: Ctx): string {
  const b = estimateDaily(ctx);
  let html = `<div class="card"><div class="summary">
    <span>Feed &amp; bedding</span><b class="neg">-${fmtMoney(b.feed)}</b>
    <span>Staff wages &amp; upkeep</span><b class="neg">-${fmtMoney(b.staff)}</b>
    <span>Riding lessons</span><b class="pos">+${fmtMoney(b.lessons)}</b>
    <span><b style="text-align:left">Projected daily net</b></span><b class="${b.net >= 0 ? 'pos' : 'neg'}">${b.net >= 0 ? '+' : ''}${fmtMoney(b.net)}</b>
  </div><p class="panel-note" style="margin-top:6px">Bills are settled at midnight. Win prize money at weekend shows to grow.</p></div>
  <h4 class="section-title">Transactions</h4>`;
  if (!ctx.state.log.length) html += `<div class="empty">No transactions yet.</div>`;
  for (const e of ctx.state.log.slice(0, 40)) {
    html += `<div class="ledger-row"><span class="d">Day ${e.day}</span><span class="t">${esc(e.text)}</span><span class="a ${e.amount >= 0 ? 'pos' : 'neg'}">${e.amount ? (e.amount > 0 ? '+' : '') + fmtMoney(e.amount) : ''}</span></div>`;
  }
  return html;
}

export function renderSettings(s: Settings): string {
  return `<div class="card"><h4 class="section-title" style="margin-top:0">Graphics quality</h4>
    <div class="seg" style="margin-top:8px"><button data-act="quality" data-id="performance" class="${s.quality === 'performance' ? 'on' : ''}">Performance</button><button data-act="quality" data-id="ultra" class="${s.quality === 'ultra' ? 'on' : ''}">Ultra</button></div>
    <p class="panel-note" style="margin-top:8px">Ultra: 4096 soft shadows, full pixel ratio, antialiasing, dense trees and dust. Performance: 1024 shadows, 1x pixel ratio, fewer trees and particles. Changing quality saves and reloads.</p></div>
    <div class="card"><h4 class="section-title" style="margin-top:0">Sound</h4>
    <div class="actions"><label class="switch" style="margin-left:0"><input type="checkbox" data-act="mute" ${s.muted ? '' : 'checked'}/><span class="knob"></span>Sound on</label>
    <input type="range" class="vol" style="width:140px;margin-left:auto" min="0" max="100" value="${Math.round(s.volume * 100)}" data-act="volume"/></div></div>
    <div class="card"><h4 class="section-title" style="margin-top:0">Game</h4>
    <div class="actions"><button class="btn primary" data-act="save">Save game</button><button class="btn danger" data-act="newgame">New game</button></div>
    <p class="panel-note" style="margin-top:6px">The game also autosaves every in-game midnight.</p></div>
    <div class="card help"><h4 class="section-title" style="margin-top:0">Controls</h4>
    <span class="kbd">W</span><span class="kbd">A</span><span class="kbd">S</span><span class="kbd">D</span> / arrows, right- or middle-drag: pan<br/>
    Mouse wheel / pinch: zoom · <span class="kbd">Q</span> <span class="kbd">E</span>: rotate view<br/>
    <span class="kbd">R</span>: rotate building · <span class="kbd">Esc</span>: cancel tool<br/>
    <span class="kbd">Space</span>: pause · <span class="kbd">1</span> <span class="kbd">2</span>: 1x / 3x speed<br/>
    <span class="kbd">B</span> stables · <span class="kbd">N</span> arena · <span class="kbd">P</span> path · <span class="kbd">X</span> demolish</div>`;
}
