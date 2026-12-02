/**
 * Colourful, chunky illustrated icons (inline SVG, drawn for this game). Every icon uses a dark
 * brown outline and bright fills so it reads at a glance, even for players who can't read yet.
 */
const O = '#4a2f1d'; // outline
const svg = (body: string, size = 30): string =>
  `<svg class="ico" width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true" stroke="${O}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round">${body}</svg>`;

const HORSE_HEAD = `<path d="M10 28c-1-5 0-9 3-12l-1-4 2-6 3 4c4 0 8 3 10 8 1 2 0 4-2 4l-4-1-2 2v5z" fill="#c8743a"/><path d="M14 6l-1 7 3-1 1-4z" fill="#5a2e14"/><path d="M14 9c2 2 2 7 0 11" fill="none" stroke="#5a2e14" stroke-width="3"/><circle cx="20" cy="13" r="1.3" fill="${O}" stroke="none"/><path d="M25 19.5l1.5.3" stroke="${O}"/>`;

export const ICONS: Record<string, string> = {
  select: svg(`<path d="M8 5l14 9-6 1.6 4 7.4-3 1.6-4-7.4L9 21z" fill="#fff6dd"/>`),
  build: svg(`<rect x="13" y="13" width="5" height="16" rx="1.5" fill="#c98a4b" transform="rotate(-40 15.5 21)"/><path d="M6 9l8-5 6 4-3 3-4-2-4 4z" fill="#9aa6ad"/>`),
  path: svg(`<path d="M6 29c2-7 12-6 12-12S10 10 12 3h8c-2 6 6 8 6 14s-9 6-10 12z" fill="#d6a46b"/><circle cx="14" cy="22" r="1" fill="${O}" stroke="none"/><circle cx="19" cy="10" r="1" fill="${O}" stroke="none"/>`),
  demolish: svg(`<rect x="5" y="15" width="18" height="9" rx="2" fill="#ffc53d"/><circle cx="9" cy="26" r="2.6" fill="#555"/><circle cx="19" cy="26" r="2.6" fill="#555"/><path d="M23 18l5-4v10h-5" fill="#9aa6ad"/><rect x="8" y="10" width="7" height="6" rx="1" fill="#8fd3ff"/>`),
  market: svg(HORSE_HEAD + `<circle cx="7" cy="9" r="4" fill="#ffd34d"/><path d="M7 7v4M5.5 9h3" stroke="${O}"/>`),
  horse: svg(HORSE_HEAD),
  roster: svg(`<rect x="6" y="4" width="20" height="25" rx="3" fill="#fff6dd"/><rect x="12" y="2" width="8" height="5" rx="2" fill="#ff8a65"/><path d="M10 13h12M10 18h12M10 23h8" stroke="#9c6b44" stroke-width="2"/>`),
  staff: svg(`<circle cx="12" cy="10" r="4.5" fill="#ffcc99"/><path d="M4 28c0-6 4-10 8-10s8 4 8 10z" fill="#4caf50"/><circle cx="22" cy="12" r="3.8" fill="#e0a070"/><path d="M15 28c1-5 4-8 7-8s6 3 6 8z" fill="#42a5f5"/><path d="M7.5 8.5c1-4 8-4 9 0z" fill="#3e7d3a"/>`),
  shows: svg(`<path d="M9 4h14v7a7 7 0 0 1-14 0z" fill="#ffc53d"/><path d="M9 7H5a4 4 0 0 0 4 6M23 7h4a4 4 0 0 1-4 6" fill="none"/><path d="M14 18h4v5h-4z" fill="#ffc53d"/><rect x="9" y="23" width="14" height="5" rx="1.5" fill="#a0673a"/><path d="M14 9l2-2 2 2" fill="none" stroke="#fff6dd"/>`),
  trophy: svg(`<path d="M9 4h14v7a7 7 0 0 1-14 0z" fill="#ffc53d"/><path d="M9 7H5a4 4 0 0 0 4 6M23 7h4a4 4 0 0 1-4 6" fill="none"/><path d="M14 18h4v5h-4z" fill="#ffc53d"/><rect x="9" y="23" width="14" height="5" rx="1.5" fill="#a0673a"/>`),
  breeding: svg(`<path d="M16 28S4 21 4 12a6 6 0 0 1 12-2 6 6 0 0 1 12 2c0 9-12 16-12 16z" fill="#ff7aa2"/><path d="M11 11c1-2 3-2 4 0" fill="none" stroke="#fff" stroke-width="2"/>`),
  ledger: svg(`<ellipse cx="16" cy="18" rx="11" ry="8.5" fill="#ff9bb8"/><circle cx="25" cy="15" r="3" fill="#ff9bb8"/><circle cx="25.5" cy="15" r=".9" fill="${O}" stroke="none"/><path d="M9 25l-1 4M21 25l1 4" stroke-width="3"/><rect x="13" y="9" width="6" height="2" rx="1" fill="${O}" stroke="none"/><circle cx="12" cy="17" r="1" fill="${O}" stroke="none"/><path d="M6 13l-2-3" />`),
  // buildings
  stable: svg(`<path d="M3 15L16 5l13 10" fill="#d9483b"/><rect x="6" y="14" width="20" height="14" fill="#e85d4a"/><rect x="12" y="18" width="8" height="10" fill="#fff6dd"/><path d="M12 18l8 10M20 18l-8 10" stroke="#d9483b" stroke-width="1.6"/><path d="M3 15L16 5l13 10" fill="none" stroke="#fff6dd" stroke-width="2"/>`),
  arena: svg(`<rect x="3" y="9" width="26" height="17" rx="3" fill="#f3d9a4"/><path d="M3 14h26M3 20h26" stroke="#fff" stroke-width="2"/><rect x="3" y="9" width="26" height="17" rx="3" fill="none"/><circle cx="11" cy="17" r="2" fill="#c8743a" stroke="none"/>`),
  feedbarn: svg(`<path d="M4 14l12-9 12 9" fill="#d9483b"/><rect x="6" y="13" width="20" height="15" fill="#ffd34d"/><rect x="9" y="18" width="14" height="10" rx="1" fill="#e8b23a"/><path d="M9 21h14M9 24h14" stroke="#c48d1f"/>`),
  washbay: svg(`<rect x="5" y="17" width="22" height="10" rx="3" fill="#8fd3ff"/><circle cx="11" cy="12" r="3" fill="#cfefff"/><circle cx="18" cy="9" r="4" fill="#cfefff"/><circle cx="23" cy="14" r="2.4" fill="#cfefff"/><path d="M9 21h14" stroke="#fff" stroke-width="2"/>`),
  jumping: svg(`<rect x="4" y="9" width="3" height="19" rx="1" fill="#fff"/><rect x="25" y="9" width="3" height="19" rx="1" fill="#fff"/><rect x="5" y="12" width="22" height="3" rx="1.5" fill="#e85d4a"/><rect x="5" y="18" width="22" height="3" rx="1.5" fill="#42a5f5"/><path d="M2 28h28" />`),
  dressage: svg(`<path d="M2 13L16 5l14 8" fill="#42a5f5"/><path d="M5 12v16M27 12v16" stroke-width="2.4"/><rect x="7" y="22" width="18" height="5" rx="1" fill="#f3d9a4"/><path d="M12 19l3-3 3 3 3-3" fill="none" stroke="#ff7aa2" stroke-width="2"/>`),
  lock: svg(`<rect x="7" y="14" width="18" height="14" rx="3" fill="#ffc53d"/><path d="M11 14v-4a5 5 0 0 1 10 0v4" fill="none" stroke-width="2.6"/><circle cx="16" cy="21" r="2" fill="${O}" stroke="none"/>`, 18),
  music: svg(`<path d="M12 24V7l14-3v17" fill="none" stroke-width="2.4"/><ellipse cx="9" cy="24" rx="4" ry="3.2" fill="#b388ff"/><ellipse cx="23" cy="21" rx="4" ry="3.2" fill="#ff7aa2"/>`, 22),
  paddock: svg(`<rect x="3" y="8" width="26" height="19" rx="3" fill="#8bd46a"/><path d="M3 14h26M3 21h26" stroke="#fff" stroke-width="2.2"/><path d="M7 8v19M16 8v19M25 8v19" stroke="#fff" stroke-width="2.2"/><rect x="3" y="8" width="26" height="19" rx="3" fill="none"/>`),
  // decorations
  bench: svg(`<rect x="4" y="13" width="24" height="5" rx="2" fill="#c98a4b"/><rect x="4" y="7" width="24" height="4" rx="2" fill="#c98a4b"/><path d="M7 18v8M25 18v8" stroke-width="2.6"/>`),
  lamppost: svg(`<path d="M16 12v16" stroke-width="2.6"/><rect x="11" y="4" width="10" height="9" rx="3" fill="#ffe28a"/><path d="M10 29h12" stroke-width="2.6"/>`),
  flowerbed: svg(`<path d="M8 28v-8M16 28V14M24 28v-9" stroke="#4caf50" stroke-width="2.4"/><circle cx="8" cy="18" r="4" fill="#ff7aa2"/><circle cx="16" cy="11" r="4.5" fill="#ffd34d"/><circle cx="24" cy="17" r="4" fill="#b388ff"/>`),
  bunting: svg(`<path d="M3 7c8 5 18 5 26 0" fill="none" stroke-width="2"/><path d="M6 9l3 9 3-8z" fill="#ff5c8a"/><path d="M14 11l2.5 9 2.5-9z" fill="#ffd34d"/><path d="M21 10l3 8 3-9z" fill="#42a5f5"/>`),
  pumpkins: svg(`<ellipse cx="16" cy="20" rx="11" ry="8" fill="#ff8a3d"/><path d="M16 12v-5" stroke="#4caf50" stroke-width="3"/><path d="M11 13c-1 4-1 10 1 14M21 13c1 4 1 10-1 14" fill="none" stroke="#c4591d"/>`),
  trough: svg(`<path d="M3 13h26l-3 11H6z" fill="#9aa6ad"/><path d="M6 15h20" stroke="#42a5f5" stroke-width="3"/>`),
  // HUD
  coin: svg(`<circle cx="16" cy="16" r="12" fill="#ffc53d"/><circle cx="16" cy="16" r="8.5" fill="#ffd96b" stroke="#e0a21f"/><path d="M18.5 12.5c-.7-1-1.7-1.4-2.7-1.4-1.5 0-2.6.8-2.6 2s1.1 1.7 2.6 2.1 2.7.9 2.7 2.2-1.2 2.1-2.7 2.1c-1.1 0-2.1-.5-2.8-1.4M16 9.5v1.6M16 19.5v1.6" fill="none"/>`),
  star: svg(`<path d="M16 3l3.8 8 8.7 1.2-6.3 6 1.6 8.6L16 22.6 8.2 26.8l1.6-8.6-6.3-6 8.7-1.2z" fill="#ffd34d"/><circle cx="12" cy="13" r="1.3" fill="#fff" stroke="none"/>`),
  sun: svg(`<circle cx="16" cy="16" r="7" fill="#ffd34d"/><path d="M16 2v4M16 26v4M2 16h4M26 16h4M6 6l3 3M23 23l3 3M6 26l3-3M23 9l3-3" stroke="#f5a623" stroke-width="2.4"/>`),
  moon: svg(`<path d="M24 20A10 10 0 1 1 13 5a8 8 0 0 0 11 15z" fill="#fff1a8"/><circle cx="12" cy="14" r="1.3" fill="#e8d47a" stroke="none"/>`),
  cloud: svg(`<path d="M9 25h15a6 6 0 0 0 .5-12 8 8 0 0 0-15.4 2A5 5 0 0 0 9 25z" fill="#f2f6fa"/>`),
  rain: svg(`<path d="M9 19h15a6 6 0 0 0 .5-12 8 8 0 0 0-15.4 2A5 5 0 0 0 9 19z" fill="#dfe8f0"/><path d="M11 23l-1.5 4M17 23l-1.5 4M23 23l-1.5 4" stroke="#42a5f5" stroke-width="2.4"/>`),
  auto: svg(`<circle cx="12" cy="12" r="6" fill="#ffd34d"/><path d="M12 28h13a5 5 0 0 0 .4-10 6.5 6.5 0 0 0-12.5 1.6A4.2 4.2 0 0 0 12 28z" fill="#f2f6fa"/>`),
  pause: svg(`<rect x="8" y="6" width="6" height="20" rx="2" fill="#fff6dd"/><rect x="18" y="6" width="6" height="20" rx="2" fill="#fff6dd"/>`, 22),
  play: svg(`<path d="M9 5l17 11L9 27z" fill="#8bd46a"/>`, 22),
  fast: svg(`<path d="M4 6l12 10L4 26zM16 6l12 10-12 10z" fill="#ffc53d"/>`, 22),
  sound: svg(`<path d="M5 12h5l7-6v20l-7-6H5z" fill="#fff6dd"/><path d="M21 11a6 6 0 0 1 0 10M24 7a11 11 0 0 1 0 18" fill="none" stroke="#fff6dd" stroke-width="2.2"/>`, 24),
  mute: svg(`<path d="M5 12h5l7-6v20l-7-6H5z" fill="#fff6dd"/><path d="M21 12l7 8M28 12l-7 8" stroke="#ff8a80" stroke-width="2.6"/>`, 24),
  gear: svg(`<path d="M16 4l2.5 3.3 4-1 .7 4 3.8 1.6-1.8 3.6 1.8 3.6-3.8 1.6-.7 4-4-1L16 28l-2.5-3.3-4 1-.7-4L5 20.1l1.8-3.6L5 12.9l3.8-1.6.7-4 4 1z" fill="#cfd8dc"/><circle cx="16" cy="16" r="4" fill="#fff6dd"/>`, 24),
  save: svg(`<rect x="5" y="5" width="22" height="22" rx="3" fill="#42a5f5"/><rect x="9" y="5" width="13" height="8" fill="#fff6dd"/><rect x="9" y="17" width="14" height="10" rx="1" fill="#e3f2fd"/>`, 24),
  warn: svg(`<path d="M16 4l13 23H3z" fill="#ffd34d"/><path d="M16 12v7" stroke-width="3"/><circle cx="16" cy="23" r="1.4" fill="${O}" stroke="none"/>`, 22),
  sad: svg(`<circle cx="16" cy="16" r="12" fill="#ffd34d"/><circle cx="12" cy="13" r="1.4" fill="${O}" stroke="none"/><circle cx="20" cy="13" r="1.4" fill="${O}" stroke="none"/><path d="M11 22c3-3 7-3 10 0" fill="none"/>`, 22),
  // stats & care
  muscle: svg(`<path d="M5 22c0-6 3-9 6-9l2-6 5 2-2 4c5 0 10 3 10 9 0 3-3 5-8 5H9c-2 0-4-2-4-5z" fill="#ffb27a"/><path d="M14 18c2 1 5 1 6-1" fill="none"/>`, 20),
  speed: svg(`<path d="M4 10h12M2 16h16M6 22h10" stroke="#42a5f5" stroke-width="2.6"/><path d="M18 8l10 8-10 8z" fill="#8fd3ff"/>`, 20),
  hurdle: svg(`<rect x="5" y="10" width="3" height="18" rx="1" fill="#fff"/><rect x="24" y="10" width="3" height="18" rx="1" fill="#fff"/><rect x="5" y="14" width="22" height="3.5" rx="1.5" fill="#e85d4a"/><path d="M9 9c3-6 11-6 14 0" fill="none" stroke="#8bd46a" stroke-width="2.2" stroke-dasharray="2 2"/>`, 20),
  calm: svg(`<circle cx="16" cy="16" r="12" fill="#b6e3a8"/><path d="M10 14c1-1.5 3-1.5 4 0M18 14c1-1.5 3-1.5 4 0M11 20c3 3 7 3 10 0" fill="none"/>`, 20),
  bolt: svg(`<path d="M18 2L6 18h8l-2 12 12-16h-8z" fill="#ffd34d"/>`, 20),
  apple: svg(`<path d="M16 9c-4-3-11-1-11 7 0 6 4 12 8 12 2 0 2-1 3-1s1 1 3 1c4 0 8-6 8-12 0-8-7-10-11-7z" fill="#ff5c5c"/><path d="M16 9c0-3 1-5 3-6" fill="none"/><path d="M17 6c2-2 5-2 6 0-2 2-4 2-6 0z" fill="#6cc04a"/><ellipse cx="11" cy="14" rx="2" ry="3" fill="#fff" opacity=".5" stroke="none"/>`, 20),
  sugar: svg(`<path d="M7 12l9-4 9 4v10l-9 4-9-4z" fill="#ffffff"/><path d="M7 12l9 4 9-4M16 16v10" fill="none"/><path d="M16 16l9-4v10l-9 4z" fill="#e9eef5"/><circle cx="12" cy="13" r=".8" fill="#c9d3df" stroke="none"/><circle cx="19" cy="20" r=".8" fill="#c9d3df" stroke="none"/><circle cx="11" cy="19" r=".8" fill="#c9d3df" stroke="none"/>`, 20),
  carrot: svg(`<path d="M7 27c1-6 7-14 12-17l3 3c-3 5-11 11-15 14z" fill="#ff8a3d"/><path d="M20 9c0-3 1-5 3-6M22 11c3 0 5-1 6-3M21 10c2-2 4-2 6-1" stroke="#4caf50" stroke-width="2.2"/><path d="M11 21l2 1M14 17l2 1" stroke="#c4591d"/>`, 20),
  coop: svg(`<path d="M4 15L16 6l12 9" fill="#4f7f5a"/><rect x="7" y="14" width="18" height="13" fill="#e86a4c"/><ellipse cx="16" cy="21" rx="5" ry="4.5" fill="#fbf6ec"/><circle cx="18" cy="19" r="1" fill="#4a2f1d" stroke="none"/><path d="M15 15.5l1-2 1 2" fill="#e23b3b"/>`, 20),
  goatpen: svg(`<ellipse cx="16" cy="18" rx="9" ry="7" fill="#efe9dc"/><path d="M10 12c-2-4-5-5-6-4M22 12c2-4 5-5 6-4" fill="none" stroke-width="2.2"/><circle cx="12.5" cy="17" r="1.3" fill="#4a2f1d" stroke="none"/><circle cx="19.5" cy="17" r="1.3" fill="#4a2f1d" stroke="none"/><path d="M14 23q2 1.5 4 0M16 24v4" fill="none"/>`, 20),
  hutch: svg(`<ellipse cx="16" cy="21" rx="9" ry="7" fill="#d9c4a8"/><ellipse cx="12" cy="8" rx="2.6" ry="7" fill="#e8d6be"/><ellipse cx="20" cy="8" rx="2.6" ry="7" fill="#e8d6be"/><circle cx="13" cy="20" r="1.3" fill="#4a2f1d" stroke="none"/><circle cx="19" cy="20" r="1.3" fill="#4a2f1d" stroke="none"/><circle cx="16" cy="23" r="1.2" fill="#ff8fb1" stroke="none"/>`, 20),
  duckpond: svg(`<ellipse cx="16" cy="24" rx="13" ry="5" fill="#4e93b8"/><ellipse cx="15" cy="19" rx="8" ry="5" fill="#ffd23d"/><circle cx="20" cy="12" r="4.5" fill="#ffd23d"/><path d="M24 12l4 1-4 1.5z" fill="#f29a26"/><circle cx="21" cy="11" r="1" fill="#4a2f1d" stroke="none"/>`, 20),
  egg: svg(`<ellipse cx="16" cy="18" rx="8" ry="10" fill="#fff4dc"/><ellipse cx="13" cy="14" rx="2" ry="3" fill="#fff" stroke="none"/>`, 20),
  paint: svg(`<path d="M6 22c0-8 6-15 13-15 6 0 9 4 9 8 0 3-2 4-4 4h-3c-2 0-3 2-2 4 1 3-1 5-4 5-5 0-9-2-9-6z" fill="#fff6dd"/><circle cx="12" cy="17" r="2.2" fill="#ff5c8a"/><circle cx="16" cy="12" r="2.2" fill="#ffd23d"/><circle cx="22" cy="12" r="2.2" fill="#4db6ff"/><circle cx="12" cy="23" r="2.2" fill="#7ee07a"/>`, 20),
  letter: svg(`<rect x="3" y="8" width="26" height="18" rx="3" fill="#fff6dd"/><path d="M3 10l13 9 13-9" fill="none"/><path d="M16 16.5c-2-2-5-1-5 1.5 0 2.5 5 5 5 5s5-2.5 5-5c0-2.5-3-3.5-5-1.5z" fill="#ff5c8a" stroke="none"/>`, 20),
  goldshoe: svg(`<path d="M9 27c-4-5-5-12-2-17 2-4 5-6 9-6s7 2 9 6c3 5 2 12-2 17" fill="none" stroke="#4a2f1d" stroke-width="7" stroke-linecap="round"/><path d="M9 27c-4-5-5-12-2-17 2-4 5-6 9-6s7 2 9 6c3 5 2 12-2 17" fill="none" stroke="#ffcf3d" stroke-width="3.6" stroke-linecap="round"/>`, 20),
  ride: svg(`<path d="M6 27c-1-5 0-8 3-11l-1-4 2-5 3 4c4 0 8 3 10 7 1 2 0 3-2 3l-4-1-2 2v5z" fill="#c8743a"/><path d="M12 13c2-3 6-4 8-2l-1 5h-6z" fill="#ff7aa2"/><circle cx="17" cy="7" r="3" fill="#f0c8a8"/><path d="M14 6c1-3 5-3 6 0z" fill="#4db6ff"/>`, 20),
  wink: svg(`<circle cx="16" cy="16" r="12" fill="#ffd23d"/><circle cx="11.5" cy="13.5" r="1.8" fill="#4a2f1d" stroke="none"/><path d="M18.5 13.5h4.5" stroke-width="2.2"/><path d="M10 19c3 4 9 4 12 0" fill="none" stroke-width="2"/><path d="M20 21l2 4 2-3" fill="#ff7aa2"/>`, 20),
  shield: svg(`<path d="M16 3l11 4v8c0 7-5 12-11 14C10 27 5 22 5 15V7z" fill="#4db6ff"/><path d="M16 9l2 4.5 4.8.4-3.6 3.2 1.1 4.7L16 19.3l-4.3 2.5 1.1-4.7-3.6-3.2 4.8-.4z" fill="#ffd23d"/>`, 20),
  blush: svg(`<circle cx="16" cy="16" r="12" fill="#ffe0b8"/><path d="M10 14q1.5-1.5 3 0M19 14q1.5-1.5 3 0" fill="none" stroke-width="2"/><ellipse cx="10" cy="19" rx="2.6" ry="1.6" fill="#ff9cb8" stroke="none"/><ellipse cx="22" cy="19" rx="2.6" ry="1.6" fill="#ff9cb8" stroke="none"/><path d="M14 21q2 1.5 4 0" fill="none" stroke-width="1.8"/>`, 20),
  camera: svg(`<rect x="4" y="9" width="24" height="17" rx="4" fill="#4db6ff"/><path d="M11 9l2-4h6l2 4" fill="#ffd23d"/><circle cx="16" cy="17.5" r="5" fill="#fff"/><circle cx="16" cy="17.5" r="2.6" fill="#4a2f1d"/><circle cx="23.5" cy="12.5" r="1.2" fill="#fff" stroke="none"/>`, 20),
  dog: svg(`<path d="M7 12c0-5 4-8 9-8s9 3 9 8v6c0 6-4 10-9 10s-9-4-9-10z" fill="#e0a458"/><path d="M7 11c-3 0-4 5-2 9 2 1 3-1 3-4M25 11c3 0 4 5 2 9-2 1-3-1-3-4" fill="#8a5530"/><ellipse cx="16" cy="21" rx="5" ry="4" fill="#fff3dc"/><circle cx="12.5" cy="15" r="1.5" fill="#4a2f1d" stroke="none"/><circle cx="19.5" cy="15" r="1.5" fill="#4a2f1d" stroke="none"/><ellipse cx="16" cy="19" rx="2" ry="1.4" fill="#4a2f1d" stroke="none"/><path d="M16 21v2M14 24c1 1 3 1 4 0" fill="none"/>`, 20),
  hanger: svg(`<path d="M16 9a3 3 0 1 1 3-3" fill="none" stroke-width="2.4"/><path d="M16 9v3L4 22c-1 1 0 3 2 3h20c2 0 3-2 2-3L16 12" fill="#c58bff"/><path d="M8 22h16" stroke="#fff" stroke-width="2"/>`, 20),
  saddle: svg(`<path d="M5 15c3-4 7-4 11-2s8 2 11-2c0 6-4 10-11 10S5 20 5 15z" fill="#a0612f"/><path d="M14 22v6M12 28h5" stroke-width="2.2"/><path d="M9 15c3-1 6 0 8 1" fill="none" stroke="#ffd9a8" stroke-width="2"/>`, 20),
  bow: svg(`<path d="M16 15L5 8c-2 0-3 9 0 13zM16 15l11-7c2 0 3 9 0 13z" fill="#ff5c9a"/><path d="M14 17l-4 10 4-2 2 3zM18 17l4 10-4-2-2 3z" fill="#ff8fbb"/><circle cx="16" cy="15" r="3" fill="#ff3d7f"/>`, 20),
  crown: svg(`<path d="M4 20c4-5 20-5 24 0" fill="none" stroke="#5ba84a" stroke-width="3"/><circle cx="7" cy="17" r="3.4" fill="#ff9ccf"/><circle cx="13" cy="14" r="3.4" fill="#fff07a"/><circle cx="19" cy="14" r="3.4" fill="#ff9ccf"/><circle cx="25" cy="17" r="3.4" fill="#b8a2ff"/><circle cx="16" cy="20" r="2" fill="#fff" />`, 20),
  blanket: svg(`<path d="M5 10h22l-2 16H7z" fill="#3d9bff"/><path d="M5 10h22" stroke-width="3"/><path d="M16 14l1.4 3 3.2.3-2.4 2.1.8 3.1-3-1.7-3 1.7.8-3.1-2.4-2.1 3.2-.3z" fill="#ffd23d"/>`, 20),
  partyhat: svg(`<path d="M16 3L7 27h18z" fill="#4db6ff"/><path d="M11 17l9 3M9 23l12 3M13 11l6 2" stroke="#ffd23d" stroke-width="2.2"/><circle cx="16" cy="4" r="3" fill="#ff5c8a"/>`, 20),
  unicorn: svg(HORSE_HEAD.replace('#c8743a', '#f7f0ff').replace(/#5a2e14/g, '#ff8fd0') + `<path d="M17 7l4-6 0 7z" fill="#ffd86b"/>`),
  heart: svg(`<path d="M16 27S4 20 4 11.5A5.8 5.8 0 0 1 16 9a5.8 5.8 0 0 1 12 2.5C28 20 16 27 16 27z" fill="#ff5c8a"/><path d="M9 11c.6-1.6 2-2.3 3.4-2" fill="none" stroke="#fff" stroke-width="2"/>`, 20),
  horseshoe: svg(`<path d="M8 26c-3-4-4-10-1-15 2-4 6-6 9-6s7 2 9 6c3 5 2 11-1 15" fill="none" stroke="#9aa6ad" stroke-width="5"/><path d="M8 26c-3-4-4-10-1-15 2-4 6-6 9-6s7 2 9 6c3 5 2 11-1 15" fill="none" stroke="${O}" stroke-width="1"/>`, 20),
  broom: svg(`<path d="M22 3l-8 14" stroke="#a0673a" stroke-width="3"/><path d="M8 17l9 2 2 3-4 7c-4 0-9-3-11-7z" fill="#ffd34d"/>`, 20),
  sparkle: svg(`<path d="M16 3l2.5 10.5L29 16l-10.5 2.5L16 29l-2.5-10.5L3 16l10.5-2.5z" fill="#fff59d"/>`, 20),
  medal: svg(`<path d="M10 3h4l4 9h-4zM18 3h4l-4 9h-4z" fill="#42a5f5"/><circle cx="16" cy="20" r="8" fill="#ffc53d"/><path d="M16 16v8M13 18l3-2" fill="none"/>`, 22),
};

/** Small horse crest used in the title. */
export const CREST = `<svg width="44" height="44" viewBox="0 0 44 44" aria-hidden="true">
  <circle cx="22" cy="22" r="20" fill="#8bd46a" stroke="#4a2f1d" stroke-width="2.4"/>
  <g transform="translate(6 5)" stroke="${O}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round">${HORSE_HEAD}</g>
</svg>`;

/** Little picture cards for the first-time guide. */
export const GUIDE_PICS: Record<string, string> = {
  barn: `<svg viewBox="0 0 120 80" class="guide-pic"><rect width="120" height="80" rx="12" fill="#bfe8ff"/><rect y="56" width="120" height="24" fill="#8bd46a"/><path d="M30 40l30-22 30 22" fill="#d9483b" stroke="${O}" stroke-width="2"/><rect x="36" y="38" width="48" height="26" fill="#e85d4a" stroke="${O}" stroke-width="2"/><rect x="52" y="46" width="16" height="18" fill="#fff6dd" stroke="${O}" stroke-width="2"/><circle cx="100" cy="16" r="8" fill="#ffd34d"/></svg>`,
  path: `<svg viewBox="0 0 120 80" class="guide-pic"><rect width="120" height="80" rx="12" fill="#8bd46a"/><path d="M14 18h30v36h60" fill="none" stroke="#d6a46b" stroke-width="12" stroke-linecap="round"/><rect x="6" y="6" width="22" height="16" fill="#e85d4a" stroke="${O}" stroke-width="2"/><rect x="92" y="44" width="22" height="22" fill="#f3d9a4" stroke="${O}" stroke-width="2"/><path d="M14 30l-5-6h10z" fill="#ffc53d" stroke="${O}" stroke-width="1.5"/></svg>`,
  horse: `<svg viewBox="0 0 120 80" class="guide-pic"><rect width="120" height="80" rx="12" fill="#ffe8c2"/><g transform="translate(38 8) scale(1.9)" stroke="${O}" stroke-width="1.4" stroke-linejoin="round">${HORSE_HEAD}</g><circle cx="22" cy="22" r="10" fill="#ffc53d" stroke="${O}" stroke-width="2"/><text x="22" y="27" font-size="13" text-anchor="middle" fill="${O}" font-weight="800">$</text></svg>`,
  train: `<svg viewBox="0 0 120 80" class="guide-pic"><rect width="120" height="80" rx="12" fill="#f3d9a4"/><ellipse cx="60" cy="42" rx="40" ry="22" fill="none" stroke="#fff" stroke-width="4" stroke-dasharray="6 6"/><g transform="translate(70 14) scale(1.2)" stroke="${O}" stroke-width="1.5" stroke-linejoin="round">${HORSE_HEAD}</g><g transform="translate(14 46) scale(.9)"><path d="M18 2L6 18h8l-2 12 12-16h-8z" fill="#ffd34d" stroke="${O}" stroke-width="1.6"/></g></svg>`,
  trophy: `<svg viewBox="0 0 120 80" class="guide-pic"><rect width="120" height="80" rx="12" fill="#d9c2ff"/><g transform="translate(36 4) scale(1.5)"><path d="M9 4h14v7a7 7 0 0 1-14 0z" fill="#ffc53d" stroke="${O}" stroke-width="1.6"/><path d="M14 18h4v5h-4z" fill="#ffc53d" stroke="${O}" stroke-width="1.6"/><rect x="9" y="23" width="14" height="5" rx="1.5" fill="#a0673a" stroke="${O}" stroke-width="1.6"/></g><path d="M16 20l3 6 6 1-5 4 2 6-6-3-6 3 2-6-5-4 6-1z" fill="#fff59d"/><path d="M100 46l2 4 4 1-3 3 1 4-4-2-4 2 1-4-3-3 4-1z" fill="#fff59d"/></svg>`,
};

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** Icon + text pair used for stats and meters. */
export function iconLabel(icon: string, label: string): string {
  return `<span class="il">${ICONS[icon] ?? ''}<span>${label}</span></span>`;
}
