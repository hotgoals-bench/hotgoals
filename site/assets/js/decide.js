// Engineering decisions on the released leaderboard rows: the decision explorer (#decide), the Pareto view (#pareto)
// and comparison pins (a tray on every page; two pinned configurations open in Compare).
// Rows, values and counts come from leaderboard.json only; nothing is recomputed here.
import { C, loadCampaign, esc, f, rowId } from './kit.js';

const $ = id => document.getElementById(id);
const head = (eye, title, lead) => `<div class="eyebrow">${esc(eye)}</div><h1>${title}</h1>${lead ? `<p class="lead">${lead}</p>` : ''}`;
const pub = s => String(s || '').replace('linear', 'single call');
const name = r => `${r.model} ${r.precision} · ${pub(r.suite)}`;

// ---------- pins (per browser; never required for any page to work)
const PIN_KEY = 'hg_pins';
export function getPins() { try { return JSON.parse(localStorage.getItem(PIN_KEY) || '[]').slice(0, 2); } catch { return []; } }
function setPins(p) { try { localStorage.setItem(PIN_KEY, JSON.stringify(p.slice(-2))); } catch { /* storage off: pins last for this page only */ } window.__pins = p.slice(-2); tray(); }
export function togglePin(id) { const p = (window.__pins ?? getPins()).slice(); const i = p.indexOf(id); if (i >= 0) p.splice(i, 1); else p.push(id); setPins(p); document.querySelectorAll(`[data-pin]`).forEach(b => { b.classList.toggle('on', (window.__pins || []).includes(b.dataset.pin)); b.textContent = b.classList.contains('on') ? 'Pinned' : 'Pin'; }); }
export const pinButton = id => `<button type="button" class="pin${getPins().includes(id) ? ' on' : ''}" data-pin="${esc(id)}">${getPins().includes(id) ? 'Pinned' : 'Pin'}</button>`;
export function wirePins(root = document) { root.querySelectorAll('[data-pin]').forEach(b => b.onclick = e => { e.stopPropagation(); togglePin(b.dataset.pin); }); }
export function tray() {
  let t = document.getElementById('pin-tray');
  const p = window.__pins ?? getPins();
  if (!p.length) { t?.remove(); return; }
  if (!t) { t = document.createElement('aside'); t.id = 'pin-tray'; t.setAttribute('aria-label', 'pinned configurations'); document.body.appendChild(t); }
  const lab = id => { const [m, pr, s] = id.split('|'); return `${m} ${pr} · ${pub(s)}`; };
  t.innerHTML = `<b>Pinned</b>${p.map(id => `<span>${esc(lab(id))} <button type="button" data-unpin="${esc(id)}" aria-label="unpin">×</button></span>`).join('')}
    ${p.length === 2 ? `<a class="pin-go" href="#compare/${p.map(encodeURIComponent).join(',')}">Compare the two →</a>` : '<small>pin one more to compare</small>'}`;
  t.querySelectorAll('[data-unpin]').forEach(b => b.onclick = () => togglePin(b.dataset.unpin));
}

// ---------- decision explorer
const LIMITS = [
  ['sr', 'Minimum success rate', '%', r => r.success_rate == null ? null : 100 * r.success_rate, 'min'],
  ['gph', 'Minimum successful goals per hour', '/h', r => r.verified_per_h, 'min'],
  ['peak', 'Maximum peak, 95th percentile', '°C', r => r.peak_p95, 'max'],
  ['tesg', 'Maximum exposure per successful goal (TESG)', 'eq. s', r => r.tesg, 'max'],
  ['tcsg', 'Maximum cycling per successful goal (TCSG)', 'eq. cycles', r => r.tcsg, 'max'],
  ['epsg', 'Maximum energy per successful goal (EpSG)', 'J', r => r.epsg_j, 'max'],
];
const parseState = arg => Object.fromEntries(String(arg || '').split('&').filter(Boolean).map(kv => kv.split('=').map(decodeURIComponent)));

