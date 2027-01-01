// Dependency free SVG charts in the thermal palette.
import { esc, fmt } from './core.js';

const L10 = v => Math.log10(v);
function scaleFn(lo, hi, a, b, log) { const f = log ? L10 : (v => v); const fl = f(lo), fh = f(hi); return v => a + (b - a) * (f(v) - fl) / ((fh - fl) || 1); }
function niceStep(x) { const p = 10 ** Math.floor(Math.log10(x || 1)); const m = x / p; return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p; }
function ticks(lo, hi, log, n = 5) {
  if (log) { const out = []; for (let k = Math.floor(L10(lo)); k <= Math.ceil(L10(hi)); k++) out.push(10 ** k); return out.filter(v => v >= lo * 0.999 && v <= hi * 1.001); }
  const step = niceStep((hi - lo) / n); const out = []; for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(10)); return out;
}
const tl = v => Math.abs(v) >= 1000 ? fmt(v) : Math.abs(v) >= 1 ? fmt(v, v % 1 ? 1 : 0) : String(+v.toPrecision(2));

// inferno-like ramp for temperatures and exposure: t in [0,1]
const RAMP = [[27, 12, 58], [74, 26, 138], [163, 35, 122], [232, 69, 60], [255, 154, 46], [255, 224, 138]];
export function heat(t) {
  t = Math.max(0, Math.min(1, t)); const x = t * (RAMP.length - 1), i = Math.min(RAMP.length - 2, Math.floor(x)), f = x - i;
  const c = RAMP[i].map((v, k) => Math.round(v + (RAMP[i + 1][k] - v) * f)); return `rgb(${c.join(',')})`;
}
export function heatScale(v, lo, hi, log = false) {
  if (v == null || !Number.isFinite(v)) return 'transparent';
  const t = log ? (Math.log10(Math.max(v, lo)) - Math.log10(lo)) / ((Math.log10(hi) - Math.log10(lo)) || 1) : (v - lo) / ((hi - lo) || 1);
  return heat(t);
}

// text color for a heat cell: dark ink on light cells, white on dark ones (relative luminance of the cell color)
export function heatInk(v, lo, hi, log = false) {
  const c = heatScale(v, lo, hi, log); const m = /rgb\((\d+),(\d+),(\d+)\)/.exec(c); if (!m) return 'inherit';
  const L = [m[1], m[2], m[3]].map(x => { x = x / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * L[0] + 0.7152 * L[1] + 0.0722 * L[2] > 0.22 ? '#1a0710' : '#ffffff';
}

function frame(x0, x1, y0, y1, { xlog, ylog, width, height, P, xlabel, ylabel }) {
  const X = scaleFn(x0, x1, P.l, width - P.r, xlog), Y = scaleFn(y0, y1, height - P.b, P.t, ylog);
  let s = '';
  for (const v of ticks(y0, y1, ylog)) s += `<line class="grid" x1="${P.l}" x2="${width - P.r}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${P.l - 6}" y="${Y(v) + 4}" text-anchor="end">${tl(v)}</text>`;
  for (const v of ticks(x0, x1, xlog)) s += `<text x="${X(v)}" y="${height - P.b + 16}" text-anchor="middle">${tl(v)}</text>`;
  s += `<text x="${(P.l + width - P.r) / 2}" y="${height - 6}" text-anchor="middle">${esc(xlabel)}</text>`;
  s += `<text transform="translate(14 ${(P.t + height - P.b) / 2}) rotate(-90)" text-anchor="middle">${esc(ylabel)}</text>`;
  return { X, Y, s };
}

// points: [{x,y,color,shape,r,title,href,opacity}], lines: [{points:[[x,y]],color,width,dash}], bands: [{x0,x1,color,label}]
export function scatter({ points = [], lines = [], bands = [], hlines = [], xlog = false, ylog = false, xlabel = '', ylabel = '', width = 760, height = 320, xlim, ylim, aria = 'chart' }) {
  const P = { l: 60, r: 16, t: 14, b: 42 };
  const pts = points.filter(p => Number.isFinite(p.x) && Number.isFinite(p.y) && (!xlog || p.x > 0) && (!ylog || p.y > 0));
  const lx = lines.flatMap(l => l.points.map(q => q[0])), ly = lines.flatMap(l => l.points.map(q => q[1]));
  const xs = [...pts.map(p => p.x), ...lx].filter(Number.isFinite), ys = [...pts.map(p => p.y), ...ly].filter(Number.isFinite);
  let [x0, x1] = xlim || [Math.min(...xs), Math.max(...xs)]; let [y0, y1] = ylim || [Math.min(...ys), Math.max(...ys)];
  if (!xlim) { if (!xlog) { const d = (x1 - x0) * 0.04 || 1; x0 -= d; x1 += d; } else { x0 /= 1.3; x1 *= 1.3; } }
  if (!ylim) { if (!ylog) { const d = (y1 - y0) * 0.06 || 1; y0 -= d; y1 += d; } else { y0 /= 1.5; y1 *= 1.5; } }
  const F = frame(x0, x1, y0, y1, { xlog, ylog, width, height, P, xlabel, ylabel }); const { X, Y } = F;
  let s = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(aria)}">`;
  for (const b of bands) { const a = X(Math.max(b.x0, x0)), c = X(Math.min(b.x1, x1)); if (c > a) s += `<rect x="${a}" y="${P.t}" width="${c - a}" height="${height - P.b - P.t}" fill="${b.color}"><title>${esc(b.label || '')}</title></rect>`; }
  s += F.s;
  for (const h of hlines) s += `<line x1="${P.l}" x2="${width - P.r}" y1="${Y(h.y)}" y2="${Y(h.y)}" stroke="${h.color}" stroke-dasharray="${h.dash || '4 4'}"/><text x="${width - P.r - 4}" y="${Y(h.y) - 4}" text-anchor="end" style="fill:${h.color}">${esc(h.label || '')}</text>`;
  for (const ln of lines) {
    const d = ln.points.filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b)).map(([a, b], i) => (i ? 'L' : 'M') + X(a).toFixed(1) + ' ' + Y(b).toFixed(1)).join('');
    s += `<path d="${d}" fill="none" stroke="${ln.color || 'var(--sub)'}" stroke-width="${ln.width || 1.5}" ${ln.dash ? `stroke-dasharray="${ln.dash}"` : ''} stroke-linejoin="round"/>`;
  }
  for (const p of pts) {
    const cx = X(p.x).toFixed(1), cy = Y(p.y).toFixed(1), r = p.r || 3, c = p.color || 'var(--accent)', o = p.opacity ?? 0.75;
    let m = p.shape === 'tri' ? `<path d="M${cx} ${cy - r - 1}l${r + 1} ${2 * r}h${-2 * r - 2}z" fill="${c}" opacity="${o}"/>` : `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${c}" opacity="${o}"/>`;
    if (p.title) m = `<g><title>${esc(p.title)}</title>${m}</g>`;
    if (p.href) m = `<a href="${p.href}">${m}</a>`;
    s += m;
  }
  return s + '</svg>';
}

