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
    ${p.length === 2 ? `<a class="pin-go" href="#compare/${p.map(encodeURIComponent).join(',')}">Compare the two →</a>` : '<small>pin one more to compare</small>'} <a class="pin-go" href="#sets/${encodeURIComponent(p.join(','))}">Keep as a set →</a>`;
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

// the generated decision sentence: how many met the limits, which of them are on the measured frontier (successful
// goals per hour against TESG, within each suite), and whether the frontier's TESG ordering holds in every round
const inScopeG = g => g.in_b == null || !!g.in_b;
const roundTesg = r => [1, 2, 3].map(k => { const x = C.goals.filter(g => rowId(g) === rowId(r) && inScopeG(g) && g.round === k), n = x.filter(g => g.verified).length; return x.length && n ? x.reduce((a, g) => a + (g.teg ?? 0), 0) / n : null; });
function decisionSentence(met, suiteNames) {
  if (!met.length) return 'No configuration met every limit.';
  const lead = `${met.length === 1 ? 'One configuration' : `${met.length} configurations`} met every limit on ${suiteNames}.`;
  const front = met.filter(a => !met.some(b => b !== a && b.suite === a.suite && b.verified_per_h >= a.verified_per_h && b.tesg <= a.tesg && (b.verified_per_h > a.verified_per_h || b.tesg < a.tesg)));
  if (met.length < 2 || !front.length) return lead;
  const nm = r => `${r.model} ${r.precision}`, names = front.map(nm);
  let tail = '';
  if (front.length === 2) {
    const [a, b] = front.map(roundTesg), both = a.map((x, i) => x != null && b[i] != null), n = both.filter(Boolean).length;
    const aw = a.filter((x, i) => both[i] && x < b[i]).length;
    tail = !n ? '' : aw === n || aw === 0 ? ` ${esc(aw === n ? names[0] : names[1])} has the lower TESG in all ${n} rounds.` : ' Their TESG ordering changes by round.';
  }
  return `${lead} ${front.length === 1 ? `${esc(names[0])} is on the measured frontier.` : `${names.map(esc).join(' and ')} are on the measured frontier.`}${tail} Observed success over the released goals; a point estimate, not a guarantee.`;
}

export async function decide(arg = '') {
  await loadCampaign();
  const rows = C.lb?.rows || [], ex = C.lb?.excluded || [], st = parseState(arg);
  const suites = [...new Set(rows.map(r => r.suite))];
  const v = $('view');
  v.innerHTML = head('Engineering', 'Which configurations meet your limits?', 'Set the limits your deployment must respect. Each configuration is marked as meeting them, violating them (with the limit it breaks and by how much) or lacking the evidence to say. Costs per successful goal follow the leaderboard rule: every in-scope goal’s cost, failures included, over the successful goals.') +
    `<div class="panel dec-form"><div class="dec-grid">${LIMITS.map(([k, lab, unit]) => `<label>${esc(lab)} <span><input type="number" step="any" id="lim-${k}" value="${esc(st[k] ?? '')}" placeholder="no limit"> ${esc(unit)}</span></label>`).join('')}</div>
      <div class="dec-row"><span>Suites and workflows</span>${suites.map(s => (C.lb?.heat_only || {})[s] ? `<label class="chk" title="success is not measured for this suite (harness fault): no cost per successful goal to plot"><input type="checkbox" disabled> ${esc(pub(s))} (heat only, <a href="#leaderboard">thermal table</a>)</label>` : `<label class="chk"><input type="checkbox" data-suite="${esc(s)}"${!st.suites || st.suites.split(',').includes(s) ? ' checked' : ''}> ${esc(pub(s))}</label>`).join('')}</div>
      <div class="dec-row"><span>Thermal interruptions</span><label class="chk"><input type="radio" name="intr" value="allow"${st.intr !== 'exclude' ? ' checked' : ''}> allowed</label><label class="chk"><input type="radio" name="intr" value="exclude"${st.intr === 'exclude' ? ' checked' : ''}> exclude configurations with any</label></div></div>
    <div id="dec-out"></div>`;
  const read = () => ({ ...Object.fromEntries(LIMITS.map(([k]) => [k, $('lim-' + k).value])), suites: [...v.querySelectorAll('[data-suite]')].filter(x => x.checked).map(x => x.dataset.suite).join(','), intr: v.querySelector('[name=intr]:checked').value });
  const render = () => {
    const s = read(), sel = new Set(s.suites.split(','));
    history.replaceState(null, '', '#decide/' + Object.entries(s).filter(([, x]) => x !== '' && x != null).map(([k, x]) => `${k}=${encodeURIComponent(x)}`).join('&'));
    const res = rows.filter(r => sel.has(r.suite)).map(r => {
      if ((C.lb?.heat_only || {})[r.suite]) return { r, verdict: 'nc', why: ['reported for heat only (the reason is stated under the leaderboard)'] };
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
    $('dec-out').innerHTML = `<p class="dec-answer">${anyLimit ? decisionSentence(res.filter(x => x.verdict === 'yes').map(x => x.r), [...sel].filter(Boolean).map(pub).join(', ')) : 'No limits selected. Enter a limit above to evaluate these configurations.'}</p>
      <p class="status"><a href="#pareto/y=tesg&suites=${encodeURIComponent(s.suites)}">Open the same suites in the Pareto view →</a></p>
      <div class="scroll"><table class="dec"><thead><tr><th class="left">Configuration</th><th class="left">Verdict</th><th class="left">Constraints, measured value and margin</th><th>Success rate</th><th>Successful goals/h</th><th>TESG</th><th></th></tr></thead><tbody>
      ${res.map(({ r, verdict, why, missing = [] }) => `<tr><td class="left"><a href="#row/${encodeURIComponent(rowId(r))}">${esc(name(r))}</a></td><td class="left"><span class="ob-st ob-st-${V[verdict][1]}">${V[verdict][0]}</span></td>
        <td class="left">${verdict === 'nc' ? esc(why.join('; ')) : [...why.map(w => `<span class="${w.ok ? 'm-ok' : 'm-bad'}">${esc(w.lab.replace(/^(Minimum|Maximum) /, ''))}: ${f(w.val, w.unit === '%' || w.unit === '°C' ? 1 : w.unit === 'eq. cycles' ? 2 : 1)} ${esc(w.unit)} (${w.ok ? 'margin' : 'over by'} ${f(Math.abs(w.margin), 1)})</span>`), ...missing.map(m => `<span class="m-ins">${esc(m)}</span>`)].join('<br>') || '<span class="status">no limits set</span>'}</td>
        <td>${r.success_rate == null ? '—' : f(100 * r.success_rate, 1) + '%'}</td><td>${f(r.verified_per_h, 2)}</td><td>${f(r.tesg, 1)}</td><td>${r.heat_only || (C.lb?.heat_only || {})[r.suite] ? '<a class="status" href="#leaderboard" title="success is not measured for this suite (harness fault); its thermal table is under the leaderboard">heat only</a>' : pinButton(rowId(r))}</td></tr>`).join('')}
      </tbody></table></div>
      ${ex.length ? `<h3>Not comparable</h3><p class="status">Configurations the thermal policy stopped before they completed the common suite: their goals stay in the heat measurements, but they cannot meet or violate a limit on cost per successful goal.</p><ul>${ex.map(x => `<li><b>${esc(x.model)} ${esc(x.precision)}</b>: ${esc(x.reason)}</li>`).join('')}</ul>` : ''}`;
    wirePins($('dec-out'));
  };
  v.querySelectorAll('input').forEach(i => i.oninput = render);
  render();
}

// ---------- Pareto view
const AXES = { tesg: ['TESG', 'eq. s', r => r.tesg], tcsg: ['TCSG', 'eq. cycles', r => r.tcsg], epsg: ['EpSG', 'J', r => r.epsg_j], peak: ['Peak, 95th percentile', '°C', r => r.peak_p95] };
const niceStep = span => { const e = Math.pow(10, Math.floor(Math.log10(span / 5))), m = span / 5 / e; return (m > 5 ? 10 : m > 2 ? 5 : m > 1 ? 2 : 1) * e; };
const linTicks = (a, z) => { const st = niceStep(z - a || 1), out = []; for (let v = Math.ceil(a / st) * st; v <= z + 1e-9; v += st) out.push(+v.toPrecision(10)); return out; };
const logTicks = (a, z) => { const out = []; for (let e = Math.floor(Math.log10(a)); e <= Math.ceil(Math.log10(z)); e++) for (const m of [1, 2, 5]) { const v = m * 10 ** e; if (v >= a && v <= z) out.push(v); } return out; };
const tickTxt = v => v >= 100 ? f(v, 0) : v >= 10 ? f(v, v % 1 ? 1 : 0) : v >= 1 ? f(v, v % 1 ? 1 : 0) : String(+v.toPrecision(2));
// frontier points that nearly coincide on the chart are listed side by side, with two decimals
function nearPairs(F, yl, yu) {
  const out = [];
  for (let i = 0; i < F.length; i++) for (let j = i + 1; j < F.length; j++) {
    const a = F[i], b = F[j];
    if (a.r.suite === b.r.suite && Math.abs(a.x - b.x) <= 0.03 * Math.max(a.x, b.x) && Math.abs(a.y - b.y) <= 0.05 * Math.max(a.y, b.y)) out.push([a, b]);
  }
  return out.map(([a, b]) => `<div class="panel"><b>Two frontier points nearly coincide (${esc(pub(a.r.suite))})</b><table><thead><tr><th class="left">Configuration</th><th>Successful goals/h</th><th>${esc(yl)} (${esc(yu)})</th><th>Success</th></tr></thead><tbody>
    ${[a, b].map(p => `<tr><td class="left"><a href="#row/${encodeURIComponent(rowId(p.r))}">${esc(name(p.r))}</a></td><td>${f(p.x, 2)}</td><td>${f(p.y, 2)}</td><td>${p.r.success_rate == null ? '—' : f(100 * p.r.success_rate, 1) + '%'}</td></tr>`).join('')}</tbody></table>
    <p class="status">Differences this small are best read round by round; <a href="#compare/${encodeURIComponent(rowId(a.r) + ',' + rowId(b.r))}">compare them round by round →</a></p></div>`).join('');
}
function paretoSvg(P, front, yl, yu, Wv = 900) {
  // drawn at the width it is shown at (at least 360), so labels keep their real size on a phone
  const W = Wv, H = Math.max(300, Math.round(W * 0.42)), l = 72, r = 24, t = 16, b = 52, xs = P.map(p => p.x), ys = P.map(p => p.y);
  const xa = Math.min(...xs), xz = Math.max(...xs), ya = Math.min(...ys), yz = Math.max(...ys), logY = yz / Math.max(1e-9, ya) > 8;
  const xp = (xz - xa) * 0.08 || xa * 0.1 || 1, x0 = Math.max(0, xa - xp), x1 = xz + xp;
  const ty = v => logY ? Math.log10(v) : v, yp = logY ? 0.08 : (yz - ya) * 0.1 || ya * 0.1 || 1;
  const y0 = logY ? ty(ya) - yp : Math.max(0, ya - yp), y1 = logY ? ty(yz) + yp : yz + yp;
  const X = q => l + (q - x0) / ((x1 - x0) || 1) * (W - l - r), Y = q => H - b - (ty(q) - y0) / ((y1 - y0) || 1) * (H - t - b);
  const yt = logY ? logTicks(10 ** y0, 10 ** y1) : linTicks(y0, y1), xt = linTicks(x0, x1);
  const frs = [...new Set(P.map(p => p.r.suite))].map(su => P.filter(p => front.has(p.r) && p.r.suite === su).sort((a, c) => a.x - c.x));
  const col = s => /agentic/.test(s) ? 'var(--agent)' : 'var(--linear)';
  // greedy label placement: frontier points first, four candidate positions, keep the first that overlaps nothing
  const boxes = P.map(p => [X(p.x) - 8, Y(p.y) - 8, X(p.x) + 8, Y(p.y) + 8]), labs = [];
  const hit = (q, B) => B.some(o => q[0] < o[2] && q[2] > o[0] && q[1] < o[3] && q[3] > o[1]);
  [...P].sort((a, c) => front.has(c.r) - front.has(a.r)).forEach(p => {
    const txt = `${p.r.model} ${p.r.precision}`, w = txt.length * 6.6, cx = X(p.x), cy = Y(p.y);
    for (const [dx, dy, an] of [[11, 4, 'start'], [-11, 4, 'end'], [0, -12, 'middle'], [0, 20, 'middle']]) {
      const x = cx + dx, y = cy + dy, bx = an === 'start' ? [x, y - 11, x + w, y + 3] : an === 'end' ? [x - w, y - 11, x, y + 3] : [x - w / 2, y - 11, x + w / 2, y + 3];
      if (bx[0] < l || bx[2] > W - 2 || bx[1] < 0 || bx[3] > H - b) continue;
      if (!hit(bx, boxes.filter((_, i) => P[i] !== p)) && !hit(bx, labs.map(z => z.bx))) { labs.push({ x, y, an, txt, bx, on: front.has(p.r) }); break; }
    }
  });
  return `<svg class="hg-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="successful goals per hour against ${esc(yl)}">
    ${yt.map(v => `<line x1="${l}" y1="${Y(v)}" x2="${W - r}" y2="${Y(v)}" stroke="var(--line)" stroke-opacity=".5"/><text x="${l - 8}" y="${Y(v) + 4}" text-anchor="end" style="font-size:12px;fill:var(--sub)">${tickTxt(v)}</text>`).join('')}
    ${xt.map(v => `<line x1="${X(v)}" y1="${H - b}" x2="${X(v)}" y2="${H - b + 5}" stroke="var(--line)"/><text x="${X(v)}" y="${H - b + 19}" text-anchor="middle" style="font-size:12px;fill:var(--sub)">${tickTxt(v)}</text>`).join('')}
    <line x1="${l}" y1="${H - b}" x2="${W - r}" y2="${H - b}" stroke="var(--line)"/><line x1="${l}" y1="${t}" x2="${l}" y2="${H - b}" stroke="var(--line)"/>
    ${frs.filter(fr => fr.length > 1).map(fr => `<path d="${fr.map((p, i) => (i ? 'L' : 'M') + X(p.x).toFixed(1) + ' ' + Y(p.y).toFixed(1)).join('')}" fill="none" stroke="var(--cool)" stroke-width="2" stroke-dasharray="6 4"/>`).join('')}
    ${P.map(p => `<a href="#row/${encodeURIComponent(rowId(p.r))}" aria-label="${esc(name(p.r))}"><circle cx="${X(p.x)}" cy="${Y(p.y)}" r="${front.has(p.r) ? 7.5 : 5.5}" fill="${col(p.r.suite)}" fill-opacity="${front.has(p.r) ? 1 : .5}" stroke="${front.has(p.r) ? 'var(--ink)' : 'none'}" stroke-width="1.5"><title>${esc(name(p.r))}: ${f(p.x, 2)} successful goals/h, ${esc(yl)} ${f(p.y, 2)} ${esc(yu)}</title></circle></a>`).join('')}
    ${labs.map(z => `<text x="${z.x}" y="${z.y}" text-anchor="${z.an}" style="font-size:12px;fill:var(--${z.on ? 'ink' : 'sub'});${z.on ? 'font-weight:600' : ''}">${esc(z.txt)}</text>`).join('')}
    <text x="${(l + W - r) / 2}" y="${H - 10}" text-anchor="middle" style="font-size:13px;fill:var(--sub)">successful goals per hour →</text>
    <text x="16" y="${(t + H - b) / 2}" transform="rotate(-90 16 ${(t + H - b) / 2})" text-anchor="middle" style="font-size:13px;fill:var(--sub)">${esc(yl)} (${esc(yu)})${logY ? ', log scale' : ''} · lower is better</text></svg>`;
}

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
    // one panel per workflow, each with its own scale; numeric ticks (1, 2, 5 per decade on a log axis); labels placed
    // only where they collide with no other label or point (the rest stay in the tooltip and the table below)
    const groups = [['agentic', 'Agentic workflow'], ['single', 'Single call workflow']].map(([k, t]) => [t, P.filter(p => (/agentic/.test(p.r.suite)) === (k === 'agentic'))]).filter(([, g]) => g.length);
    $('par-c').innerHTML = P.length ? groups.map(([t, G]) => `<div class="par-panel"><h3>${esc(t)}</h3>${paretoSvg(G, front, yl, yu, Math.max(360, Math.min(900, ($('par-c').clientWidth || 900) - 24)))}</div>`).join('') +
      nearPairs(P.filter(p => front.has(p.r)), yl, yu) +
      `<p class="status">outlined: on the frontier of its suite · dashed line joins the frontier · unlabelled points are named in their tooltip and in the table</p>` : '<p class="status">No configuration with a cost per successful goal in the chosen suites.</p>';
    $('par-t').innerHTML = `<div class="scroll"><table><thead><tr><th class="left">Configuration</th><th>Successful goals/h</th><th>${esc(yl)} (${esc(yu)})</th><th class="left">Frontier</th><th></th></tr></thead><tbody>${P.sort((a, c) => a.y - c.y).map(p => `<tr><td class="left"><a href="#row/${encodeURIComponent(rowId(p.r))}">${esc(name(p.r))}</a></td><td>${f(p.x, 2)}</td><td>${f(p.y, 2)}</td><td class="left">${front.has(p.r) ? '<b>on the frontier</b>' : 'dominated'}</td><td>${pinButton(rowId(p.r))}</td></tr>`).join('')}</tbody></table></div>`;
    wirePins($('par-t'));
  };
  v.querySelectorAll('select,input').forEach(i => i.onchange = render);
  render();
}