export async function decide(arg = '') {
  await loadCampaign();
  const rows = C.lb?.rows || [], ex = C.lb?.excluded || [], st = parseState(arg);
  const suites = [...new Set(rows.map(r => r.suite))];
  const v = $('view');
  v.innerHTML = head('Engineering', 'Which configurations meet your limits?', 'Set the limits your deployment must respect. Each configuration is marked as meeting them, violating them (with the limit it breaks and by how much) or lacking the evidence to say. Costs per successful goal follow the leaderboard rule: every in-scope goal’s cost, failures included, over the successful goals.') +
    `<div class="panel dec-form"><div class="dec-grid">${LIMITS.map(([k, lab, unit]) => `<label>${esc(lab)} <span><input type="number" step="any" id="lim-${k}" value="${esc(st[k] ?? '')}" placeholder="no limit"> ${esc(unit)}</span></label>`).join('')}</div>
      <div class="dec-row"><span>Suites and workflows</span>${suites.map(s => `<label class="chk"><input type="checkbox" data-suite="${esc(s)}"${!st.suites || st.suites.split(',').includes(s) ? ' checked' : ''}> ${esc(pub(s))}</label>`).join('')}</div>
      <div class="dec-row"><span>Thermal interruptions</span><label class="chk"><input type="radio" name="intr" value="allow"${st.intr !== 'exclude' ? ' checked' : ''}> allowed</label><label class="chk"><input type="radio" name="intr" value="exclude"${st.intr === 'exclude' ? ' checked' : ''}> exclude configurations with any</label></div></div>
    <div id="dec-out"></div>`;
  const read = () => ({ ...Object.fromEntries(LIMITS.map(([k]) => [k, $('lim-' + k).value])), suites: [...v.querySelectorAll('[data-suite]')].filter(x => x.checked).map(x => x.dataset.suite).join(','), intr: v.querySelector('[name=intr]:checked').value });
  const render = () => {
    const s = read(), sel = new Set(s.suites.split(','));
    history.replaceState(null, '', '#decide/' + Object.entries(s).filter(([, x]) => x !== '' && x != null).map(([k, x]) => `${k}=${encodeURIComponent(x)}`).join('&'));
    const res = rows.filter(r => sel.has(r.suite)).map(r => {
      if (s.intr === 'exclude' && r.interrupted_n > 0) return { r, verdict: 'nc', why: [`${r.interrupted_n} goal(s) thermally interrupted`] };
      const why = [], missing = [];
      for (const [k, lab, unit, get, kind] of LIMITS) {
        const lim = s[k] === '' ? null : +s[k]; if (lim == null || !Number.isFinite(lim)) continue;
        const val = get(r);
        if (val == null || !Number.isFinite(val)) { missing.push(`${lab.toLowerCase()}: no value (${r.scope_verified_n ?? r.verified_n ?? 0} successful goals)`); continue; }
        const margin = kind === 'min' ? val - lim : lim - val;
        why.push({ lab, unit, val, lim, margin, ok: margin >= 0 });
      }
      const bad = why.filter(w => !w.ok);
      return { r, verdict: bad.length ? 'no' : missing.length ? 'ins' : 'yes', why, missing };
    });
    const anyLimit = LIMITS.some(([k]) => s[k] !== '' && Number.isFinite(+s[k]));
    if (!anyLimit) res.forEach(x => { if (x.verdict !== 'nc') x.verdict = 'ne'; });
    const order = { yes: 0, ins: 1, no: 2, ne: 3, nc: 4 };
    res.sort((a, b) => order[a.verdict] - order[b.verdict] || (a.r.tesg ?? 1e18) - (b.r.tesg ?? 1e18));
    const V = { yes: ['meets', 'M'], no: ['violates', 'R'], ins: ['insufficient evidence', 'U'], nc: ['not comparable', 'U'], ne: ['not evaluated', 'U'] };
    $('dec-out').innerHTML = `<p class="dec-answer">${anyLimit ? `<b>${res.filter(x => x.verdict === 'yes').length} of ${res.length}</b> configurations meet every limit you set.` : 'No limits selected. Enter a limit above to evaluate these configurations.'}</p>
      <div class="scroll"><table class="dec"><thead><tr><th class="left">Configuration</th><th class="left">Verdict</th><th class="left">Constraints, measured value and margin</th><th>Success rate</th><th>Successful goals/h</th><th>TESG</th><th></th></tr></thead><tbody>
      ${res.map(({ r, verdict, why, missing = [] }) => `<tr><td class="left"><a href="#row/${encodeURIComponent(rowId(r))}">${esc(name(r))}</a></td><td class="left"><span class="ob-st ob-st-${V[verdict][1]}">${V[verdict][0]}</span></td>
        <td class="left">${verdict === 'nc' ? esc(why.join('; ')) : [...why.map(w => `<span class="${w.ok ? 'm-ok' : 'm-bad'}">${esc(w.lab.replace(/^(Minimum|Maximum) /, ''))}: ${f(w.val, w.unit === '%' || w.unit === '°C' ? 1 : w.unit === 'eq. cycles' ? 2 : 1)} ${esc(w.unit)} (${w.ok ? 'margin' : 'over by'} ${f(Math.abs(w.margin), 1)})</span>`), ...missing.map(m => `<span class="m-ins">${esc(m)}</span>`)].join('<br>') || '<span class="status">no limits set</span>'}</td>
        <td>${r.success_rate == null ? '—' : f(100 * r.success_rate, 1) + '%'}</td><td>${f(r.verified_per_h, 1)}</td><td>${f(r.tesg, 1)}</td><td>${pinButton(rowId(r))}</td></tr>`).join('')}
      </tbody></table></div>
      ${ex.length ? `<h3>Not comparable</h3><p class="status">Configurations the thermal policy stopped before they completed the common suite: their goals stay in the heat measurements, but they cannot meet or violate a limit on cost per successful goal.</p><ul>${ex.map(x => `<li><b>${esc(x.model)} ${esc(x.precision)}</b>: ${esc(x.reason)}</li>`).join('')}</ul>` : ''}`;
    wirePins($('dec-out'));
  };
  v.querySelectorAll('input').forEach(i => i.oninput = render);
  render();
}