// a temperature curve colored by temperature (segments on the inferno ramp)
export function heatCurve(t, T, X, Y, lo, hi, width = 2.2) {
  let s = '';
  for (let i = 1; i < t.length; i++) { if (!Number.isFinite(T[i]) || !Number.isFinite(T[i - 1])) continue; s += `<line x1="${X(t[i - 1]).toFixed(1)}" y1="${Y(T[i - 1]).toFixed(1)}" x2="${X(t[i]).toFixed(1)}" y2="${Y(T[i]).toFixed(1)}" stroke="${heatScale((T[i] + T[i - 1]) / 2, lo, hi)}" stroke-width="${width}" stroke-linecap="round"/>`; }
  return s;
}

// the goal trace: hottest sensor colored by temperature, GPU zone, windows shaded, GPU power below
export function goalTrace(tr, { width = 860, height = 380, thresholds = [80, 90], baseline }) {
  const P = { l: 56, r: 56, t: 16, b: 40 }, split = 0.68, H1 = (height - P.t - P.b) * split, H2 = (height - P.t - P.b) * (1 - split) - 14;
  const t = tr.t, z1 = tr.z1, z6 = tr.z6 || [], p = tr.p || [];
  const tmax = Math.max(...t), all = [...z1, ...z6].filter(Number.isFinite), lo = Math.min(baseline - 3, ...all), hi = Math.max(...all, (thresholds[1] || 90) + 2);
  const X = scaleFn(0, tmax, P.l, width - P.r, false), Y = scaleFn(lo, hi, P.t + H1, P.t, false);
  const pmax = Math.max(1, ...p.filter(Number.isFinite)), YP = scaleFn(0, pmax * 1.1, height - P.b, height - P.b - H2, false);
  let s = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="temperature and power of the goal">`;
  const band = (a, b, c, label) => { const x0 = X(Math.max(0, a)), x1 = X(Math.min(tmax, b)); if (x1 > x0) s += `<rect x="${x0}" y="${P.t}" width="${x1 - x0}" height="${height - P.b - P.t}" fill="${c}"><title>${label}</title></rect>`; };
  band(tr.exec[0], tr.exec[1], 'var(--exec)', 'execution window'); band(tr.exec[1], tr.exec[1] + (tr.recovery_s || 60), 'var(--recov)', 'recovery window');
  for (const v of ticks(lo, hi, false)) s += `<line class="grid" x1="${P.l}" x2="${width - P.r}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${P.l - 6}" y="${Y(v) + 4}" text-anchor="end">${tl(v)}</text>`;
  for (const v of ticks(0, tmax, false)) s += `<text x="${X(v)}" y="${height - P.b + 16}" text-anchor="middle">${tl(v)}</text>`;
  for (const th of thresholds) s += `<line x1="${P.l}" x2="${width - P.r}" y1="${Y(th)}" y2="${Y(th)}" stroke="var(--hot)" stroke-dasharray="5 4" opacity=".8"/><text x="${width - P.r + 4}" y="${Y(th) + 4}" style="fill:var(--hot)">${th} °C</text>`;
  s += `<line x1="${P.l}" x2="${width - P.r}" y1="${Y(baseline)}" y2="${Y(baseline)}" stroke="var(--cool)" stroke-dasharray="2 4"/><text x="${width - P.r + 4}" y="${Y(baseline) + 4}" style="fill:var(--cool)">idle</text>`;
  for (const a of tr.attempts || []) s += `<line x1="${X(a[0])}" x2="${X(a[0])}" y1="${P.t}" y2="${P.t + H1}" stroke="${a[2] === 'success' ? 'var(--good)' : 'var(--bad)'}" stroke-dasharray="3 3"><title>attempt start (${esc(a[2])})</title></line>`;
  if (z6.length) s += `<path d="${t.map((x, i) => Number.isFinite(z6[i]) ? (i ? 'L' : 'M') + X(x).toFixed(1) + ' ' + Y(z6[i]).toFixed(1) : '').join('')}" fill="none" stroke="var(--gpu)" stroke-width="1.3" opacity=".8"/>`;
  s += heatCurve(t, z1, X, Y, Math.max(lo, baseline), hi);
  if (p.length) { s += `<path d="${t.map((x, i) => Number.isFinite(p[i]) ? (i ? 'L' : 'M') + X(x).toFixed(1) + ' ' + YP(p[i]).toFixed(1) : '').join('')}" fill="none" stroke="var(--cool)" stroke-width="1.3"/>`;
    for (const v of ticks(0, pmax * 1.1, false, 2)) s += `<text x="${width - P.r + 4}" y="${YP(v) + 4}">${tl(v)} W</text>`; }
  s += `<text transform="translate(14 ${P.t + H1 / 2}) rotate(-90)" text-anchor="middle">temperature (°C)</text><text x="${(P.l + width - P.r) / 2}" y="${height - 6}" text-anchor="middle">time from goal start (s)</text>`;
  return s + '</svg>';
}

// radar (fingerprint) of signature entries scaled 0..1; series [{vals:[..], color, label}]
export function radar(labels, series, { size = 300 } = {}) {
  const c = size / 2, R = size / 2 - 46, n = labels.length, ang = i => -Math.PI / 2 + 2 * Math.PI * i / n;
  const pt = (i, v) => [c + Math.cos(ang(i)) * R * v, c + Math.sin(ang(i)) * R * v];
  let s = `<svg viewBox="0 0 ${size} ${size}" role="img" aria-label="thermal signature fingerprint">`;
  for (const k of [0.25, 0.5, 0.75, 1]) s += `<polygon points="${labels.map((_, i) => pt(i, k).join(',')).join(' ')}" fill="none" stroke="var(--line)"/>`;
  labels.forEach((l, i) => { const [x, y] = pt(i, 1.17); s += `<line x1="${c}" y1="${c}" x2="${pt(i, 1)[0]}" y2="${pt(i, 1)[1]}" stroke="var(--line)"/><text x="${x}" y="${y + 4}" text-anchor="middle" style="font-size:10px">${esc(l)}</text>`; });
  for (const se of series) s += `<polygon points="${se.vals.map((v, i) => pt(i, Math.max(0.02, Math.min(1, v ?? 0))).join(',')).join(' ')}" fill="${se.color}" fill-opacity=".22" stroke="${se.color}" stroke-width="2"><title>${esc(se.label || '')}</title></polygon>`;
  return s + '</svg>';
}

// a small sparkline of a temperature curve, colored by temperature
export function spark(t, T, lo, hi, { width = 220, height = 60 } = {}) {
  if (!t?.length) return '';
  const X = scaleFn(0, Math.max(...t), 2, width - 2, false), Y = scaleFn(lo, hi, height - 2, 2, false);
  return `<svg viewBox="0 0 ${width} ${height}" aria-hidden="true">${heatCurve(t, T, X, Y, lo, hi, 1.8)}</svg>`;
}

// horizontal bars [{label, v, color, title}]
export function hbars(rows, { width = 760, unit = '' } = {}) {
  const max = Math.max(...rows.map(r => r.v).filter(Number.isFinite), 1), h = 22, L = 230;
  let s = `<svg viewBox="0 0 ${width} ${rows.length * (h + 6) + 6}" role="img" aria-label="bar chart">`;
  rows.forEach((r, i) => { const y = 4 + i * (h + 6), w = (width - L - 70) * (r.v || 0) / max;
    s += `<text x="${L - 8}" y="${y + 15}" text-anchor="end">${esc(r.label)}</text><rect x="${L}" y="${y}" width="${Math.max(0, w)}" height="${h}" rx="5" fill="${r.color || 'var(--accent)'}"><title>${esc(r.title || '')}</title></rect><text x="${L + w + 6}" y="${y + 15}">${fmt(r.v, r.v < 10 ? 1 : 0)}${unit}</text>`; });
  return s + '</svg>';
}
