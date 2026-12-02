import { BREEDING_FEE, EXTRA_FEED_COST, FOAL_GROW_DAYS, TRAINING_HOURS, WEEKDAYS } from '../core/constants';
import type { Ctx } from '../core/context';
import { fmtMoney, freeStall } from '../core/actions';
import { hasKind, isPregnant, structureById } from '../core/query';
import type { Discipline, Horse, HorseSpec, Settings, StaffRole, Tier, VenuePref } from '../core/types';
import { colorName, horseValue } from '../horses/horseData';
import { MODE_INFO } from '../horses/venues';
import { trainBlocker } from '../horses/horseAI';
import { breedBlocker, breedingUnlocked } from '../breeding/breeding';
import { inherit, phenotype } from '../breeding/genetics';
import { DISCIPLINES, eligibility, performanceScore, TIERS } from '../sim/competition';
import { estimateDaily } from '../sim/economy';
import { dayOf, weekdayOf } from '../sim/clock';
import { computeRating, RATING_WEIGHTS } from '../sim/rating';
import { describeStaff } from '../staff/staffAI';
import { ROLE_INFO } from '../staff/staffData';
import { DEFS } from '../structures/defs';
import { WEATHER_LABEL } from '../weather/weather';
import { esc, ICONS } from './icons';

export type PanelId = 'market' | 'roster' | 'staff' | 'shows' | 'breeding' | 'facility' | 'ledger' | 'settings';

export const PANEL_TITLES: Record<PanelId, string> = {
  market: 'Sales Yard',
  roster: 'Horse Roster',
  staff: 'Staff',
  shows: 'Competitions',
  breeding: 'Breeding Barn',
  facility: 'Facility Rating',
  ledger: 'Ledger',
  settings: 'Settings',
};

/** Transient UI selections that panels render from. */
export interface UIState {
  selectedHorse: number;
  discipline: Discipline;
  tier: Tier;
  showTab: 'enter' | 'trophies';
  mare: number;
  sire: number;
}

function statBlock(label: string, v: number, cap?: number): string {
  const capMark = cap ? `<s style="left:${Math.min(100, cap)}%"></s>` : '';
  return `<div class="stat"><div class="row"><span>${label}</span><b>${Math.round(v)}</b></div><div class="bar">${capMark}<i style="width:${v}%"></i></div></div>`;
}

function careBlock(label: string, v: number, invert: boolean, key: string): string {
  const good = invert ? 100 - v : v;
  const cls = good < 30 ? 'low' : good < 55 ? 'mid' : '';
  return `<div class="stat"><div class="row"><span>${label}</span><b data-m="${key}">${Math.round(v)}</b></div><div class="bar care ${cls}" data-mb="${key}"><i style="width:${v}%"></i></div></div>`;
}

function swatch(h: Pick<HorseSpec, 'coat' | 'mane' | 'pattern'>): string {
  const dapple = h.pattern === 'dapple' ? ' dapple' : '';
  return `<div class="swatch${dapple}" style="background-color:${h.coat};--mane:${h.mane}"></div>`;
}

export function starsHtml(r: number): string {
  let out = '';
  for (let i = 1; i <= 5; i++) out += r >= i - 0.25 ? '★' : r >= i - 0.75 ? '<span class="half">★</span>' : '☆';
  return `<span class="stars">${out}</span>`;
}

const sexLabel = (h: HorseSpec): string => (h.sex === 'stallion' ? 'Stallion' : 'Mare');

export function taskLabel(ctx: Ctx, h: Horse): [string, string] {
  if (h.task === 'resting') {
    if (h.injuryDays > 0) return [`Injured ${h.injuryDays}d`, 'bad'];
    if (h.growDays > 0) return ['Foal', ''];
    if (isPregnant(ctx, h)) return ['In foal', ''];
    return [h.restBoost > 0 ? 'Resting+' : 'In stall', ''];
  }
  switch (h.task) {
    case 'toArena': {
      const v = structureById(ctx, h.arenaId);
      return [`To ${v ? DEFS[v.kind].short.toLowerCase() : 'venue'}`, 'moving'];
    }
    case 'training':
      return h.routeIdx < h.route.length ? ['Warming up', 'training'] : [MODE_INFO[h.trainMode].label, 'training'];
    case 'toWash':
      return ['To wash bay', 'moving'];
    case 'washing':
      return ['Washing down', 'training'];
    default:
      return ['Heading home', 'moving'];
  }
}

