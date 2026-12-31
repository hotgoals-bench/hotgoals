// Shared kit for the review release: data loading for the campaign, the temperature scale, hover cards,
// small SVG charts, scroll reveal and count up. No thermal arithmetic here: every thermal number is read
// from the released files, which the build copies from the measurement platform's export.

export const C = { goals: [], byId: new Map(), sessions: [], lb: null, keys: {}, man: null, figs: {}, loaded: false };
const cache = new Map();
export function getJSON(path, optional = true) {
  if (cache.has(path)) return cache.get(path);
  const p = fetch(path).then(r => r.ok ? r.json() : (optional ? null : Promise.reject(new Error('missing ' + path))))
    .catch(e => { if (optional) return null; throw e; });
  cache.set(path, p); return p;
}
// gzip JSON (replays): fetched as bytes and inflated in the browser
export async function getGz(path) {
  if (cache.has(path)) return cache.get(path);
  const p = (async () => {
    const r = await fetch(path); if (!r.ok) return null;
    const buf = await r.arrayBuffer(), u8 = new Uint8Array(buf);
    if (u8[0] !== 0x1f || u8[1] !== 0x8b) return JSON.parse(new TextDecoder().decode(u8)); // already inflated by the server
    const s = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
    return JSON.parse(await new Response(s).text());
  })();
  cache.set(path, p); return p;
}
export const D = 'data/campaign/';
export async function loadCampaign() {
  if (C.loaded) return C;
  const [g, s, lb, k, man, figs] = await Promise.all(['goals.json', 'sessions.json', 'leaderboard.json', 'keys.json', 'manifest.json', 'figures.json'].map(f => getJSON(D + f)));
  if (g) { C.goals = g.goals.map(r => Object.fromEntries(g.keys.map((k2, i) => [k2, r[i]]))); C.byId = new Map(C.goals.map(x => [x.id, x])); }
  C.sessions = s || []; C.lb = lb; C.keys = k || {}; C.man = man; C.figs = figs || {}; C.loaded = true;
  return C;
}
export const key = k => C.keys[k];
export const keyNum = k => { const v = C.keys[k]; if (v == null) return null; const n = parseFloat(String(v).replace(/[−–]/g, '-').replace(/\\[,;:!]?/g, '').replace(/[,\s$%]/g, '')); return Number.isFinite(n) ? n : null; };

// ---------- formatting
export const esc = v => String(v ?? '—').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function f(v, d = 1) { if (v == null || !isFinite(v)) return '—'; const s = Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d }); return (v < 0 ? '−' : '') + s; }
export const pct = (v, d = 0) => v == null ? '—' : f(100 * v, d) + '%';
export const median = a => { const s = a.filter(v => v != null && isFinite(v)).sort((x, y) => x - y); if (!s.length) return null; const i = (s.length - 1) / 2; return (s[Math.floor(i)] + s[Math.ceil(i)]) / 2; };
export const q = (a, p) => { const s = a.filter(v => v != null && isFinite(v)).sort((x, y) => x - y); if (!s.length) return null; const i = (s.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return s[lo] + (s[hi] - s[lo]) * (i - lo); };
export const sum = a => a.reduce((x, y) => x + (y ?? 0), 0);
export function groupBy(rows, fn) { const m = new Map(); for (const r of rows) { const k = fn(r); if (!m.has(k)) m.set(k, []); m.get(k).push(r); } return m; }
export const setupOf = g => `${g.model} ${g.precision}`;
export const rowId = r => `${r.model}|${r.precision}|${r.suite}`;

// ---------- the one temperature scale (blue cool to red hot), from a colour-blind safe diverging palette
const STOPS = ['#313695', '#4575b4', '#74add1', '#abd9e9', '#fee090', '#fdae61', '#f46d43', '#d73027', '#a50026'];
function mix(a, b, t) { const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16); const ch = s => [(s >> 16) & 255, (s >> 8) & 255, s & 255]; const A = ch(pa), B = ch(pb); return `rgb(${A.map((x, i) => Math.round(x + (B[i] - x) * t)).join(',')})`; }
export function tempColor(c, lo = 40, hi = 95) { if (c == null || !isFinite(c)) return 'transparent'; const t = Math.max(0, Math.min(1, (c - lo) / (hi - lo))) * (STOPS.length - 1); const i = Math.min(STOPS.length - 2, Math.floor(t)); return mix(STOPS[i], STOPS[i + 1], t - i); }
export const OUTCOME = { verified: '#2fb57c', completed: '#e0a83a', failed: '#e06a3a' };
export const outcomeOf = g => g.verified ? 'verified' : g.completed ? 'completed' : 'failed';
export const outcomeLabel = g => g.verified ? '✓ verified' : g.completed ? '○ completed, not verified' : '✕ not completed';

