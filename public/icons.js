// Small line icons (GitHub style) used instead of emoji in the menu and the streak chip.
const NS = 'http://www.w3.org/2000/svg';
const PATHS = {
  analyze: ['M3 3v18h18', 'M7 15l4-4 3 3 6-7'],
  task: ['M4 5h16v14H4z', 'M8 12.5l3 3 5-6'],
  clock: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M12 7v5l3 2'],
  post: ['M4 10v4h3l8 4V6L7 10z', 'M18 9a4 4 0 0 1 0 6'],
  stories: ['M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z', 'M9 9h6M9 13h6'],
  paper: ['M6 3h8l4 4v14H6z', 'M14 3v4h4', 'M9 12h6M9 16h6'],
  lesson: ['M4 19V6a2 2 0 0 1 2-2h12v13H6a2 2 0 0 0-2 2z', 'M4 19a2 2 0 0 0 2 2h12'],
  bio: ['M7 3c0 6 10 6 10 12s-10 6-10 6', 'M17 3c0 6-10 6-10 12s10 6 10 6', 'M8.5 7h7M8.5 17h7'],
  maths: ['M4 20L20 4v16z', 'M4 20h16', 'M12 12l-1 1'],
  tech: ['M14.5 6.5a4 4 0 0 0-5 5L4 17l3 3 5.5-5.5a4 4 0 0 0 5-5l-2.5 2.5-2.5-2.5z'],
  commerce: ['M4 20V10M10 20V4M16 20v-7M22 20H2'],
  research: ['M10 4a6 6 0 1 0 0 12 6 6 0 0 0 0-12z', 'M15 15l5 5'],
  plan: ['M3 6h18v12H3z', 'M3 10h18', 'M7 15h4'],
  flame: ['M12 3c1 3.5 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5.3 1.2 1 2 2 2.3C10.5 8 11 5.5 12 3z'],
};
export function icon(name, size = 18) {
  const svg = document.createElementNS(NS, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, String(v));
  for (const d of PATHS[name] || []) { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); svg.append(p); }
  return svg;
}