function badges(ctx: Ctx, h: Horse): string {
  const b: string[] = [];
  if (h.boarder) b.push('<span class="tag boarder">Boarder</span>');
  if (h.retired) b.push('<span class="tag">Retired</span>');
  if (h.growDays > 0) b.push(`<span class="tag foal">Foal · ${h.growDays}d</span>`);
  if (isPregnant(ctx, h)) b.push('<span class="tag foal">In foal</span>');
  if (h.injuryDays > 0) b.push('<span class="tag bad">Injured</span>');
  return b.join('');
}

// ------------------------------------------------------------------ market
export function renderMarket(ctx: Ctx): string {
  const st = ctx.state;
  const slot = freeStall(ctx);
  let html = `<p class="panel-note">Fresh horses arrive every Monday. A horse needs a free stall in one of your stables.</p>`;
  if (!slot) html += `<p class="why">${hasKind(ctx, 'stable') ? 'All stalls are full. Build another stable.' : 'Build a stable before buying horses.'}</p>`;
  if (!st.market.length) html += `<div class="empty">The sales yard is empty this week.<br/>New horses arrive on Monday.</div>`;
  st.market.forEach((h, i) => {
    const afford = st.funds >= h.price;
    html += `<div class="card">
      <div class="card-top">${swatch(h)}<div><h3>${esc(h.name)}</h3><div class="meta">${esc(h.breed)} · ${colorName(h)} ${sexLabel(h).toLowerCase()} · ${h.age} yrs</div></div><div class="price">${fmtMoney(h.price)}</div></div>
      <div class="stats">${statBlock('Stamina', h.stats.stamina)}${statBlock('Speed', h.stats.speed)}${statBlock('Agility', h.stats.agility)}${statBlock('Temperament', h.stats.temperament)}</div>
      <div class="actions"><button class="btn primary" data-act="buy" data-id="${i}" ${!slot || !afford ? 'disabled' : ''}>Buy ${esc(h.name.split(' ')[0])}</button>
      ${!afford ? '<span class="why">Insufficient funds</span>' : ''}</div>
    </div>`;
  });
  return html;
}

// ------------------------------------------------------------------ roster
const VENUE_OPTS: [VenuePref, string][] = [
  ['auto', 'Any venue'],
  ['arena', 'Riding Arena'],
  ['jumping', 'Jump Course'],
  ['dressage', 'Dressage Arena'],
];