// ---------- hover cards: any element with data-tip (HTML) shows a card within one frame
let tip;
export function initTips() {
  if (tip) return; tip = document.createElement('div'); tip.id = 'hg-tip'; tip.setAttribute('role', 'tooltip'); document.body.appendChild(tip);
  const show = (e, el) => { tip.innerHTML = el.dataset.tip; tip.classList.add('on'); move(e); };
  const move = e => { const x = Math.min(innerWidth - 350, e.clientX + 14), y = Math.min(innerHeight - tip.offsetHeight - 8, e.clientY + 14); tip.style.left = x + 'px'; tip.style.top = y + 'px'; };
  document.addEventListener('pointerover', e => { const el = e.target.closest?.('[data-tip]'); if (el) show(e, el); });
  document.addEventListener('pointermove', e => { if (tip.classList.contains('on')) move(e); });
  document.addEventListener('pointerout', e => { const el = e.target.closest?.('[data-tip]'); if (el && !el.contains(e.relatedTarget)) tip.classList.remove('on'); });
  document.addEventListener('focusin', e => { const el = e.target.closest?.('[data-tip]'); if (el) { const r = el.getBoundingClientRect(); show({ clientX: r.right, clientY: r.top }, el); } });
  document.addEventListener('focusout', () => tip.classList.remove('on'));
}
export const tipAttr = html => ` data-tip="${esc(html)}" tabindex="0"`;

