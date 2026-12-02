/** Small inline SVG icon set (stroke icons drawn for the equestrian theme). */
const S = (body: string, size = 24): string =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  select: S('<path d="M5 3l6 16 2.2-6.4L20 10.5z"/><path d="M13.5 13.5L19 19"/>'),
  stable: S('<path d="M3 11l9-6 9 6"/><path d="M5 10v10h14V10"/><path d="M9 20v-6h6v6"/><path d="M9 14l6 6M15 14l-6 6"/>'),
  arena: S('<rect x="3" y="6" width="18" height="12" rx="1"/><path d="M3 10h18M3 14h18"/><path d="M10 18v-4h3v4"/>'),
  path: S('<path d="M8 21c0-5 8-6 8-11 0-3-3-5-6-7"/><path d="M5 21c0-6 7-7 7-11"/><circle cx="17" cy="19" r=".6"/><circle cx="7" cy="12" r=".6"/>'),
  demolish: S('<path d="M14 4l6 6-3 3-6-6z"/><path d="M11 7L4 14l2 2 7-7"/><path d="M4 20h9"/>'),
  horse: S('<path d="M6 20v-5c-2-1-2-4 0-6l3-2 1-4 2 2 3 1 3 3-1 2-3-1-1 3v7"/><path d="M10 20v-4"/><circle cx="14" cy="6.5" r=".5"/>'),
  roster: S('<path d="M8 6h12M8 12h12M8 18h12"/><path d="M4 6h.01M4 12h.01M4 18h.01"/>'),
  trophy: S('<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4"/><path d="M12 13v4M8 20h8M9 17h6"/>'),
  ledger: S('<rect x="5" y="3" width="14" height="18" rx="1.5"/><path d="M9 8h6M9 12h6M9 16h4"/>'),
  pause: S('<path d="M9 6v12M15 6v12"/>', 16),
  play: S('<path d="M8 5l10 7-10 7z"/>', 16),
  sound: S('<path d="M4 10h3l5-4v12l-5-4H4z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/>', 18),
  mute: S('<path d="M4 10h3l5-4v12l-5-4H4z"/><path d="M17 10l4 4M21 10l-4 4"/>', 18),
  gear: S('<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>', 18),
  save: S('<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>', 18),
  coin: S('<circle cx="12" cy="12" r="8.5"/><path d="M14.5 9.2c-.6-.8-1.5-1.2-2.5-1.2-1.4 0-2.5.8-2.5 2s1.1 1.6 2.5 2 2.5.8 2.5 2-1.1 2-2.5 2c-1 0-2-.4-2.6-1.2M12 6.5V8M12 16v1.5"/>', 22),
  star: S('<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>', 22),
  sun: S('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5"/>', 22),
  moon: S('<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>', 22),
  feedbarn: S('<path d="M3 10l4-5h10l4 5"/><path d="M5 10v10h14V10"/><path d="M10 20v-5h4v5"/><path d="M10 8h4"/>'),
  washbay: S('<path d="M4 20h16"/><path d="M6 20V9h12v11"/><path d="M12 4v3"/><path d="M9.5 12.5c0 1.5 1 2.5 2.5 2.5s2.5-1 2.5-2.5S12 9 12 9s-2.5 2-2.5 3.5z"/>'),
  jumping: S('<path d="M4 20V8M20 20V8"/><path d="M4 11h16M4 15h16"/><path d="M2 20h20"/>'),
  dressage: S('<path d="M2 10l10-6 10 6"/><path d="M4 9v11M20 9v11"/><path d="M7 20v-3h10v3"/><path d="M9 14h6"/>'),
  breeding: S('<path d="M12 20s-7-4.4-7-9.5A3.8 3.8 0 0 1 12 8a3.8 3.8 0 0 1 7 2.5C19 15.6 12 20 12 20z"/>'),
  staff: S('<circle cx="9" cy="8" r="3"/><path d="M3.5 20c0-3.3 2.5-5.5 5.5-5.5s5.5 2.2 5.5 5.5"/><circle cx="17" cy="9" r="2.3"/><path d="M15.5 14.6c3 .2 5 2.2 5 5.4"/>'),
  build: S('<path d="M14 6l4 4-9 9H5v-4z"/><path d="M12.5 7.5l4 4"/><path d="M15 3l6 6"/>'),
  lock: S('<rect x="5" y="11" width="14" height="9" rx="1.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', 14),
  cloud: S('<path d="M7 18h10a4 4 0 0 0 .5-8 5.5 5.5 0 0 0-10.6 1.5A3.3 3.3 0 0 0 7 18z"/>', 22),
  rain: S('<path d="M7 14h10a4 4 0 0 0 .5-8 5.5 5.5 0 0 0-10.6 1.5A3.3 3.3 0 0 0 7 14z"/><path d="M8 17l-1 3M12 17l-1 3M16 17l-1 3"/>', 22),
  auto: S('<path d="M12 3v2M5.6 5.6L7 7M3 12h2"/><circle cx="12" cy="12" r="3.2"/><path d="M14 18h6a3 3 0 0 0-1-5.8 4 4 0 0 0-5.2 1.2"/>', 22),
  medal: S('<circle cx="12" cy="15" r="5"/><path d="M8.5 3l3.5 7 3.5-7"/>'),
  warn: S('<path d="M12 3l10 18H2z"/><path d="M12 10v4M12 17.5v.01"/>', 16),
};

/** Horseshoe crest used in the title. */
export const CREST = `<svg width="34" height="34" viewBox="0 0 40 40" aria-hidden="true">
  <circle cx="20" cy="20" r="18.5" fill="#2f4a32" stroke="#c49a45" stroke-width="2"/>
  <path d="M12 29c-3-4-3.5-10-1-14.5C13 11 16.3 9 20 9s7 2 9 5.5c2.5 4.5 2 10.5-1 14.5" fill="none" stroke="#e3c178" stroke-width="3.6" stroke-linecap="round"/>
  <g fill="#2f4a32"><circle cx="12.6" cy="23" r="0.9"/><circle cx="12.4" cy="17.5" r="0.9"/><circle cx="15.5" cy="12.8" r="0.9"/><circle cx="24.5" cy="12.8" r="0.9"/><circle cx="27.6" cy="17.5" r="0.9"/><circle cx="27.4" cy="23" r="0.9"/></g>
</svg>`;

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
