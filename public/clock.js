// The Estiasi clock: a live analog clock with a watching eye in the middle (drawn on a canvas, no libraries).
// mountClock(canvas) starts it and returns a function that stops it. Colours come from the page's CSS variables.
const TAU = Math.PI * 2;
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

export function mountClock(cv, { label = 'ESTIASI' } = {}) {
  const ctx = cv.getContext('2d');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const colors = {};
  const eye = { x: 0, y: 0, px: 0, py: 0, seen: -1e9 };
  let W = 0; let raf = 0; let timer = 0; let stopped = false;

  const readColors = () => {
    const cs = getComputedStyle(document.body);
    ['bg', 'surface', 'line', 'fg', 'muted', 'accent', 'teal'].forEach((k) => { colors[k] = cs.getPropertyValue(`--${k}`).trim() || '#888888'; });
  };
  const hexA = (hex, a) => {
    if (hex.charAt(0) !== '#') return hex;
    let h = hex.slice(1);
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    const n = parseInt(h, 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  };
  const resize = () => {
    const r = cv.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = r.width;
    cv.width = Math.round(W * dpr); cv.height = Math.round(W * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  const hand = (cx, cy, angle, len, tail, width, color) => {
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(angle - Math.PI / 2);
    ctx.beginPath(); ctx.moveTo(-tail, 0); ctx.lineTo(len, 0);
    ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.strokeStyle = color;
    ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 8; ctx.stroke(); ctx.restore();
  };
  const drawEye = (cx, cy, R, t) => {
    const hw = R * 0.3; const hh = R * 0.15; let open = 1; let ix = 0; let iy = 0;
    if (!reduce) {
      let tx; let ty;
      if (performance.now() - eye.seen < 4000) {
        const rc = cv.getBoundingClientRect();
        const dx = eye.px - (rc.left + rc.width / 2); const dy = eye.py - (rc.top + rc.height / 2);
        const len = Math.sqrt(dx * dx + dy * dy) || 1; const k = Math.min(len / 260, 1);
        tx = (dx / len) * k; ty = (dy / len) * k;
      } else { tx = Math.sin(t / 1900) * 0.6; ty = Math.sin(t / 2700) * 0.35; }
      eye.x += (tx - eye.x) * 0.12; eye.y += (ty - eye.y) * 0.12; ix = eye.x; iy = eye.y;
      const b = (t % 5200) / 5200;
      if (b > 0.96) open = Math.max(0.05, 1 - Math.sin(((b - 0.96) / 0.04) * Math.PI));
    }
    const h2 = hh * open;
    const path = () => {
      ctx.beginPath(); ctx.moveTo(cx - hw, cy);
      ctx.quadraticCurveTo(cx, cy - h2 * 2, cx + hw, cy);
      ctx.quadraticCurveTo(cx, cy + h2 * 2, cx - hw, cy); ctx.closePath();
    };
    path(); ctx.fillStyle = hexA(colors.teal, 0.16); ctx.fill();
    ctx.save(); path(); ctx.clip();
    const ex = cx + ix * hw * 0.34; const ey = cy + iy * hh * 0.5; const ri = R * 0.115;
    const gi = ctx.createRadialGradient(ex, ey, ri * 0.2, ex, ey, ri);
    gi.addColorStop(0, colors.accent); gi.addColorStop(1, colors.teal);
    ctx.fillStyle = gi; ctx.beginPath(); ctx.arc(ex, ey, ri, 0, TAU); ctx.fill();
    ctx.fillStyle = '#0A1214'; ctx.beginPath(); ctx.arc(ex, ey, ri * 0.45, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.beginPath(); ctx.arc(ex - ri * 0.3, ey - ri * 0.3, ri * 0.16, 0, TAU); ctx.fill();
    ctx.restore();
    path(); ctx.lineWidth = 2.2; ctx.lineJoin = 'round'; ctx.strokeStyle = colors.fg; ctx.stroke();
  };
  const draw = (now) => {
    if (!W) return;
    const d = new Date();
    const s = d.getSeconds() + (reduce ? 0 : d.getMilliseconds() / 1000);
    const m = d.getMinutes() + s / 60;
    const hr = (d.getHours() % 12) + m / 60;
    const cx = W / 2; const cy = W / 2; const R = W * 0.39; const t = reduce ? 0 : now;
    ctx.clearRect(0, 0, W, W);
    const g = ctx.createRadialGradient(cx, cy, R * 0.2, cx, cy, R * 1.25);
    g.addColorStop(0, hexA(colors.teal, 0.24)); g.addColorStop(1, hexA(colors.teal, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R * 1.25, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.fillStyle = colors.surface; ctx.fill();
    ctx.lineWidth = 1.5; ctx.strokeStyle = colors.line; ctx.stroke();
    ctx.save(); ctx.setLineDash([2, 9]); ctx.lineDashOffset = -t * 0.01; ctx.lineWidth = 1.5;
    ctx.strokeStyle = hexA(colors.teal, 0.55); ctx.beginPath(); ctx.arc(cx, cy, R * 1.2, 0, TAU); ctx.stroke(); ctx.restore();
    for (let k = 0; k < 3; k++) {
      const oa = t * 0.00035 + (k * TAU) / 3;
      ctx.beginPath(); ctx.arc(cx + Math.cos(oa) * R * 1.2, cy + Math.sin(oa) * R * 1.2, k === 0 ? 5 : 3.5, 0, TAU);
      ctx.fillStyle = k === 0 ? colors.accent : colors.teal; ctx.fill();
    }
    const a = (s / 60) * TAU - Math.PI / 2; const span = Math.PI * 0.95; const n = 48;
    ctx.lineWidth = R * 0.045; ctx.lineCap = 'butt';
    for (let i = 0; i < n; i++) {
      ctx.strokeStyle = hexA(colors.accent, (i / n) ** 2 * 0.95);
      ctx.beginPath(); ctx.arc(cx, cy, R, a - span * (1 - i / n), a - span * (1 - (i + 1) / n) + 0.012); ctx.stroke();
    }
    for (let j = 0; j < 60; j++) {
      const ta = (j * TAU) / 60 - Math.PI / 2; const major = j % 5 === 0;
      const r1 = R * 0.915; const r2 = r1 - (major ? R * 0.1 : R * 0.045);
      ctx.beginPath(); ctx.moveTo(cx + Math.cos(ta) * r1, cy + Math.sin(ta) * r1); ctx.lineTo(cx + Math.cos(ta) * r2, cy + Math.sin(ta) * r2);
      ctx.lineWidth = major ? 2.2 : 1; ctx.lineCap = 'round'; ctx.strokeStyle = major ? colors.fg : hexA(colors.muted, 0.7); ctx.stroke();
    }
    ctx.font = `700 ${R * 0.092}px Syne, Manrope, system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let q = 1; q <= 12; q++) {
      const na = (q * TAU) / 12 - Math.PI / 2;
      ctx.fillStyle = q % 3 === 0 ? colors.fg : colors.muted;
      ctx.fillText(ROMAN[q - 1], cx + Math.cos(na) * R * 0.67, cy + Math.sin(na) * R * 0.67);
    }
    ctx.save(); ctx.font = `500 ${R * 0.065}px "JetBrains Mono", ui-monospace, monospace`;
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${R * 0.03}px`;
    ctx.fillStyle = colors.muted; ctx.fillText(label, cx, cy + R * 0.34); ctx.restore();
    drawEye(cx, cy, R, t);
    hand(cx, cy, (hr / 12) * TAU, R * 0.5, R * 0.06, R * 0.05, colors.fg);
    hand(cx, cy, (m / 60) * TAU, R * 0.76, R * 0.06, R * 0.032, colors.fg);
    hand(cx, cy, (s / 60) * TAU, R * 0.88, R * 0.16, 2.2, colors.accent);
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.055, 0, TAU); ctx.fillStyle = colors.accent; ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.02, 0, TAU); ctx.fillStyle = colors.surface; ctx.fill();
  };

  const onMove = (e) => { eye.px = e.clientX; eye.py = e.clientY; eye.seen = performance.now(); };
  const frame = (now) => { if (stopped) return; draw(now); raf = requestAnimationFrame(frame); };
  const ro = window.ResizeObserver ? new ResizeObserver(() => { resize(); draw(0); }) : null;
  const mo = new MutationObserver(() => { readColors(); draw(0); });

  readColors(); resize(); draw(0);
  window.addEventListener('pointermove', onMove, { passive: true });
  ro?.observe(cv);
  mo.observe(document.body, { attributes: true, attributeFilter: ['data-theme'] });
  if (reduce) timer = setInterval(() => draw(0), 1000); else raf = requestAnimationFrame(frame);

  return () => {
    stopped = true; cancelAnimationFrame(raf); clearInterval(timer);
    window.removeEventListener('pointermove', onMove); ro?.disconnect(); mo.disconnect();
  };
}