// ---------- motion: reveal once, count up once, all off under reduced motion
export const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
let io;
export function reveal(root = document) {
  const els = root.querySelectorAll('.hg-reveal:not(.on)');
  if (reduced() || !('IntersectionObserver' in window)) { els.forEach(e => e.classList.add('on')); return; }
  io ??= new IntersectionObserver(es => es.forEach(x => { if (x.isIntersecting) { x.target.classList.add('on'); io.unobserve(x.target); countUp(x.target); } }), { threshold: .15 });
  els.forEach(e => io.observe(e));
}
export function countUp(root) {
  root.querySelectorAll?.('[data-count]').forEach(el => {
    const end = parseFloat(el.dataset.count), d = +(el.dataset.dec || 0), suf = el.dataset.suf || '';
    if (!isFinite(end) || reduced()) { el.textContent = isFinite(end) ? f(end, d) + suf : '—'; return; }
    const t0 = performance.now(), dur = 1300;
    const step = t => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = f(end * e, d) + suf; if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
}

// ---------- tiny SVG line chart: series of {x[], y[], color, width, dash, label}, optional shaded bands and h-lines
export function lineChart({ series = [], bands = [], hlines = [], marks = [], w = 900, h = 260, xlab = '', ylab = '', ylo, yhi, xlo, xhi, id = '' }) {
  const pad = { l: 46, r: 14, t: 10, b: 30 }, all = series.flatMap(s => s.y.filter(v => v != null));
  const xs = series.flatMap(s => s.x);
  xlo ??= Math.min(...xs); xhi ??= Math.max(...xs); ylo ??= Math.floor(Math.min(...all, ...hlines.map(l => l.y)) - 2); yhi ??= Math.ceil(Math.max(...all, ...hlines.map(l => l.y)) + 2);
  const X = v => pad.l + (v - xlo) / ((xhi - xlo) || 1) * (w - pad.l - pad.r), Y = v => h - pad.b - (v - ylo) / ((yhi - ylo) || 1) * (h - pad.t - pad.b);
  const path = s => { let d = '', pen = false; s.x.forEach((x, i) => { const y = s.y[i]; if (y == null) { pen = false; return; } d += (pen ? 'L' : 'M') + X(x).toFixed(1) + ' ' + Y(y).toFixed(1); pen = true; }); return d; };
  const ticks = (lo, hi, n) => { const st = Math.pow(10, Math.floor(Math.log10((hi - lo) / n || 1))), m = [1, 2, 5, 10].find(k => (hi - lo) / (st * k) <= n) * st; const out = []; for (let v = Math.ceil(lo / m) * m; v <= hi + 1e-9; v += m) out.push(+v.toFixed(6)); return out; };
  return `<svg class="hg-svg" viewBox="0 0 ${w} ${h}" ${id ? `id="${id}"` : ''} role="img" aria-label="${esc(ylab)} against ${esc(xlab)}">
    <g class="grid">${ticks(ylo, yhi, 5).map(v => `<line x1="${pad.l}" x2="${w - pad.r}" y1="${Y(v)}" y2="${Y(v)}"/>`).join('')}</g>
    ${bands.map(b => `<rect class="${b.cls || ''}" x="${X(b.x0)}" y="${pad.t}" width="${Math.max(1, X(b.x1) - X(b.x0))}" height="${h - pad.t - pad.b}" fill="${b.color}" fill-opacity="${b.op ?? .16}"${b.tip ? tipAttr(b.tip) : ''}/>`).join('')}
    ${hlines.map(l => `<line x1="${pad.l}" x2="${w - pad.r}" y1="${Y(l.y)}" y2="${Y(l.y)}" stroke="${l.color}" stroke-dasharray="5 4"/><text x="${w - pad.r - 4}" y="${Y(l.y) - 4}" text-anchor="end" style="fill:${l.color}">${esc(l.label)}</text>`).join('')}
    ${series.map(s => `<path d="${path(s)}" fill="none" stroke="${s.color}" stroke-width="${s.width || 1.6}" ${s.dash ? `stroke-dasharray="${s.dash}"` : ''} stroke-linejoin="round"/>`).join('')}
    ${marks.map(m => `<circle cx="${X(m.x)}" cy="${Y(m.y)}" r="${m.r || 4}" fill="${m.color}"${m.tip ? tipAttr(m.tip) : ''}/>`).join('')}
    <g class="ax"><line x1="${pad.l}" x2="${w - pad.r}" y1="${h - pad.b}" y2="${h - pad.b}"/><line x1="${pad.l}" x2="${pad.l}" y1="${pad.t}" y2="${h - pad.b}"/></g>
    ${ticks(ylo, yhi, 5).map(v => `<text x="${pad.l - 6}" y="${Y(v) + 4}" text-anchor="end">${v}</text>`).join('')}
    ${ticks(xlo, xhi, 8).map(v => `<text x="${X(v)}" y="${h - 10}" text-anchor="middle">${v}</text>`).join('')}
    <text x="${w / 2}" y="${h - 1}" text-anchor="middle">${esc(xlab)}</text><text transform="translate(11 ${h / 2}) rotate(-90)" text-anchor="middle">${esc(ylab)}</text></svg>`;
}
// temperature trace coloured by temperature (one segment per sample pair; gaps stay gaps)
export function heatPath(x, y, X, Y, lo = 40, hi = 95, width = 2) {
  let out = '';
  for (let i = 1; i < y.length; i++) { if (y[i] == null || y[i - 1] == null) continue; out += `<line x1="${X(x[i - 1]).toFixed(1)}" y1="${Y(y[i - 1]).toFixed(1)}" x2="${X(x[i]).toFixed(1)}" y2="${Y(y[i]).toFixed(1)}" stroke="${tempColor((y[i] + y[i - 1]) / 2, lo, hi)}" stroke-width="${width}" stroke-linecap="round"/>`; }
  return out;
}
// horizontal bars: items {label, v, color, tip}
export function hbar(items, { unit = '', w = 560, row = 24 } = {}) {
  const mx = Math.max(...items.map(i => i.v ?? 0), 1e-9), lw = 190, h = items.length * row + 8;
  return `<svg class="hg-svg" viewBox="0 0 ${w} ${h}" style="max-width:${w}px" role="img" aria-label="bar chart">${items.map((it, i) => `<g${it.tip ? tipAttr(it.tip) : ''}><text x="${lw - 8}" y="${i * row + 17}" text-anchor="end">${esc(it.label)}</text><rect x="${lw}" y="${i * row + 5}" width="${Math.max(1, (w - lw - 70) * (it.v ?? 0) / mx)}" height="${row - 9}" rx="4" fill="${it.color}"><animate attributeName="width" from="0" to="${Math.max(1, (w - lw - 70) * (it.v ?? 0) / mx)}" dur=".5s" fill="freeze"/></rect><text x="${lw + 6 + (w - lw - 70) * (it.v ?? 0) / mx}" y="${i * row + 17}">${it.v == null ? '—' : f(it.v, it.d ?? 1) + unit}</text></g>`).join('')}</svg>`;
}
export function sortTable(root) {
  root.querySelectorAll('table').forEach(t => t.querySelectorAll('th[data-sort]').forEach((th, i) => {
    th.tabIndex = 0; th.setAttribute('role', 'button');
    const go = () => {
      const body = t.tBodies[0], rows = [...body.rows], dir = th.dataset.dir === 'asc' ? -1 : 1;
      t.querySelectorAll('th').forEach(x => delete x.dataset.dir); th.dataset.dir = dir === 1 ? 'asc' : 'desc';
      const val = r => { const c = r.cells[i]; const v = c?.dataset.v ?? c?.textContent ?? ''; const n = parseFloat(v); return v === '' || isNaN(n) ? String(v) : n; };
      rows.sort((a, b) => { const x = val(a), y = val(b); return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))) * dir; });
      if (!reduced()) rows.forEach(r => r.animate?.([{ opacity: .35 }, { opacity: 1 }], { duration: 260 }));
      rows.forEach(r => body.appendChild(r));
    };
    th.onclick = go; th.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } };
  }));
}
export function download(name, rows) {
  const blob = new Blob([rows.map(r => r.map(v => '"' + String(v ?? '').replaceAll('"', '""') + '"').join(',')).join('\r\n')], { type: 'text/csv' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
export function sel(id, label, opts, value) { return `<label>${esc(label)}<select id="${id}">${Object.entries(opts).map(([k, v]) => `<option value="${esc(k)}"${String(k) === String(value) ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></label>`; }
// A release is built only when every check passes, so the public site carries no banner. A local --draft build says so.
export function provisional() { return C.man?.draft || C.lb?.draft ? `<div class="hg-banner" role="status"><b>Local draft.</b> Built with --draft: not every check passed. This copy is never released.</div>` : ''; }