// ---------- Pareto view
const AXES = { tesg: ['TESG', 'eq. s', r => r.tesg], tcsg: ['TCSG', 'eq. cycles', r => r.tcsg], epsg: ['EpSG', 'J', r => r.epsg_j], peak: ['Peak, 95th percentile', '°C', r => r.peak_p95] };
export async function pareto(arg = '') {
  await loadCampaign();
  const rows = C.lb?.rows || [], st = parseState(arg), ax = AXES[st.y] ? st.y : 'tesg', suites = [...new Set(rows.map(r => r.suite))];
  const sel = new Set(st.suites ? st.suites.split(',') : suites.filter(s => !/extended/.test(s)));
  const v = $('view');
  v.innerHTML = head('Engineering', 'Throughput against thermal cost', 'Each point is one configuration: successful goals per hour across, thermal cost per successful goal up. A configuration is on the frontier of its suite and workflow when no other one there delivers more successful goals per hour at no greater cost. Points far apart in workflow serve different work; compare within a workflow.') +
    `<div class="controls"><label>Cost <select id="par-y">${Object.entries(AXES).map(([k, a]) => `<option value="${k}"${k === ax ? ' selected' : ''}>${a[0]}</option>`).join('')}</select></label>${suites.map(s => `<label class="chk"><input type="checkbox" data-suite="${esc(s)}"${sel.has(s) ? ' checked' : ''}> ${esc(pub(s))}</label>`).join('')}</div>
    <div class="panel chart" id="par-c"></div><div id="par-t"></div>`;
  const render = () => {
    const y = $('par-y').value, S = new Set([...v.querySelectorAll('[data-suite]')].filter(x => x.checked).map(x => x.dataset.suite)), [yl, yu, gy] = AXES[y];
    history.replaceState(null, '', `#pareto/y=${y}&suites=${encodeURIComponent([...S].join(','))}`);
    const P = rows.filter(r => S.has(r.suite)).map(r => ({ r, x: r.verified_per_h, y: gy(r) })).filter(p => Number.isFinite(p.x) && Number.isFinite(p.y) && p.x > 0);
    // the frontier is found within each suite and workflow: a single call and an agent serve different work
    const front = new Set(P.filter(p => !P.some(q => q !== p && q.r.suite === p.r.suite && q.x >= p.x && q.y <= p.y && (q.x > p.x || q.y < p.y))).map(p => p.r));
    const W = 900, H = 420, l = 70, r = 20, t = 20, b = 50, xs = P.map(p => p.x), ys = P.map(p => p.y);
    const x0 = Math.min(...xs) * 0.92, x1 = Math.max(...xs) * 1.05, logY = Math.max(...ys) / Math.max(1e-9, Math.min(...ys)) > 8;
    const ty = v0 => logY ? Math.log10(v0) : v0, y0 = ty(Math.min(...ys)) - (logY ? 0.1 : 0.08 * (Math.max(...ys) - Math.min(...ys) || 1)), y1 = ty(Math.max(...ys)) + (logY ? 0.1 : 0.08 * (Math.max(...ys) - Math.min(...ys) || 1));
    const X = q => l + (q - x0) / ((x1 - x0) || 1) * (W - l - r), Y = q => H - b - (ty(q) - y0) / ((y1 - y0) || 1) * (H - t - b);
    const frs = [...new Set(P.map(p => p.r.suite))].map(su => P.filter(p => front.has(p.r) && p.r.suite === su).sort((a, c) => a.x - c.x));
    const col = s => /agentic/.test(s) ? 'var(--agent)' : 'var(--linear)';
    $('par-c').innerHTML = P.length ? `<svg class="hg-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="successful goals per hour against ${esc(yl)}">
      <line x1="${l}" y1="${H - b}" x2="${W - r}" y2="${H - b}" stroke="var(--line)"/><line x1="${l}" y1="${t}" x2="${l}" y2="${H - b}" stroke="var(--line)"/>
      ${frs.filter(fr => fr.length > 1).map(fr => `<path d="${fr.map((p, i) => (i ? 'L' : 'M') + X(p.x).toFixed(1) + ' ' + Y(p.y).toFixed(1)).join('')}" fill="none" stroke="var(--cool)" stroke-width="2" stroke-dasharray="6 4"/>`).join('')}
      ${P.map(p => `<g><circle cx="${X(p.x)}" cy="${Y(p.y)}" r="${front.has(p.r) ? 8 : 6}" fill="${col(p.r.suite)}" fill-opacity="${front.has(p.r) ? 1 : .55}" stroke="${front.has(p.r) ? 'var(--ink)' : 'none'}" stroke-width="1.5"><title>${esc(name(p.r))}: ${f(p.x, 2)} successful goals/h, ${esc(yl)} ${f(p.y, 2)} ${esc(yu)}</title></circle>
        <text x="${X(p.x) + 11}" y="${Y(p.y) + 4}" style="font-size:11.5px;fill:var(--ink)">${esc(p.r.model)} ${esc(p.r.precision)}</text></g>`).join('')}
      <text x="${(l + W - r) / 2}" y="${H - 12}" text-anchor="middle" style="font-size:12.5px;fill:var(--sub)">successful goals per hour →</text>
      <text x="16" y="${(t + H - b) / 2}" transform="rotate(-90 16 ${(t + H - b) / 2})" text-anchor="middle" style="font-size:12.5px;fill:var(--sub)">${esc(yl)} (${esc(yu)})${logY ? ', log scale' : ''} ↓ better</text>
      <text x="${l}" y="${H - b + 16}" style="font-size:11px;fill:var(--sub)">${f(x0, 1)}</text><text x="${W - r}" y="${H - b + 16}" text-anchor="end" style="font-size:11px;fill:var(--sub)">${f(x1, 1)}</text></svg>
      <p class="status"><span style="color:var(--agent)">●</span> agentic · <span style="color:var(--linear)">●</span> single call · outlined: on the frontier · dashed line joins the frontier</p>` : '<p class="status">No configuration with a cost per successful goal in the chosen suites.</p>';
    $('par-t').innerHTML = `<div class="scroll"><table><thead><tr><th class="left">Configuration</th><th>Successful goals/h</th><th>${esc(yl)} (${esc(yu)})</th><th class="left">Frontier</th><th></th></tr></thead><tbody>${P.sort((a, c) => a.y - c.y).map(p => `<tr><td class="left"><a href="#row/${encodeURIComponent(rowId(p.r))}">${esc(name(p.r))}</a></td><td>${f(p.x, 2)}</td><td>${f(p.y, 2)}</td><td class="left">${front.has(p.r) ? '<b>on the frontier</b>' : 'dominated'}</td><td>${pinButton(rowId(p.r))}</td></tr>`).join('')}</tbody></table></div>`;
    wirePins($('par-t'));
  };
  v.querySelectorAll('select,input').forEach(i => i.onchange = render);
  render();
}
