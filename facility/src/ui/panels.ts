import { favouriteTreat, heartProgress, heartsOf } from '../core/bond';
import { BREEDING_FEE, EXTRA_FEED_COST, WEEKDAYS } from '../core/constants';
import type { Ctx } from '../core/context';
import { fmtMoney, freeStall } from '../core/actions';
import { hasKind, isPregnant, structureById } from '../core/query';
import type { Discipline, Horse, HorseSpec, HorseStats, Settings, StaffRole, Tier, VenuePref } from '../core/types';
import { colorName, horseValue, typeName } from '../horses/horseData';
import { typeOf } from '../horses/breeds';
import { MODE_INFO } from '../horses/venues';
import { trainBlocker } from '../horses/horseAI';
import { TRAIT_ICON, traitOf } from '../horses/personality';
import { knownTricks, trickProgress, TRICKS } from '../horses/tricks';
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
import { esc, ICONS, iconLabel } from './icons';
import { S } from './strings';
import { canSpeak } from './speech';

export type PanelId = 'market' | 'roster' | 'staff' | 'shows' | 'breeding' | 'facility' | 'ledger' | 'settings' | 'stickers';

export const PANEL_TITLES: Record<PanelId, string> = { ...S.panels, stickers: S.stickers.title };
export const PANEL_ICONS: Record<PanelId, string> = {
  market: 'market',
  roster: 'horse',
  staff: 'staff',
  shows: 'trophy',
  breeding: 'breeding',
  facility: 'star',
  ledger: 'ledger',
  settings: 'gear',
  stickers: 'star',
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

const STAT_KEYS: (keyof HorseStats)[] = ['stamina', 'speed', 'agility', 'temperament'];
const round = (v: number): number => Math.round(v);

function statBlock(key: keyof HorseStats, v: number, cap?: number): string {
  const st = S.stats[key];
  const capMark = cap ? `<s style="left:${Math.min(100, cap)}%"></s>` : '';
  return `<div class="stat stat-${key}"><div class="row">${iconLabel(st.icon, st.label)}<b>${round(v)}</b></div><div class="bar">${capMark}<i style="width:${v}%"></i></div></div>`;
}

/** Care meter: always "full bar = good". */
function careBlock(kind: 'energy' | 'tummy' | 'happy' | 'legs', v: number, key: string): string {
  const c = S.care[kind];
  const cls = v < 30 ? 'low' : v < 55 ? 'mid' : '';
  return `<div class="stat care-${kind}"><div class="row">${iconLabel(c.icon, c.label)}<b data-m="${key}">${round(v)}</b></div><div class="bar care ${cls}" data-mb="${key}"><i style="width:${v}%"></i></div></div>`;
}

function swatch(h: Pick<HorseSpec, 'coat' | 'mane' | 'pattern'>): string {
  const dapple = h.pattern === 'dapple' ? ' dapple' : '';
  return `<div class="swatch${dapple}" style="background-color:${h.coat};--mane:${h.mane}"></div>`;
}

export function starsHtml(r: number): string {
  let out = '';
  for (let i = 1; i <= 5; i++) out += `<i class="${r >= i - 0.25 ? 'on' : r >= i - 0.75 ? 'half' : ''}">★</i>`;
  return `<span class="stars">${out}</span>`;
}

const sexWord = (h: HorseSpec, baby = false): string =>
  baby ? (h.sex === 'stallion' ? S.sex.colt : S.sex.filly) : h.sex === 'stallion' ? S.sex.stallion : S.sex.mare;

export function taskLabel(ctx: Ctx, h: Horse): [string, string] {
  const T = S.status;
  if (h.task === 'resting') {
    if (h.injuryDays > 0) return [T.injured(h.injuryDays), 'bad'];
    if (h.growDays > 0) return [T.foal, ''];
    if (isPregnant(ctx, h)) return [T.inFoal, ''];
    return [h.restBoost > 0 ? T.resting : T.inStall, ''];
  }
  switch (h.task) {
    case 'toArena': {
      const v = structureById(ctx, h.arenaId);
      return [T.toVenue(v ? DEFS[v.kind].short : ''), 'moving'];
    }
    case 'training':
      return h.routeIdx < h.route.length ? [T.warmUp, 'training'] : [MODE_INFO[h.trainMode].label, 'training'];
    case 'toWash':
      return [T.toWash, 'moving'];
    case 'washing':
      return [T.washing, 'training'];
    case 'toPasture':
      return [T.toField, 'moving'];
    case 'grazing':
      return [(h.rollT ?? 0) > 0 ? T.rolling : T.grazing, 'field'];
    default:
      return [T.home, 'moving'];
  }
}

function badges(ctx: Ctx, h: Horse): string {
  const b: string[] = [];
  if (h.boarder) b.push(`<span class="tag boarder">${S.tags.visitor}</span>`);
  if (h.retired) b.push(`<span class="tag">${S.tags.retired}</span>`);
  if (h.growDays > 0) b.push(`<span class="tag foal">${S.tags.baby}</span>`);
  if (isPregnant(ctx, h)) b.push(`<span class="tag foal">${S.tags.babyComing}</span>`);
  if (h.injuryDays > 0) b.push(`<span class="tag bad">${S.tags.hurt}</span>`);
  if (h.unicorn) b.push(`<span class="tag tag-magic">${S.unicorn.tag}</span>`);
  return b.join('');
}

/** Tricks: learned ones can be shown off, others practised (three practices learn one). */
function trickRow(h: Horse): string {
  const T = S.tricks;
  return `<div class="trick-row"><span class="trick-label">${ICONS.sparkle}${T.title}</span>${TRICKS.map((t) => {
    const p = trickProgress(h, t);
    const known = p >= 100;
    const dots = [34, 68, 100].map((v) => `<i class="${p >= v ? 'on' : ''}"></i>`).join('');
    return `<button class="trick-chip ${known ? 'known' : ''}" data-act="${known ? 'trick-show' : 'trick-teach'}" data-id="${h.id}" data-trick="${t}" title="${known ? T.show : T.teach}">${T.name[t]}<span class="dots">${known ? ICONS.star : dots}</span></button>`;
  }).join('')}</div>`;
}

/** Personality chip (icon + word + what it means) and the best friend, if any. */
function traitRow(ctx: Ctx, h: Horse): string {
  const t = traitOf(h);
  const friend = h.bestFriend ? ctx.state.horses.find((x) => x.id === h.bestFriend) : undefined;
  return `<div class="trait-row"><span class="trait-chip t-${t}" title="${esc(S.traits.desc[t])}">${ICONS[TRAIT_ICON[t]] ?? ''}<b>${S.traits.name[t]}</b></span><span class="trait-desc">${S.traits.desc[t]}</span>${
    friend ? `<span class="friend-chip">${ICONS.heart}${esc(S.traits.bestFriend(friend.name))}</span>` : ''
  }</div>`;
}

const statGrid = (stats: HorseStats, cap?: HorseStats | null): string =>
  `<div class="stats">${STAT_KEYS.map((k) => statBlock(k, stats[k], cap?.[k])).join('')}</div>`;

// ------------------------------------------------------------------ market
export function renderMarket(ctx: Ctx): string {
  const st = ctx.state;
  const slot = freeStall(ctx);
  const M = S.market;
  let html = `<p class="panel-note">${M.note}</p>`;
  if (!slot) html += `<p class="why big">${hasKind(ctx, 'stable') ? M.full : M.noBarn}</p>`;
  if (!st.market.length) html += `<div class="empty">${ICONS.horse}<br/>${M.empty}</div>`;
  st.market.forEach((h, i) => {
    const afford = st.funds >= h.price;
    html += `<div class="card pop ${h.unicorn ? 'unicorn' : ''}">
      <div class="card-top">${h.unicorn ? `<div class="uni-ico">${ICONS.unicorn}</div>` : swatch(h)}<div><h3>${esc(h.name)} ${h.unicorn ? `<span class="tag tag-magic">${S.unicorn.tag}</span>` : ''}</h3><div class="meta">${h.unicorn ? S.unicorn.note : `<span class="type-chip t-${typeOf(h)}">${typeName(h)}</span> ${colorName(h)} ${sexWord(h)} · ${S.years(h.age)}<br/><i>${S.horseTypeNote[typeOf(h)]}</i>`}</div></div><div class="price">${fmtMoney(h.price)}</div></div>
      ${statGrid(h.stats)}
      <div class="actions"><button class="btn primary big" data-act="buy" data-id="${i}" ${!slot || !afford ? 'disabled' : ''}>${ICONS.heart}${M.buy(esc(h.name.split(' ')[0]))}</button>
      ${!afford ? `<span class="why">${M.poor}</span>` : ''}</div>
    </div>`;
  });
  return html;
}

// ------------------------------------------------------------------ roster
const VENUE_OPTS: VenuePref[] = ['auto', 'arena', 'jumping', 'dressage'];

/** Friendship hearts (0..5) and the favourite treat once found out. */
export function heartsRow(h: Horse): string {
  const n = heartsOf(h);
  const part = heartProgress(h);
  const B = S.bond;
  let hearts = '';
  for (let i = 0; i < 5; i++) hearts += `<span class="ht ${i < n ? 'on' : 'off'}">${ICONS.heart}</span>`;
  const fav = h.favKnown ? `<span class="fav-chip" title="${B.favourite}">${ICONS[favouriteTreat(h)] ?? ''}${B.treatName[favouriteTreat(h)]}</span>` : `<span class="meta">${B.favUnknown}</span>`;
  return `<div class="hearts-row" data-hearts="${h.id}"><span class="hearts" role="img" aria-label="${B.hearts(n)}" title="${B.howTo}">${hearts}</span>${n < 5 ? `<i class="bar care heart-bar" title="${B.howTo}"><i style="width:${Math.round(part * 100)}%"></i></i>` : ''}${fav}</div>`;
}

export function renderRoster(ctx: Ctx, ui: UIState): string {
  const st = ctx.state;
  const R = S.roster;
  if (!st.horses.length) return `<div class="empty">${ICONS.market}<br/>${R.empty}</div>`;
  const grooms = st.staff.some((s) => s.role === 'groom');
  let html = `<p class="panel-note">${R.note} ${grooms ? R.helpers : R.noHelpers}</p>`;
  for (const h of st.horses) {
    const [label, cls] = taskLabel(ctx, h);
    const stall = structureById(ctx, h.stableId);
    const clean = stall?.clean?.[h.stall];
    const own = !h.boarder;
    const baby = h.growDays > 0;
    html += `<div class="card ${h.id === ui.selectedHorse ? 'selected' : ''} ${h.boarder ? 'is-boarder' : ''} ${h.unicorn ? 'unicorn' : ''}" data-horse="${h.id}">
      <div class="card-top">${swatch(h)}<div><h3><button class="name-btn" data-act="rename" data-id="${h.id}" title="${S.naming.rename}" ${h.boarder ? 'disabled' : ''}>${esc(h.name)}</button> ${badges(ctx, h)}</h3><div class="meta"><span class="type-chip t-${typeOf(h)}" title="${S.horseTypeNote[typeOf(h)]}">${typeName(h)}</span> ${colorName(h)} ${sexWord(h, baby)}${baby ? '' : ` · ${S.years(h.age)}`} · ${R.sessions(h.sessions)}${h.wins ? ` · ${R.wins(h.wins)}` : ''}</div></div>
      <span class="status ${cls}" data-status="${h.id}">${label}</span></div>
      ${heartsRow(h)}
      ${h.boarder ? `<div class="owner">${R.visitor(esc(h.boarder.owner), fmtMoney(h.boarder.fee), round(h.boarder.satisfaction))}</div>` : ''}
      ${traitRow(ctx, h)}
      ${h.growDays > 0 || h.boarder ? '' : trickRow(h)}
      ${statGrid(h.stats, h.potential)}
      <div class="care-grid four">${careBlock('energy', h.energy, `e${h.id}`)}${careBlock('tummy', 100 - h.hunger, `h${h.id}`)}${careBlock('happy', h.morale, `m${h.id}`)}${careBlock('legs', 100 - h.fatigue, `f${h.id}`)}</div>
      <div class="meta clean-row">${ICONS.broom} ${S.care.clean} <b data-m="c${h.id}">${clean === undefined ? '-' : round(clean)}</b>%</div>
      <div class="actions">
        <button class="btn gold" data-act="care" data-id="${h.id}">${ICONS.heart}${S.cuddle.button}</button>
        <button class="btn gold" data-act="dress" data-id="${h.id}">${ICONS.hanger}${S.wardrobe.button}</button>
        <button class="btn gold" data-act="ride" data-id="${h.id}" ${h.boarder ? 'disabled' : ''}>${ICONS.ride}${S.ride.button}</button>
        <button class="btn" data-act="feed" data-id="${h.id}" title="${fmtMoney(EXTRA_FEED_COST)}">${ICONS.carrot}${R.feed}</button>
        <button class="btn" data-act="rest" data-id="${h.id}">${ICONS.moon}${R.rest}</button>
        <button class="btn primary" data-act="train" data-id="${h.id}" ${trainBlocker(ctx, h) ? 'disabled' : ''}>${ICONS.bolt}${R.train}</button>
        <button class="btn" data-act="field" data-id="${h.id}" ${h.task !== 'resting' || !hasKind(ctx, 'paddock') ? 'disabled' : ''}>${ICONS.paddock}${R.field}</button>
        <button class="btn" data-act="focus" data-id="${h.id}">${ICONS.select}${R.find}</button>
      </div>
      <div class="actions">
        <select class="sel" data-act="venue" data-id="${h.id}">${VENUE_OPTS.map((v) => `<option value="${v}" ${h.venuePref === v ? 'selected' : ''}>${S.venues[v]}</option>`).join('')}</select>
        <label class="switch"><input type="checkbox" data-act="schedule" data-id="${h.id}" ${h.scheduled ? 'checked' : ''}/><span class="knob"></span>${R.daily}</label>
      </div>
      <div class="actions small-row">${
        own
          ? `<span class="meta">${R.value(fmtMoney(horseValue(h)))}</span>
             ${!h.retired && !baby ? `<button class="btn small" data-act="retire" data-id="${h.id}" style="margin-left:auto">${R.retire}</button>` : '<span style="margin-left:auto"></span>'}
             <button class="btn small danger" data-act="sell" data-id="${h.id}">${R.sell}</button>`
          : `<span class="meta">${R.visitorNote}</span><button class="btn small danger" data-act="return" data-id="${h.id}" style="margin-left:auto">${R.sendHome}</button>`
      }</div>
    </div>`;
  }
  return html;
}

/** In-place refresh of meters/status so buttons keep hover/focus. */
export function refreshRoster(root: HTMLElement, ctx: Ctx): void {
  for (const h of ctx.state.horses) {
    const vals: [string, number][] = [
      [`e${h.id}`, h.energy],
      [`h${h.id}`, 100 - h.hunger],
      [`m${h.id}`, h.morale],
      [`f${h.id}`, 100 - h.fatigue],
    ];
    for (const [k, v] of vals) {
      const num = root.querySelector<HTMLElement>(`[data-m="${k}"]`);
      const bar = root.querySelector<HTMLElement>(`[data-mb="${k}"]`);
      if (num) num.textContent = String(round(v));
      if (bar) {
        bar.className = `bar care ${v < 30 ? 'low' : v < 55 ? 'mid' : ''}`;
        (bar.firstElementChild as HTMLElement).style.width = `${v}%`;
      }
    }
    const c = root.querySelector<HTMLElement>(`[data-m="c${h.id}"]`);
    const clean = structureById(ctx, h.stableId)?.clean?.[h.stall];
    if (c && clean !== undefined) c.textContent = String(round(clean));
    const s = root.querySelector<HTMLElement>(`[data-status="${h.id}"]`);
    if (s) {
      const [label, cls] = taskLabel(ctx, h);
      s.textContent = label;
      s.className = `status ${cls}`;
    }
    const hr = root.querySelector<HTMLElement>(`[data-hearts="${h.id}"]`);
    if (hr) {
      const html = heartsRow(h);
      if (hr.dataset.sig !== html.length + ':' + (h.bond ?? 0).toFixed(1) + (h.favKnown ? 'f' : '')) {
        hr.outerHTML = html;
        const n = root.querySelector<HTMLElement>(`[data-hearts="${h.id}"]`);
        if (n) n.dataset.sig = html.length + ':' + (h.bond ?? 0).toFixed(1) + (h.favKnown ? 'f' : '');
      }
    }
    const card = root.querySelector<HTMLElement>(`[data-horse="${h.id}"]`);
    if (card) {
      const bars = card.querySelectorAll<HTMLElement>('.stats .stat');
      bars.forEach((b, i) => {
        const v = h.stats[STAT_KEYS[i]];
        (b.querySelector('b') as HTMLElement).textContent = String(round(v));
        (b.querySelector('.bar > i') as HTMLElement).style.width = `${v}%`;
      });
    }
  }
}

// ------------------------------------------------------------------ staff
function skillStars(n: number): string {
  return `<span class="stars small">${'<i class="on">★</i>'.repeat(n)}${'<i>★</i>'.repeat(5 - n)}</span>`;
}

const ROLE_ICON: Record<StaffRole, string> = { groom: 'carrot', trainer: 'shows', vet: 'heart' };

export function renderStaff(ctx: Ctx): string {
  const st = ctx.state;
  const T = S.staff;
  const wages = st.staff.reduce((a, s) => a + s.wage, 0);
  const r = computeRating(ctx);
  let html = `<div class="card"><div class="summary">
    <span>${T.teamSize}</span><b>${st.staff.length}</b>
    <span>${T.pay}</span><b class="neg">-${fmtMoney(wages)}</b>
    <span>${T.cover}</span><b>${round(r.staff * 100)}%</b>
  </div><p class="panel-note" style="margin-top:6px">${T.note} ${hasKind(ctx, 'feedbarn') ? T.hayHave : T.hayTip}</p></div>`;
  html += `<h4 class="section-title">${T.team}</h4>`;
  if (!st.staff.length) html += `<div class="empty">${ICONS.staff}<br/>${T.nobody}</div>`;
  for (const s of st.staff) {
    html += `<div class="card staff-card"><div class="card-top"><div class="role-badge ${s.role}">${ICONS[ROLE_ICON[s.role]]}</div>
      <div><h3>${esc(s.name)}</h3><div class="meta">${ROLE_INFO[s.role].title} · ${skillStars(s.skill)}</div></div>
      <div class="price small">${fmtMoney(s.wage)}<span class="per">${T.perDay}</span></div></div>
      <div class="actions"><span class="status training" data-staff="${s.id}">${esc(describeStaff(ctx, s))}</span>
      <button class="btn small danger" data-act="fire" data-id="${s.id}" style="margin-left:auto">${T.fire}</button></div></div>`;
  }
  html += `<h4 class="section-title">${T.applicants}</h4>`;
  const roles: StaffRole[] = ['groom', 'trainer', 'vet'];
  for (const role of roles) {
    const cands = st.staffMarket.map((c, i) => ({ c, i })).filter((x) => x.c.role === role);
    html += `<div class="card"><div class="card-top"><div class="role-badge ${role}">${ICONS[ROLE_ICON[role]]}</div><div><h3>${ROLE_INFO[role].plural}</h3></div></div>
      <p class="panel-note" style="margin:6px 0">${ROLE_INFO[role].blurb}</p>`;
    if (!cands.length) html += `<div class="meta">${T.noneLeft}</div>`;
    for (const { c, i } of cands) {
      html += `<div class="applicant"><div><b>${esc(c.name)}</b><div class="meta">${skillStars(c.skill)} · ${fmtMoney(c.wage)}${T.perDay}</div></div>
        <button class="btn primary" data-act="hire" data-id="${i}" ${st.funds < c.wage * 2 ? 'disabled' : ''} title="${T.hireTip(fmtMoney(c.wage * 2))}">${T.hire}</button></div>`;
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
const TROPHY_COL = ['#ffc53d', '#cfd8dc', '#e0a070'];

/** Shows panel: the weekend shows, plus the everyday Talent show for horses that know tricks. */
export function renderShows(ctx: Ctx, ui: UIState): string {
  const main = renderShowsMain(ctx, ui);
  if (ui.showTab === 'trophies') return main;
  const T = S.tricks;
  const day = Math.floor(ctx.state.minutes / 1440) + 1;
  const stars = ctx.state.horses.filter((h) => !h.boarder && knownTricks(h).length);
  let html = `<div class="card talent-card"><h4 class="section-title" style="margin-top:0">${ICONS.sparkle}${T.talent}</h4><p class="panel-note">${T.talentNote}</p>`;
  if (!stars.length) html += `<p class="why">${T.talentNone}</p>`;
  for (const h of stars) {
    const done = h.talentDay === day;
    html += `<div class="card-top" style="margin-top:6px">${swatch(h)}<div><h3>${esc(h.name)}</h3><div class="meta">${knownTricks(h).map((t) => T.name[t]).join(', ')}</div></div>
      <button class="btn gold" style="margin-left:auto" data-act="talent" data-id="${h.id}" ${done || (h.task !== 'resting' && h.task !== 'grazing') ? 'disabled' : ''}>${ICONS.trophy}${done ? T.talentDone : T.talentGo}</button></div>`;
  }
  return main + html + '</div>';
}

function renderShowsMain(ctx: Ctx, ui: UIState): string {
  const st = ctx.state;
  const T = S.shows;
  const tabs = `<div class="seg tabs"><button data-act="showtab" data-id="enter" class="${ui.showTab === 'enter' ? 'on' : ''}">${T.tabEnter}</button><button data-act="showtab" data-id="trophies" class="${ui.showTab === 'trophies' ? 'on' : ''}">${T.tabCups(st.trophies.length)}</button></div>`;
  if (ui.showTab === 'trophies') {
    if (!st.trophies.length) return tabs + `<div class="empty">${ICONS.trophy}<br/>${T.emptyShelf}</div>`;
    let html = tabs + '<div class="cabinet">';
    for (const t of st.trophies.slice(0, 40)) {
      html += `<div class="trophy pop"><div class="cup" style="--c:${TROPHY_COL[t.placing - 1]}">${t.placing}</div>
        <div class="tt">${TIERS[t.tier].name}</div><div class="meta">${DISCIPLINES[t.discipline].name}</div><div class="meta">${esc(t.horse)} · ${S.ledger.day(t.day)}</div><div class="meta pos">${fmtMoney(t.prize)}</div></div>`;
    }
    return html + '</div>';
  }
  const wd = weekdayOf(st.minutes);
  const weekend = wd >= 5;
  const Tr = TIERS[ui.tier];
  const D = DISCIPLINES[ui.discipline];
  const discIcon: Record<Discipline, string> = { dressage: 'calm', jumping: 'hurdle', xc: 'speed' };
  let html = tabs + `<div class="card">
    <div class="seg big" style="margin-bottom:8px">${(Object.keys(DISCIPLINES) as Discipline[]).map((d) => `<button data-act="disc" data-id="${d}" class="${ui.discipline === d ? 'on' : ''}">${ICONS[discIcon[d]]}${DISCIPLINES[d].name}</button>`).join('')}</div>
    <div class="seg">${(Object.keys(TIERS) as Tier[]).map((t) => `<button data-act="tier" data-id="${t}" class="${ui.tier === t ? 'on' : ''}">${TIERS[t].name}${st.rating < TIERS[t].minRating ? ` ${ICONS.lock}` : ''}</button>`).join('')}</div>
    <div class="summary" style="margin-top:9px">
      <span>${T.fee}</span><b>${fmtMoney(Tr.fee)}</b>
      <span>${T.prizes}</span><b>${Tr.prizes.map((p) => fmtMoney(p)).join(' / ')}</b>
      <span>${T.needs}</span><b>${Tr.minRating ? T.needsStars(Tr.minRating) : T.anyone}</b>
    </div><p class="panel-note" style="margin-top:8px">${D.blurb} ${T.blurbTail}</p></div>`;
  if (!weekend) return html + `<div class="empty">${ICONS.sun}<br/>${T.noShow(WEEKDAYS[wd], 5 - wd)}</div>`;
  const own = st.horses.filter((h) => !h.boarder);
  if (!own.length) return html + `<div class="empty">${T.noHorses}</div>`;
  html += `<h4 class="section-title">${T.entries(Tr.name, D.name)}</h4>`;
  for (const h of own) {
    const why = eligibility(ctx, h, ui.tier);
    html += `<div class="card"><div class="card-top">${swatch(h)}<div><h3>${esc(h.name)}</h3><div class="meta">${T.form(performanceScore(h, ui.discipline), Tr.rival + st.reputation * 0.15)}</div></div>
      <button class="btn gold big" style="margin-left:auto" data-act="enter" data-id="${h.id}" ${why ? 'disabled' : ''}>${ICONS.trophy}${T.enter}</button></div>
      ${why ? `<div class="why" style="margin-top:6px">${why}</div>` : ''}</div>`;
  }
  return html;
}

// ------------------------------------------------------------------ breeding
function colourOdds(a: string, b: string): string {
  let seed = 7;
  const rand = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const counts = new Map<string, number>();
  for (let i = 0; i < 400; i++) {
    const c = phenotype(inherit(a, b, rand)).color;
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((x, y) => y[1] - x[1])
    .map(([c, n]) => `<span class="chip">${c} ${round(n / 4)}%</span>`)
    .join(' ');
}

export function renderBreeding(ctx: Ctx, ui: UIState): string {
  const st = ctx.state;
  const B = S.breeding;
  if (!hasKind(ctx, 'breeding')) {
    const unlocked = breedingUnlocked(ctx);
    return `<div class="card locked-card"><div class="big-icon">${unlocked ? ICONS.breeding : ICONS.lock}</div><h3>${unlocked ? B.buildTitle : B.lockedTitle}</h3>
      <p class="panel-note">${unlocked ? B.build(fmtMoney(DEFS.breeding.cost)) : B.locked(st.rating.toFixed(1))}</p></div>`;
  }
  const own = st.horses.filter((h) => !h.boarder && h.growDays === 0);
  const pick = (sex: 'mare' | 'stallion', sel: number, act: string): string => {
    const list = own.filter((h) => h.sex === sex);
    if (!list.length) return `<div class="meta">${sex === 'mare' ? B.noMum : B.noDad}</div>`;
    return list
      .map((h) => {
        const why = breedBlocker(ctx, h);
        const avg = (h.stats.stamina + h.stats.speed + h.stats.agility + h.stats.temperament) / 4;
        return `<button class="pick ${sel === h.id ? 'on' : ''}" data-act="${act}" data-id="${h.id}" ${why ? 'disabled' : ''}>${swatch(h)}<span><b>${esc(h.name)}</b><span class="meta">${colorName(h)} · ${B.avg(avg)}${h.retired ? ` · ${B.retired}` : ''}</span>${why ? `<span class="why">${esc(why)}</span>` : ''}</span></button>`;
      })
      .join('');
  };
  const mare = st.horses.find((h) => h.id === ui.mare);
  const sire = st.horses.find((h) => h.id === ui.sire);
  let html = `<p class="panel-note">${B.note}</p>
    <h4 class="section-title">${B.mum}</h4><div class="picks">${pick('mare', ui.mare, 'mare')}</div>
    <h4 class="section-title">${B.dad}</h4><div class="picks">${pick('stallion', ui.sire, 'sire')}</div>`;
  if (mare && sire) {
    const pot = {} as HorseStats;
    for (const k of STAT_KEYS) pot[k] = ((mare.stats[k] + sire.stats[k]) / 2) * 1.08;
    html += `<div class="card pop"><h3>${ICONS.heart} ${B.pair(esc(mare.name), esc(sire.name))}</h3>
      <div class="meta" style="margin-top:6px">${B.babyStats}</div>${statGrid(pot)}
      <div class="meta" style="margin-top:8px">${B.colours}</div><div class="chips">${colourOdds(mare.genes ?? '', sire.genes ?? '')}</div>
      <div class="actions"><button class="btn gold big" data-act="breed" ${st.funds < BREEDING_FEE ? 'disabled' : ''}>${ICONS.breeding}${B.go(fmtMoney(BREEDING_FEE))}</button></div></div>`;
  }
  if (st.pregnancies.length) {
    html += `<h4 class="section-title">${B.expecting}</h4>`;
    for (const p of st.pregnancies) {
      const m = st.horses.find((h) => h.id === p.mareId);
      html += `<div class="ledger-row"><span class="t">${ICONS.heart} ${esc(m?.name ?? '?')} + ${esc(p.sire.name)}</span><span class="a">${B.due(Math.max(0, p.dueDay - dayOf(st.minutes)))}</span></div>`;
    }
  }
  const foals = st.horses.filter((h) => h.growDays > 0);
  if (foals.length) {
    html += `<h4 class="section-title">${B.foals}</h4>`;
    for (const f of foals) {
      html += `<div class="ledger-row"><span class="t">${swatch(f)} ${esc(f.name)} · ${colorName(f)} ${sexWord(f, true)}</span><span class="a">${B.growing(f.growDays)}</span></div>`;
    }
  }
  return html;
}

// ------------------------------------------------------------------ facility
export function renderFacility(ctx: Ctx): string {
  const st = ctx.state;
  const F = S.facility;
  const r = computeRating(ctx);
  const row = (icon: string, label: string, v: number, tip: string): string =>
    `<div class="stat"><div class="row">${iconLabel(icon, label)}<b>${round(v * 100)}%</b></div><div class="bar care ${v < 0.3 ? 'low' : v < 0.55 ? 'mid' : ''}"><i style="width:${v * 100}%"></i></div><div class="tip">${tip}</div></div>`;
  let html = `<div class="card rating-card"><div class="big-stars">${starsHtml(st.rating)}</div>
    <div class="meta">${F.stars(st.rating.toFixed(1), r.stars.toFixed(1))}</div>
    <div class="breakdown">
      ${row('broom', F.clean, r.cleanliness, F.cleanTip)}
      ${row('heart', F.care, r.care, F.careTip)}
      ${row('trophy', F.wins, r.wins, F.winsTip)}
      ${row('staff', F.staff, r.staff, F.staffTip)}
      ${row('stable', F.amenities, r.facilities, F.amenitiesTip)}
    </div>
    <p class="panel-note">${F.unlocks}</p></div>
    <div class="card"><div class="summary">
      <span>${F.fame}</span><b>${round(st.reputation)}</b>
      <span>${F.grass}</span><b>${round(st.pastureHealth)}%</b>
      <span>${F.weather}</span><b>${st.weather.auto ? S.weather.auto : WEATHER_LABEL[st.weather.kind]}</b>
    </div></div>`;
  void RATING_WEIGHTS;
  const boarders = st.horses.filter((h) => h.boarder);
  html += `<h4 class="section-title">${F.visitors}</h4>`;
  if (!boarders.length) html += `<div class="empty">${st.rating < 1.5 ? F.noVisitorsLow : F.noVisitors}</div>`;
  for (const h of boarders) {
    const b = h.boarder!;
    html += `<div class="ledger-row"><span class="t"><b>${esc(b.owner)}</b> · ${esc(h.name)}</span><span class="a pos">${fmtMoney(b.fee)}${S.staff.perDay}</span><span class="a ${b.satisfaction < 40 ? 'neg' : ''}" style="width:84px;text-align:right">${F.happyPct(round(b.satisfaction))}</span></div>`;
  }
  return html;
}

// ------------------------------------------------------------------ ledger
export function renderLedger(ctx: Ctx): string {
  const b = estimateDaily(ctx);
  const L = S.ledger;
  let html = `<div class="card"><div class="summary big">
    <span>${ICONS.carrot} ${hasKind(ctx, 'feedbarn') ? L.foodDiscount : L.food}</span><b class="neg">-${fmtMoney(b.feed)}</b>
    <span>${ICONS.staff} ${L.pay}</span><b class="neg">-${fmtMoney(b.wages)}</b>
    <span>${ICONS.stable} ${L.bills}</span><b class="neg">-${fmtMoney(b.upkeep)}</b>
    <span>${ICONS.arena} ${L.lessons}</span><b class="pos">+${fmtMoney(b.lessons)}</b>
    <span>${ICONS.horse} ${L.visitors}</span><b class="pos">+${fmtMoney(b.boarding)}</b>
    <span class="total">${L.net}</span><b class="total ${b.net >= 0 ? 'pos' : 'neg'}">${b.net >= 0 ? '+' : ''}${fmtMoney(b.net)}</b>
  </div><p class="panel-note" style="margin-top:6px">${L.note}</p></div>
  <h4 class="section-title">${L.history}</h4>`;
  if (!ctx.state.log.length) html += `<div class="empty">${L.none}</div>`;
  for (const e of ctx.state.log.slice(0, 40)) {
    html += `<div class="ledger-row"><span class="d">${L.day(e.day)}</span><span class="t">${esc(e.text)}</span><span class="a ${e.amount >= 0 ? 'pos' : 'neg'}">${e.amount ? (e.amount > 0 ? '+' : '') + fmtMoney(e.amount) : ''}</span></div>`;
  }
  return html;
}

// ------------------------------------------------------------------ settings
export function renderSettings(s: Settings, ctx: Ctx): string {
  const w = ctx.state.weather;
  const wmode = w.auto ? 'auto' : w.kind;
  const T = S.settings;
  const wIcon = { clear: 'sun', overcast: 'cloud', rain: 'rain', auto: 'auto' } as const;
  return `<div class="card"><h4 class="section-title" style="margin-top:0">${T.gfx}</h4>
    <div class="seg big" style="margin-top:8px"><button data-act="quality" data-id="performance" class="${s.quality === 'performance' ? 'on' : ''}">${ICONS.speed}${T.fast}</button><button data-act="quality" data-id="ultra" class="${s.quality === 'ultra' ? 'on' : ''}">${ICONS.sparkle}${T.fancy}</button></div>
    <p class="panel-note" style="margin-top:8px">${T.gfxNote}</p></div>
    <div class="card"><h4 class="section-title" style="margin-top:0">${T.weather}</h4>
    <div class="seg big" style="margin-top:8px">${(['clear', 'overcast', 'rain', 'auto'] as const).map((k) => `<button data-act="weather" data-id="${k}" class="${wmode === k ? 'on' : ''}">${ICONS[wIcon[k]]}${S.weather[k]}</button>`).join('')}</div>
    <p class="panel-note" style="margin-top:8px">${T.weatherNote}</p></div>
    <div class="card"><h4 class="section-title" style="margin-top:0">${T.sound}</h4>
    <div class="actions"><label class="switch" style="margin-left:0"><input type="checkbox" data-act="mute" ${s.muted ? '' : 'checked'}/><span class="knob"></span>${T.soundOn}</label>
    <input type="range" class="vol" style="width:140px;margin-left:auto" min="0" max="100" value="${round(s.volume * 100)}" data-act="volume"/></div>
    <div class="actions"><span class="il">${ICONS.music}<span>${T.music}</span></span><input type="range" class="vol" style="width:140px;margin-left:auto" min="0" max="100" value="${round(s.music * 100)}" data-act="music"/></div></div>
    ${canSpeak() ? `<div class="card"><div class="actions" style="margin-top:0"><label class="switch" style="margin-left:0"><input type="checkbox" data-act="readaloud" ${s.readAloud ? 'checked' : ''}/><span class="knob"></span>${S.speak.setting}</label></div><p class="panel-note" style="margin-top:6px">${S.speak.settingNote}</p></div>` : ''}
    <div class="card"><h4 class="section-title" style="margin-top:0">${S.textSize.title}</h4>
    <div class="seg big" style="margin-top:8px"><button data-act="textsize" data-id="normal" class="${s.textSize !== 'big' ? 'on' : ''}">Aa ${S.textSize.normal}</button><button data-act="textsize" data-id="big" class="${s.textSize === 'big' ? 'on' : ''}"><b style="font-size:1.3em">Aa</b> ${S.textSize.big}</button></div>
    <div class="actions"><label class="switch" style="margin-left:0"><input type="checkbox" data-act="bigbuttons" ${s.bigButtons ? 'checked' : ''}/><span class="knob"></span>${S.bigButtons.setting}</label></div><p class="panel-note" style="margin-top:6px">${S.bigButtons.note}</p></div>
    <div class="card"><div class="actions" style="margin-top:0"><label class="switch" style="margin-left:0"><input type="checkbox" data-act="calm" ${s.calmMotion ? 'checked' : ''}/><span class="knob"></span>${S.calm.setting}</label></div><p class="panel-note" style="margin-top:6px">${S.calm.note}</p>
    <div class="actions"><label class="switch" style="margin-left:0"><input type="checkbox" data-act="lefthand" ${s.leftHanded ? 'checked' : ''}/><span class="knob"></span>${S.leftHanded.setting}</label></div><p class="panel-note" style="margin-top:6px">${S.leftHanded.note}</p></div>
    <div class="card"><h4 class="section-title" style="margin-top:0">${T.game}</h4>
    <div class="actions"><button class="btn primary" data-act="save">${ICONS.save}${T.save}</button><button class="btn" data-act="guide">${ICONS.star}${T.guide}</button><button class="btn danger" data-act="newgame">${T.newGame}</button></div>
    <p class="panel-note" style="margin-top:6px">${T.autosave}</p></div>
    <div class="card help"><h4 class="section-title" style="margin-top:0">${T.controls}</h4>
    <span class="kbd">W</span><span class="kbd">A</span><span class="kbd">S</span><span class="kbd">D</span> or drag: move around<br/>
    Scroll or pinch: zoom · <span class="kbd">Q</span> <span class="kbd">E</span>: turn the view<br/>
    <span class="kbd">R</span>: turn a building · <span class="kbd">Esc</span>: stop building<br/>
    <span class="kbd">Space</span>: pause · <span class="kbd">1</span> <span class="kbd">2</span>: normal / fast<br/>
    <span class="kbd">Tab</span>: move between buttons · <span class="kbd">Enter</span>: press · <span class="kbd">Esc</span>: close</div>`;
}