export function renderRoster(ctx: Ctx, ui: UIState): string {
  const st = ctx.state;
  if (!st.horses.length) return `<div class="empty">No horses yet.<br/>Visit the Sales Yard to buy your first horse.</div>`;
  const grooms = st.staff.some((s) => s.role === 'groom');
  let html = `<p class="panel-note">Scheduled horses train at ${TRAINING_HOURS.map((h) => `${String(h).padStart(2, '0')}:00`).join(' & ')} when rested. ${grooms ? 'Your grooms keep stalls clean and horses fed.' : 'Hire grooms (Staff) to keep stalls clean and horses fed.'}</p>`;
  for (const h of st.horses) {
    const [label, cls] = taskLabel(ctx, h);
    const stall = structureById(ctx, h.stableId);
    const clean = stall?.clean?.[h.stall];
    const own = !h.boarder;
    const cap = (k: keyof Horse['stats']): number | undefined => h.potential?.[k];
    html += `<div class="card ${h.id === ui.selectedHorse ? 'selected' : ''} ${h.boarder ? 'is-boarder' : ''}" data-horse="${h.id}">
      <div class="card-top">${swatch(h)}<div><h3>${esc(h.name)} ${badges(ctx, h)}</h3><div class="meta">${esc(h.breed)} · ${colorName(h)} ${sexLabel(h).toLowerCase()} · ${h.growDays > 0 ? 'foal' : `${h.age} yrs`} · ${h.sessions} session${h.sessions === 1 ? '' : 's'}${h.wins ? ` · ${h.wins} win${h.wins > 1 ? 's' : ''}` : ''}</div></div>
      <span class="status ${cls}" data-status="${h.id}">${label}</span></div>
      ${h.boarder ? `<div class="owner">Owner <b>${esc(h.boarder.owner)}</b> · pays <b>${fmtMoney(h.boarder.fee)}/day</b> · satisfaction <b>${Math.round(h.boarder.satisfaction)}</b></div>` : ''}
      <div class="stats">${statBlock('Stamina', h.stats.stamina, cap('stamina'))}${statBlock('Speed', h.stats.speed, cap('speed'))}${statBlock('Agility', h.stats.agility, cap('agility'))}${statBlock('Temperament', h.stats.temperament, cap('temperament'))}</div>
      <div class="care-grid four">${careBlock('Energy', h.energy, false, `e${h.id}`)}${careBlock('Hunger', h.hunger, true, `h${h.id}`)}${careBlock('Morale', h.morale, false, `m${h.id}`)}${careBlock('Fatigue', h.fatigue, true, `f${h.id}`)}</div>
      <div class="meta" style="margin-top:6px">Stall cleanliness <b data-m="c${h.id}">${clean === undefined ? '-' : Math.round(clean)}</b>%</div>
      <div class="actions">
        <button class="btn" data-act="feed" data-id="${h.id}" title="Extra feed (${fmtMoney(EXTRA_FEED_COST)})">Feed</button>
        <button class="btn" data-act="rest" data-id="${h.id}">Rest</button>
        <button class="btn primary" data-act="train" data-id="${h.id}" ${trainBlocker(ctx, h) ? 'disabled' : ''}>Train</button>
        <button class="btn small" data-act="focus" data-id="${h.id}">Find</button>
        <select class="sel" data-act="venue" data-id="${h.id}" title="Training venue">${VENUE_OPTS.map(([v, l]) => `<option value="${v}" ${h.venuePref === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <label class="switch" title="Train automatically each day"><input type="checkbox" data-act="schedule" data-id="${h.id}" ${h.scheduled ? 'checked' : ''}/><span class="knob"></span>Schedule</label>
      </div>
      <div class="actions">${
        own
          ? `<span class="meta">Value ~${fmtMoney(horseValue(h))}</span>
             ${!h.retired && h.growDays === 0 ? `<button class="btn small" data-act="retire" data-id="${h.id}" style="margin-left:auto">Retire</button>` : '<span style="margin-left:auto"></span>'}
             <button class="btn small danger" data-act="sell" data-id="${h.id}">Sell</button>`
          : `<span class="meta">Owners leave if satisfaction drops below 25.</span><button class="btn small danger" data-act="return" data-id="${h.id}" style="margin-left:auto">Return to owner</button>`
      }</div>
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
      [`f${h.id}`, h.fatigue, true],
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
    const c = root.querySelector<HTMLElement>(`[data-m="c${h.id}"]`);
    const clean = structureById(ctx, h.stableId)?.clean?.[h.stall];
    if (c && clean !== undefined) c.textContent = String(Math.round(clean));
    const s = root.querySelector<HTMLElement>(`[data-status="${h.id}"]`);
    if (s) {
      const [label, cls] = taskLabel(ctx, h);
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

// ------------------------------------------------------------------ staff
function skillStars(n: number): string {
  return `<span class="stars small">${'★'.repeat(n)}${'☆'.repeat(5 - n)}</span>`;
}

export function renderStaff(ctx: Ctx): string {
  const st = ctx.state;
  const wages = st.staff.reduce((a, s) => a + s.wage, 0);
  const r = computeRating(ctx);
  let html = `<div class="card"><div class="summary">
    <span>Team size</span><b>${st.staff.length}</b>
    <span>Daily wages</span><b class="neg">-${fmtMoney(wages)}</b>
    <span>Staff coverage (rating)</span><b>${Math.round(r.staff * 100)}%</b>
  </div><p class="panel-note" style="margin-top:6px">Staff walk the yard between tasks using your paths. ${hasKind(ctx, 'feedbarn') ? 'Grooms restock from the Feed &amp; Tack Barn.' : 'A Feed &amp; Tack Barn makes grooms far more effective.'}</p></div>`;
  html += `<h4 class="section-title">Your team</h4>`;
  if (!st.staff.length) html += `<div class="empty">Nobody on the payroll yet.</div>`;
  for (const s of st.staff) {
    html += `<div class="card staff-card"><div class="card-top"><div class="role-badge ${s.role}">${ROLE_INFO[s.role].title[0]}</div>
      <div><h3>${esc(s.name)}</h3><div class="meta">${ROLE_INFO[s.role].title} · skill ${skillStars(s.skill)}</div></div>
      <div class="price small">${fmtMoney(s.wage)}<span class="per">/day</span></div></div>
      <div class="actions"><span class="status training" data-staff="${s.id}">${esc(describeStaff(ctx, s))}</span>
      <button class="btn small danger" data-act="fire" data-id="${s.id}" style="margin-left:auto">Fire</button></div></div>`;
  }
  html += `<h4 class="section-title">Applicants this week</h4>`;
  const roles: StaffRole[] = ['groom', 'trainer', 'vet'];
  for (const role of roles) {
    const cands = st.staffMarket.map((c, i) => ({ c, i })).filter((x) => x.c.role === role);
    html += `<div class="card"><div class="card-top"><div class="role-badge ${role}">${ROLE_INFO[role].title[0]}</div><div><h3>${ROLE_INFO[role].plural}</h3></div></div>
      <p class="panel-note" style="margin:6px 0">${ROLE_INFO[role].blurb}</p>`;
    if (!cands.length) html += `<div class="meta">No applicants left this week.</div>`;
    for (const { c, i } of cands) {
      html += `<div class="applicant"><div><b>${esc(c.name)}</b><div class="meta">skill ${skillStars(c.skill)} · ${fmtMoney(c.wage)}/day</div></div>
        <button class="btn primary small" data-act="hire" data-id="${i}" ${st.funds < c.wage * 2 ? 'disabled' : ''} title="Signing fee ${fmtMoney(c.wage * 2)}">Hire</button></div>`;
    }
    html += `</div>`;
  }
  return html;
}

export function refreshStaff(root: HTMLElement, ctx: Ctx): void {
  for (const s of ctx.state.staff) {
    const el = root.querySelector<HTMLElement>(`[data-staff="${s.id}"]`);
    if (el) el.textContent = describeStaff(ctx, s);
  }
}

// ------------------------------------------------------------------ shows
const TROPHY_COL = ['#2d5a8a', '#a8322a', '#e9e5da'];

export function renderShows(ctx: Ctx, ui: UIState): string {
  const st = ctx.state;
  const tabs = `<div class="seg tabs"><button data-act="showtab" data-id="enter" class="${ui.showTab === 'enter' ? 'on' : ''}">Enter a show</button><button data-act="showtab" data-id="trophies" class="${ui.showTab === 'trophies' ? 'on' : ''}">Trophy cabinet (${st.trophies.length})</button></div>`;
  if (ui.showTab === 'trophies') {
    if (!st.trophies.length) return tabs + `<div class="empty">The cabinet is empty.<br/>Place in the top three at a weekend show to win a trophy.</div>`;
    let html = tabs + '<div class="cabinet">';
    for (const t of st.trophies.slice(0, 40)) {
      html += `<div class="trophy" title="${esc(t.horse)}: ${DISCIPLINES[t.discipline].name}, ${TIERS[t.tier].name}"><div class="cup" style="--c:${TROPHY_COL[t.placing - 1]}">${t.placing}</div>
        <div class="tt">${TIERS[t.tier].name} ${DISCIPLINES[t.discipline].name}</div><div class="meta">${esc(t.horse)} · Day ${t.day}</div><div class="meta pos">${fmtMoney(t.prize)}</div></div>`;
    }
    return html + '</div>';
  }
  const wd = weekdayOf(st.minutes);
  const weekend = wd >= 5;
  const T = TIERS[ui.tier];
  const D = DISCIPLINES[ui.discipline];
  let html = tabs + `<div class="card">
    <div class="seg" style="margin-bottom:8px">${(Object.keys(DISCIPLINES) as Discipline[]).map((d) => `<button data-act="disc" data-id="${d}" class="${ui.discipline === d ? 'on' : ''}">${DISCIPLINES[d].name}</button>`).join('')}</div>
    <div class="seg">${(Object.keys(TIERS) as Tier[]).map((t) => `<button data-act="tier" data-id="${t}" class="${ui.tier === t ? 'on' : ''}">${TIERS[t].name}${st.rating < TIERS[t].minRating ? ` ${ICONS.lock}` : ''}</button>`).join('')}</div>
    <div class="summary" style="margin-top:9px">
      <span>Entry fee</span><b>${fmtMoney(T.fee)}</b>
      <span>1st / 2nd / 3rd prize</span><b>${T.prizes.map((p) => fmtMoney(p)).join(' / ')}</b>
      <span>Requires</span><b>${T.minRating ? `${T.minRating}★ facility` : 'Anyone'}</b>
    </div><p class="panel-note" style="margin-top:8px">${D.blurb} Scores are scaled by Energy, Hunger, Morale and Fatigue, plus a little luck.</p></div>`;
  if (!weekend) {
    const days = 5 - wd;
    return html + `<div class="empty">Today is ${WEEKDAYS[wd]}. The next shows are on Saturday, in ${days} day${days > 1 ? 's' : ''}.<br/>Keep training!</div>`;
  }
  const own = st.horses.filter((h) => !h.boarder);
  if (!own.length) return html + `<div class="empty">You have no horses to enter.</div>`;
  html += `<h4 class="section-title">Today's entries: ${T.name} ${D.name}</h4>`;
  for (const h of own) {
    const why = eligibility(ctx, h, ui.tier);
    html += `<div class="card"><div class="card-top">${swatch(h)}<div><h3>${esc(h.name)}</h3><div class="meta">${D.name} form ${performanceScore(h, ui.discipline).toFixed(1)} · field ~${(T.rival + st.reputation * 0.15).toFixed(0)}</div></div>
      <button class="btn gold" style="margin-left:auto" data-act="enter" data-id="${h.id}" ${why ? 'disabled' : ''}>Enter</button></div>
      ${why ? `<div class="why" style="margin-top:6px">${why}</div>` : ''}</div>`;
  }
  return html;
}

// ------------------------------------------------------------------ breeding
function colourOdds(a: string, b: string): string {
  let seed = 7;
  const rand = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const counts = new Map<string, number>();
  for (let i = 0; i < 400; i++) {
    const c = phenotype(inherit(a, b, rand)).color;
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((x, y) => y[1] - x[1])
    .map(([c, n]) => `${c} ${Math.round(n / 4)}%`)
    .join(' · ');
}

export function renderBreeding(ctx: Ctx, ui: UIState): string {
  const st = ctx.state;
  if (!hasKind(ctx, 'breeding')) {
    const unlocked = breedingUnlocked(ctx);
    return `<div class="card locked-card"><h3>${unlocked ? 'Build a Breeding Barn' : 'Locked'}</h3>
      <p class="panel-note">${unlocked ? `Your facility has earned 3 stars. Build a Breeding Barn (${fmtMoney(DEFS.breeding.cost)}) from the Build menu to start a breeding programme.` : `The Breeding Barn unlocks at a <b>3-star</b> facility rating (currently ${st.rating.toFixed(1)}★). Keep stalls clean, hire staff and win shows.`}</p></div>`;
  }
  const own = st.horses.filter((h) => !h.boarder && h.growDays === 0);
  const pick = (sex: 'mare' | 'stallion', sel: number, act: string): string => {
    const list = own.filter((h) => h.sex === sex);
    if (!list.length) return `<div class="meta">No ${sex}s in your yard.</div>`;
    return list
      .map((h) => {
        const why = breedBlocker(ctx, h);
        return `<button class="pick ${sel === h.id ? 'on' : ''}" data-act="${act}" data-id="${h.id}" ${why ? 'disabled' : ''} title="${why ? esc(`${h.name} ${why}`) : ''}">${swatch(h)}<span><b>${esc(h.name)}</b><span class="meta">${colorName(h)} · avg ${Math.round((h.stats.stamina + h.stats.speed + h.stats.agility + h.stats.temperament) / 4)}${h.retired ? ' · retired' : ''}</span>${why ? `<span class="why">${esc(why)}</span>` : ''}</span></button>`;
      })
      .join('');
  };
  const mare = st.horses.find((h) => h.id === ui.mare);
  const sire = st.horses.find((h) => h.id === ui.sire);
  let html = `<p class="panel-note">Pair a mare and a stallion that are retired or average 60+ in their stats. Gestation takes 5 days; foals grow up over ${FOAL_GROW_DAYS} days. Coat colour follows simple genetics (Extension, Agouti, Grey, Cream).</p>
    <h4 class="section-title">Mare</h4><div class="picks">${pick('mare', ui.mare, 'mare')}</div>
    <h4 class="section-title">Stallion</h4><div class="picks">${pick('stallion', ui.sire, 'sire')}</div>`;
  if (mare && sire) {
    const stats = (['stamina', 'speed', 'agility', 'temperament'] as const)
      .map((k) => `${k[0].toUpperCase() + k.slice(1)} ~${Math.round((mare.stats[k] + sire.stats[k]) / 2 * 1.08)}`)
      .join(' · ');
    html += `<div class="card"><h3>${esc(mare.name)} × ${esc(sire.name)}</h3>
      <div class="meta" style="margin-top:4px">Foal potential: ${stats}</div>
      <div class="meta" style="margin-top:4px">Coat odds: ${colourOdds(mare.genes ?? '', sire.genes ?? '')}</div>
      <div class="actions"><button class="btn gold" data-act="breed" ${st.funds < BREEDING_FEE ? 'disabled' : ''}>Breed (${fmtMoney(BREEDING_FEE)})</button></div></div>`;
  }
  const preg = st.pregnancies;
  if (preg.length) {
    html += `<h4 class="section-title">Expecting</h4>`;
    for (const p of preg) {
      const m = st.horses.find((h) => h.id === p.mareId);
      const days = Math.max(0, p.dueDay - dayOf(st.minutes));
      html += `<div class="ledger-row"><span class="t">${esc(m?.name ?? '?')} × ${esc(p.sire.name)}</span><span class="a">${days ? `due in ${days} day${days > 1 ? 's' : ''}` : 'due today'}</span></div>`;
    }
  }
  const foals = st.horses.filter((h) => h.growDays > 0);
  if (foals.length) {
    html += `<h4 class="section-title">Foals</h4>`;
    for (const f of foals) {
      html += `<div class="ledger-row"><span class="t">${esc(f.name)} · ${colorName(f)} ${f.sex === 'mare' ? 'filly' : 'colt'}</span><span class="a">grown in ${f.growDays}d</span></div>`;
    }
  }
  return html;
}

// ------------------------------------------------------------------ facility
export function renderFacility(ctx: Ctx): string {
  const st = ctx.state;
  const r = computeRating(ctx);
  const row = (label: string, v: number, w: number, tip: string): string =>
    `<div class="stat" title="${tip}"><div class="row"><span>${label} <i class="w">${Math.round(w * 100)}%</i></span><b>${Math.round(v * 100)}</b></div><div class="bar care ${v < 0.3 ? 'low' : v < 0.55 ? 'mid' : ''}"><i style="width:${v * 100}%"></i></div></div>`;
  let html = `<div class="card rating-card"><div class="big-stars">${starsHtml(st.rating)}</div>
    <div class="meta">${st.rating.toFixed(2)} stars (heading towards ${r.stars.toFixed(2)})</div>
    <div class="breakdown">
      ${row('Stall cleanliness', r.cleanliness, RATING_WEIGHTS.cleanliness, 'Average cleanliness of all stalls. Grooms muck out.')}
      ${row('Horse care', r.care, RATING_WEIGHTS.care, 'Hunger, morale and fatigue of every horse in the yard.')}
      ${row('Competition record', r.wins, RATING_WEIGHTS.wins, 'Reputation plus podium finishes in the last 4 weeks (higher tiers count more).')}
      ${row('Staff coverage', r.staff, RATING_WEIGHTS.staff, 'Enough grooms for your stalls, plus a trainer and a vet.')}
      ${row('Amenities', r.facilities, RATING_WEIGHTS.facilities, 'Variety of facilities built.')}
    </div>
    <p class="panel-note">Higher ratings attract wealthier boarding owners, unlock Regional (2★) and National (3.5★) shows and the Breeding Barn (3★).</p></div>
    <div class="card"><div class="summary">
      <span>Show reputation</span><b>${st.reputation.toFixed(1)}</b>
      <span>Pasture health</span><b>${Math.round(st.pastureHealth)}%</b>
      <span>Weather</span><b>${WEATHER_LABEL[st.weather.kind]}${st.weather.auto ? ' (auto)' : ''}</b>
    </div></div>`;
  const boarders = st.horses.filter((h) => h.boarder);
  html += `<h4 class="section-title">Boarding clients</h4>`;
  if (!boarders.length) {
    html += `<div class="empty">${st.rating < 1.5 ? 'Owners start boarding horses with you once the yard reaches 1.5 stars.' : 'No boarders yet. Owners enquire most mornings when you have free stalls.'}</div>`;
  }
  for (const h of boarders) {
    const b = h.boarder!;
    html += `<div class="ledger-row"><span class="t"><b>${esc(b.owner)}</b> · ${esc(h.name)}</span><span class="a pos">${fmtMoney(b.fee)}/day</span><span class="a ${b.satisfaction < 40 ? 'neg' : ''}" style="width:84px;text-align:right">${Math.round(b.satisfaction)}% happy</span></div>`;
  }
  return html;
}

// ------------------------------------------------------------------ ledger
export function renderLedger(ctx: Ctx): string {
  const b = estimateDaily(ctx);
  let html = `<div class="card"><div class="summary">
    <span>Feed &amp; bedding${hasKind(ctx, 'feedbarn') ? ' (-15% barn)' : ''}</span><b class="neg">-${fmtMoney(b.feed)}</b>
    <span>Staff wages</span><b class="neg">-${fmtMoney(b.wages)}</b>
    <span>Facility upkeep</span><b class="neg">-${fmtMoney(b.upkeep)}</b>
    <span>Riding lessons</span><b class="pos">+${fmtMoney(b.lessons)}</b>
    <span>Boarding fees</span><b class="pos">+${fmtMoney(b.boarding)}</b>
    <span><b style="text-align:left">Projected daily net</b></span><b class="${b.net >= 0 ? 'pos' : 'neg'}">${b.net >= 0 ? '+' : ''}${fmtMoney(b.net)}</b>
  </div><p class="panel-note" style="margin-top:6px">Bills are settled at midnight. Shows, boarders and lessons pay the bills.</p></div>
  <h4 class="section-title">Transactions</h4>`;
  if (!ctx.state.log.length) html += `<div class="empty">No transactions yet.</div>`;
  for (const e of ctx.state.log.slice(0, 40)) {
    html += `<div class="ledger-row"><span class="d">Day ${e.day}</span><span class="t">${esc(e.text)}</span><span class="a ${e.amount >= 0 ? 'pos' : 'neg'}">${e.amount ? (e.amount > 0 ? '+' : '') + fmtMoney(e.amount) : ''}</span></div>`;
  }
  return html;
}

// ------------------------------------------------------------------ settings
export function renderSettings(s: Settings, ctx: Ctx): string {
  const w = ctx.state.weather;
  const wmode = w.auto ? 'auto' : w.kind;
  return `<div class="card"><h4 class="section-title" style="margin-top:0">Graphics quality</h4>
    <div class="seg" style="margin-top:8px"><button data-act="quality" data-id="performance" class="${s.quality === 'performance' ? 'on' : ''}">Performance</button><button data-act="quality" data-id="ultra" class="${s.quality === 'ultra' ? 'on' : ''}">Ultra</button></div>
    <p class="panel-note" style="margin-top:8px">Ultra: 4096 soft shadows, full pixel ratio, antialiasing, dense trees, dust and rain. Performance: 1024 shadows, 1x pixel ratio, fewer trees and particles. Changing quality saves and reloads.</p></div>
    <div class="card"><h4 class="section-title" style="margin-top:0">Weather</h4>
    <div class="seg" style="margin-top:8px">${(['clear', 'overcast', 'rain', 'auto'] as const).map((k) => `<button data-act="weather" data-id="${k}" class="${wmode === k ? 'on' : ''}">${k === 'auto' ? 'Auto cycle' : WEATHER_LABEL[k]}</button>`).join('')}</div>
    <p class="panel-note" style="margin-top:8px">Rain and overcast skies slow outdoor training (arena, jump course) but not the Covered Dressage Arena. Rain waters the pastures: lush grass lifts morale.</p></div>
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
