// Verify this number (F9): every cost cell of the leaderboard opens how it is made, with the goals behind it.
import { C, esc, f, rowId, download } from './kit.js';

const M = {
  epsg_j: { name: 'Energy per successful goal', sym: 'EpSG', unit: 'kJ', k: 'energy_j', scale: 1e-3, num: 'energy of every goal in scope' },
  tesg: { name: 'Thermal exposure per successful goal', sym: 'TESG', unit: 'eq. s', k: 'teg', scale: 1, num: 'TEG(g) of every goal in scope' },
  tcsg: { name: 'Thermal cycling per successful goal', sym: 'TCSG', unit: 'eq. cycles', k: 'tcg', scale: 1, num: 'TCG(g) of every goal in scope' },
  tesg_runs: { name: 'Thermal exposure per successful goal, over model runs', sym: 'TESG', unit: 'eq. s', k: 'teg_runs', scale: 1, num: 'TEG of every goal in scope, over its model runs' },
  tcsg_runs: { name: 'Thermal cycling per successful goal, over model runs', sym: 'TCSG', unit: 'eq. cycles', k: 'tcg_runs', scale: 1, num: 'TCG of every goal in scope, over its model runs' },
  success_rate: { name: 'Success rate', sym: 'S', unit: '%', k: null, scale: 100, num: 'successful goals' },
};
export const EVIDENCE_KEYS = new Set(Object.keys(M));

function drawer() {
  let d = document.getElementById('drawer');
  if (!d) { d = document.createElement('aside'); d.id = 'drawer'; d.className = 'drawer'; d.setAttribute('aria-label', 'How this number is made'); document.body.appendChild(d); }
  return d;
}
export function closeEvidence() { const d = document.getElementById('drawer'); if (d) d.classList.remove('open'); }

export function openEvidence(r, key, { bnd = 'goals' } = {}) {
  const m = M[key]; if (!m) return;
  const man = C.man || {}, verified = r.verified_n, scope = r.in_scope_n ?? r.goals_run, v = r[key];
  const gs = C.goals.filter(g => rowId(g) === rowId(r));
  const inScope = gs.filter(g => g.in_b === undefined || g.in_b === null ? true : !!g.in_b);
  const succ = inScope.filter(g => g.verified);
  // the paper's rule: per round, the cost of every goal in scope over that round's successful goals; the median of the rounds
  const rounds = [...new Set(inScope.map(g => g.round))].filter(r => r != null).sort((a, b) => a - b);
  const per = rounds.map(r => { const x = inScope.filter(g => g.round === r), v = x.filter(g => g.verified).length, sum = m.k ? x.reduce((s, g) => s + (Number.isFinite(g[m.k]) ? g[m.k] : 0), 0) : null; return { r, n: x.length, v, sum, val: key === 'success_rate' ? null : (v ? sum / v : null) }; });
  const undef = key !== 'success_rate' && verified === 0;
  const eq = key === 'success_rate' ? `S = <i>successful goals</i> / <i>goals in scope</i> = ${verified} / ${scope}, over all rounds`
    : `${m.sym} = median<sub>r</sub> [ Σ<sub>g∈E<sub>r</sub></sub> ${key.startsWith('epsg') ? 'E' : key.startsWith('tesg') ? 'TEG' : 'TCG'}(g) / Σ<sub>g∈E<sub>r</sub></sub> 1{g successful} ]`;
  const shown = undef ? '<span class="undef">undefined (no successful goal)</span>' : (v == null ? '—' : f(v * m.scale, key.startsWith('tcsg') ? 2 : 1) + ' ' + m.unit);
  const ci = r.ci?.[key];
  const d = drawer();
  d.innerHTML = `<button class="iconbtn x" aria-label="Close">close</button>
    <div class="eyebrow">Verify this number</div><h2>${esc(m.name)}</h2>
    <p class="status">${esc(r.model)} ${esc(r.precision)} · ${esc(r.suite)}</p>
    <div class="math eq">${eq}</div>
    <dl class="ev">
      <dt>Value</dt><dd class="num">${shown}</dd>
      ${key === 'success_rate' ? `<dt>Denominator</dt><dd>goals in scope <span class="num">${scope}</span></dd>` : `<dt>Per round</dt><dd><table class="tbl mini"><thead><tr><th>Round</th><th>Numerator</th><th>Successful</th><th>Cost</th></tr></thead><tbody>${per.map(p => `<tr><td>${p.r}</td><td>${f(p.sum * m.scale, 1)}</td><td>${p.v}</td><td>${p.val == null ? '<span class="undef">undefined</span>' : f(p.val * m.scale, key.startsWith('tcsg') ? 2 : 1)}</td></tr>`).join('')}</tbody></table><small>numerator: ${esc(m.num)} in that round; the value is the median of the rounds</small></dd>`}
      <dt>Population E</dt><dd>${esc(r.suite)}, all rounds: <span class="num">${scope}</span> in scope, <span class="num">${r.with_verdict_n ?? '—'}</span> with a verdict, <span class="num">${verified}</span> verified${r.interrupted_n ? `, <span class="num">${r.interrupted_n}</span> thermally interrupted (kept)` : ''}</dd>
      <dt>Boundary</dt><dd>${key.endsWith('_runs') || bnd === 'runs' ? 'model runs' : esc(r.boundary || 'goal windows')}</dd>
      <dt>Idle baseline</dt><dd class="num">${f(r.baseline_c, 1)} °C</dd>
      <dt>Method</dt><dd>HeatSpan ${esc(man.heatspan_version || '—')}, parameters <span class="num">${esc(String(man.heatspan_param_hash || '').slice(0, 12))}</span></dd>
      <dt>Interval</dt><dd>${ci ? `95 % bootstrap interval: <span class="num">${f(ci[0] * m.scale, 1)} to ${f(ci[1] * m.scale, 1)}</span>` : '—'}</dd>
      <dt>Verdict rule</dt><dd>reviewed correction, then the stored verifier assessment, else no verdict</dd>
      <dt>Status</dt><dd>${man.draft ? 'local draft (not released)' : ((man.gates || []).length ? 'build gates: ' + man.gates.map(g => `${g.id} ${g.pass ? 'passed' : g.optional ? 'not in this build' : 'failed'}`).join(', ') + ' (details on Verify)' : 'built with parity against the paper table')}; this cell recomputed from goal records within 1e-9 absolute and relative</dd>
    </dl>
    <h3>The goals behind it</h3>
    <p class="status">${inScope.length} goals in scope in this release file, ${succ.length} successful. The download lists each goal's contribution to the numerator and whether it counts in the denominator.</p>
    <button class="primary" id="evdl">Download contributions (CSV)</button>
    <h3>Recompute</h3>
    <pre>python3 scripts/recompute_cell.py --metric ${key} --config "${esc(rowId(r))}"</pre>`;
  d.classList.add('open');
  d.querySelector('.x').onclick = closeEvidence;
  d.querySelector('#evdl').onclick = () => download(`hotgoals_${key}_${rowId(r).replace(/[^A-Za-z0-9]+/g, '_')}.csv`,
    [['goal_id', 'session', 'round', 'task', 'in_scope', 'successful', 'resolved_verdict', m.k || 'verified'],
     ...gs.map(g => [g.id, g.session, g.round, g.task, g.in_b == null ? '' : (g.in_b ? 1 : 0), g.verified ? 1 : 0, g.resolved_verdict ?? '', m.k ? g[m.k] ?? '' : (g.verified ? 1 : 0)])]);
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeEvidence(); });
addEventListener('hashchange', closeEvidence);
