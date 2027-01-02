// Campaign views: leaderboard, goal thermal, compare, goals, trace explorer, boundaries, readings, plan.
// Values are read from data/campaign/ (written by scripts/build_campaign_data.py); nothing thermal is computed here.
import { openEvidence, EVIDENCE_KEYS } from './evidence.js';
import { C, D, loadCampaign, getJSON, getGz, key, keyNum, esc, f, pct, median, q, sum, groupBy, setupOf, rowId, tempColor, OUTCOME, outcomeOf, outcomeLabel,
  tipAttr, reveal, lineChart, heatPath, hbar, sortTable, download, sel, provisional, reduced } from './kit.js';

const $ = id => document.getElementById(id);
const head = (eye, title, lead) => `<div class="eyebrow">${esc(eye)}</div><h1>${title}</h1>${lead ? `<p class="lead">${lead}</p>` : ''}`;
const UNIT = { teg: 'eq. s', tcg: 'eq. 10 °C cycles' };
const baselineNote = g => `baseline ${f(g.baseline_c ?? C.man?.baselines_c?.['GB10 new firmware'], 2)} °C`;

// ---------- Leaderboard (campaign)
const LBCOLS = [
  // key, label, decimals, direction ('low' lower is better, 'high' higher is better, '' neutral), per-success key, per-completion key
  ['counts', 'Goals in scope · with a verdict · verified', 0, ''],
  ['success_rate', 'Success', 1, 'high'],
  ['epsg_j', 'EpSG (kJ)', 2, 'low', 'epsg_j', 'epcg_j'],
  ['epg_j', 'Energy per submitted goal (kJ)', 2, ''],
  ['tesg', 'TESG (eq. s)', 1, 'low', 'tesg', 'tecg'],
  ['tcsg', 'TCSG (eq. 10 °C cycles)', 2, 'low', 'tcsg', 'tccg'],
  ['peak_p50', 'Peak P50 (°C)', 1, 'low'], ['peak_p95', 'Peak P95 (°C)', 1, 'low'],
  ['above85_s', 'Time at or above 85 °C (s)', 0, 'low'], ['verified_per_h', 'Successful goals per hour', 1, 'high'], ['rounds_agree', 'Rounds agreeing', 0, 'high'], ['kendall_tau', 'Kendall τ', 2, 'high']];
// rows without a successful goal: the counts behind them, from the goal records (the cause is stated once it is established)
// column heading for the chosen denominator and boundary: a completed goal measurement is never titled per successful goal
const COMPLETED_LABEL = { epsg_j: 'EpCG (kJ), energy per completed goal', tesg: 'TECG (eq. s), exposure per completed goal', tcsg: 'TCCG (eq. 10 °C cycles), cycling per completed goal' };
const colLabel = (c, per, bnd) => per === 'completion' && COMPLETED_LABEL[c[0]] ? COMPLETED_LABEL[c[0]] : bnd === 'runs' && (c[0] === 'tesg' || c[0] === 'tcsg') ? c[1].replace(' (', ' over model runs (') : c[1];
function zeroNote(rows, HO = {}) {
  const out = [];
  // suites reported for heat only: the reason, and the heat of each configuration over the paper's task cohort
  for (const su of [...new Set(rows.filter(r => r.heat_only || HO[r.suite]).map(r => r.suite))]) {
    const R = rows.filter(r => r.suite === su);
    out.push(`<b>${esc(su.replace('linear', 'single call'))}: heat only.</b> ${esc(HO[su] || '')} Success is not measured for this suite, so its rows are in no ranking, Pareto view or decision. Their thermal measurements, per submitted goal:
      <div class="scroll"><table><thead><tr><th class="left">Configuration</th><th>Goals run</th><th>Goals in the heat analysis</th><th>Energy per goal (kJ)</th><th>TEG per goal (eq. s)</th><th>TCG per goal (eq. 10 °C cycles)</th><th>Peak P50 (°C)</th><th>Peak P95 (°C)</th></tr></thead><tbody>${R.map(r => `<tr><td class="left">${esc(r.model)} ${esc(r.precision)}</td><td>${r.goals_run ?? '—'}</td><td>${r.heat_goals_n ?? '—'}</td><td>${r.epg_j == null ? '—' : f(r.epg_j / 1000, 2)}</td><td>${r.heat_teg_per_goal == null ? '—' : f(r.heat_teg_per_goal, 1)}</td><td>${r.heat_tcg_per_goal == null ? '—' : f(r.heat_tcg_per_goal, 3)}</td><td>${f(r.peak_p50, 1)}</td><td>${f(r.peak_p95, 1)}</td></tr>`).join('')}</tbody></table></div>
      <small>All over the goals in the heat analysis: energy per goal is the median of rounds; TEG and TCG are means per goal over those of them with readings (${R.map(r => r.heat_readings_n ?? '—').join(', ')}).</small>`);
  }
  // other rows without a successful goal: the counts behind them
  for (const su of [...new Set(rows.filter(r => r.verified_n === 0 && !(r.heat_only || HO[r.suite])).map(r => r.suite))]) {
    const R = rows.filter(r => r.suite === su && r.verified_n === 0), n = R.reduce((a, r) => a + (r.in_scope_n || 0), 0), wv = R.reduce((a, r) => a + (r.with_verdict_n || 0), 0);
    out.push(`<b>${esc(su.replace('linear', 'single call'))}</b>: 0 of ${n} goals in scope succeeded (${wv} have a failing verdict, ${n - wv} have no verdict).`);
  }
  return out.length ? `<div class="note">${out.join('<br>')}</div>` : '';
}
const LB_MAIN = new Set(['success_rate', 'tesg', 'tcsg', 'epsg_j', 'peak_p95', 'verified_per_h']);
export async function cLeaderboard(arg, earlier) {
  await loadCampaign();
  const v = document.getElementById('view');
  const tab = arg === 'earlier' ? 'earlier' : 'campaign';
  const tabs = `<div class="hg-tabs" role="tablist"><a href="#leaderboard" class="${tab === 'campaign' ? 'on' : ''}" role="tab">Successful goals</a><a href="#leaderboard/characterisation" class="${tab === 'earlier' ? 'on' : ''}" role="tab">All executions, recorded success</a></div>`;
  if (tab === 'earlier') { earlier(); v.insertAdjacentHTML('afterbegin', tabs + `<div class="hg-band"><b>The characterization dataset.</b> The executions of 105 tasks across 8 model and serving configurations, with the pause schedules, the retry runs and the repeat study. It is the data behind the benchmark's thermal findings. Success here comes from the scoring used in the characterization studies, a different procedure from the verified rescore of the comparison campaign, so this ranking is kept separate.</div>`); return; }
  const L = C.lb; if (!L) { v.innerHTML = head('Leaderboard', 'Campaign data not in this build', 'Run scripts/build_campaign_data.py.'); return; }
  const suites = [...new Set(L.rows.map(r => r.suite))], precs = [...new Set(L.rows.map(r => r.precision))];
  v.innerHTML = tabs + head('Leaderboard', 'Thermal cost per successful goal', 'Three rounds · common 55 °C start gate · actual starts vary · failed work included. Columns are measured over goal windows.') +
    `<details class="hg-how"><summary>How costs are calculated</summary><p>One row per model and suite in the verified campaign: the same goals, the same seeded order per round, the same start gate and guard policy. Each cost per success is the median of the three rounds; in each round it is the cost of every goal in scope, wrong answers and goals without a verdict included, divided by the successful goals of that round. Peak columns are the median and 95th percentile over every goal that ran; actual start temperatures are reported with every peak. Read differences against the repeat spread and the 95% interval in each hover card, never on a single goal. The cost of time between goals is on <a href="#boundaries">the session accounts</a>.</p></details>` +
    provisional() +
    `<div class="controls">${sel('lsuite', 'Suite', { all: 'All suites (best marked within each suite)', ...Object.fromEntries(suites.map(s => [s, s.replace('linear', 'single call')])) }, suites.includes('common agentic') ? 'common agentic' : 'all')}${sel('lwf', 'Workflow', { all: 'Both', linear: 'Single call', agentic: 'Agentic' }, 'all')}${sel('lprec', 'Precision', { all: 'All', ...Object.fromEntries(precs.map(p => [p, p])) }, 'all')}${sel('lsize', 'Model size', { all: 'All sizes', small: 'Up to 8B', large: 'Above 8B' }, 'all')}${sel('lper', 'Divide by', { success: 'Successful goals', completion: 'Completed goals' }, 'success')}${sel('lbnd', 'Boundary', { goal: 'Goal windows', runs: 'Model runs' }, 'goal')}<label class="chk"><input type="checkbox" id="lmore"> All eleven columns</label><button id="ldl">Download CSV</button></div><div id="lout"></div>`;
  const render = () => {
    // six main columns by default; the rest behind one switch (the CSV always holds every column)
    const more = $('lmore')?.checked, COLS = more ? LBCOLS : LBCOLS.filter(c => LB_MAIN.has(c[0]));
    const per = $('lper').value;
    // completed goals exist only over goal windows: the model run boundary is switched off for them (no value would be right)
    const runsOpt = $('lbnd').querySelector('option[value="runs"]'); if (runsOpt) { runsOpt.disabled = per === 'completion'; if (per === 'completion') $('lbnd').value = 'goal'; }
    const bnd = $('lbnd').value;
    const rows = L.rows.filter(r => ($('lsuite').value === 'all' || r.suite === $('lsuite').value) && ($('lwf').value === 'all' || r.wf === $('lwf').value) && ($('lprec').value === 'all' || r.precision === $('lprec').value) && ($('lsize').value === 'all' || ($('lsize').value === 'small' ? r.size_b <= 8 : r.size_b > 8)));
    const PERSUCC = new Set(['epsg_j', 'tesg', 'tcsg', 'tesg_runs', 'tcsg_runs']);
    const HO = L.heat_only || {}, heatOnly = r => !!(r.heat_only || HO[r.suite]);   // suites reported for heat only (reason in the note below the table)
    const undef = (r, c) => PERSUCC.has(c[0]) && per !== 'completion' && r.verified_n === 0;
    const incomplete = (r, c) => PERSUCC.has(c[0]) && (r.missing_readings_n || 0) > 0 && !undef(r, c);
    const counts = r => heatOnly(r) ? `${r.heat_goals_n ?? r.goals_run} goals, heat only` : `${r.in_scope_n ?? r.goals_run} · ${r.with_verdict_n ?? '—'} · ${r.verified_n ?? '—'}`;
    const val = (r, c) => { if (c[0] === 'counts') return r.verified_n; let k = c[0]; if (per === 'completion' && c[5]) k = c[5]; if (bnd === 'runs' && (k === 'tesg' || k === 'tcsg')) k = k + '_runs'; const x = r[k]; return k === 'epsg_j' || k === 'epcg_j' || k === 'epg_j' ? (x == null ? null : x / 1000) : typeof x === 'boolean' ? (x ? 1 : 0) : x; };
    const bestIn = (c, su) => { if (!c[3]) return null; const xs = rows.filter(r => r.suite === su).map(r => val(r, c)).filter(x => x != null); return xs.length ? (c[3] === 'low' ? Math.min(...xs) : Math.max(...xs)) : null; };   // single call and agentic are different work: never one best across them
    const ci = (r, c) => r.ci?.[c[0]];
    const card = (r, c, x) => { const iv = ci(r, c); return `<b>${esc(r.model)} ${esc(r.precision)} · ${esc(r.suite)}</b><br><span class="k">${esc(c[1])}</span> ${undef(r, c) ? `not defined: 0 successful goals of ${r.in_scope_n ?? r.goals_run} in scope` : incomplete(r, c) ? `incomplete (${r.missing_readings_n} goals without readings)` : c[0] === 'counts' ? counts(r) : x == null ? '—' : f(x, c[2])}${iv ? `<br><span class="k">95% interval</span> ${f(c[0] === 'epsg_j' ? iv[0] / 1000 : c[0] === 'success_rate' ? 100 * iv[0] : iv[0], c[2])} to ${f(c[0] === 'epsg_j' ? iv[1] / 1000 : c[0] === 'success_rate' ? 100 * iv[1] : iv[1], c[2])} (bootstrap over whole goals, B 2000, seed 42)` : ''}<br><span class="k">goals</span> ${r.goals_run} ran · ${r.in_scope_n ?? r.goals_run} in scope · ${r.with_verdict_n ?? 'n/a'} with a verdict · ${r.verified_n} verified · ${r.never_started_n ?? 'n/a'} never started<br><span class="k">kept and counted</span> ${r.below_floor_n ?? 0} below the coverage floor · ${r.interrupted_n ?? 'n/a'} thermally interrupted<br><span class="k">boundary</span> ${bnd === 'runs' ? 'model runs' : 'goal windows'} · <span class="k">baseline</span> ${f(r.baseline_c, 2)} °C<br><span class="k">median start</span> ${f(r.start_p50, 1)} °C · <span class="k">loaded idle</span> ${f(r.loaded_idle_c, 1)} °C`; };
    const th = COLS.map(c => `<th scope="col" data-sort>${esc(colLabel(c, per, bnd))}${c[3] ? `<span class="hg-dir">${c[3] === 'low' ? 'lower is better' : 'higher is better'}</span>` : ''}</th>`).join('');
    const body = rows.map((r, ri) => `<tr><td class="left"><b>${esc(r.model)}</b> ${esc(r.precision)}<br><small>${esc(r.suite)} · <a href="#goals/${encodeURIComponent(rowId(r))}">goals</a>${heatOnly(r) ? '' : ` · <a href="#compare/${encodeURIComponent(rowId(r))}">compare</a>`} · <a href="#catalog/reproduce/${encodeURIComponent(rowId(r))}">reproduce</a></small></td>` + COLS.map((c, i) => {
      let x = val(r, c); if (c[0] === 'success_rate' && x != null) x = 100 * x;
      const shown = c[0] === 'counts' ? counts(r) : heatOnly(r) && (PERSUCC.has(c[0]) || c[0] === 'success_rate' || c[0] === 'verified_per_h' || c[0] === 'rounds_agree') ? '<span class="undef">heat only</span>' : undef(r, c) ? '<span class="undef">no success</span>' : incomplete(r, c) ? 'incomplete' : c[0] === 'rounds_agree' ? (r.rounds_agree ? 'yes' : 'no') : c[0] === 'success_rate' ? f(x, 1) + '%' : f(x, c[2]);
      const bi = heatOnly(r) ? null : bestIn(c, r.suite), isBest = bi != null && val(r, c) === bi;
      const noVal = heatOnly(r) && (PERSUCC.has(c[0]) || c[0] === 'success_rate' || c[0] === 'verified_per_h' || c[0] === 'rounds_agree' || c[0] === 'kendall_tau' || c[0] === 'counts');
      const ev = !noVal && EVIDENCE_KEYS.has(per === 'completion' ? '' : (bnd === 'runs' && (c[0] === 'tesg' || c[0] === 'tcsg') ? c[0] + '_runs' : c[0]));
      return `<td data-v="${x ?? ''}" class="${isBest ? 'best' : ''}${ev ? ' ev' : ''}"${ev ? ` data-ev="${ri}|${bnd === 'runs' && (c[0] === 'tesg' || c[0] === 'tcsg') ? c[0] + '_runs' : c[0]}" role="button" title="How this number is made"` : ''}${tipAttr(card(r, c, x))}>${shown}</td>`;
    }).join('') + '</tr>').join('');
    const ex = (L.excluded || []).map(e => `<tr><td class="left"><b>${esc(e.model)}</b> ${esc(e.precision || '')}<br><small>${esc(e.suite)}</small></td><td>${e.goals_run} of ${e.of ?? '—'}</td><td class="left" colspan="${COLS.length - 1}">${esc(e.reason)}</td></tr>`).join('');
    $('lout').innerHTML = `<div class="scroll"><table><thead><tr><th scope="col" data-sort>Model and suite</th>${th}</tr></thead><tbody>${body}</tbody></table></div>
      ${zeroNote(rows, L.heat_only || {})}
      ${ex ? `<div class="hg-band"><b>Excluded or incomplete</b><div class="scroll"><table><tbody>${ex}</tbody></table></div></div>` : ''}
      <div class="note"><b>How to read it.</b> EpSG, TESG and TCSG divide the energy, the thermal exposure and the cycling of every goal in scope (wrong answers, goals without a verdict, goals below the coverage floor and goals interrupted by a guard stop included) by the goals whose answer passed its verifier; with no successful goal the value is undefined, never zero. Which tasks are in scope is set per task and workflow, the same for every model. Peak and time above 85 °C come from every goal that ran. Exposure is in equivalent seconds above the machine baseline; cycling in equivalent 10 °C cycles (rainflow, half cycle 0.5, weight (range/10)², ranges under 5 °C ignored). The two are reported side by side and never merged. Bold is the best value in each column within one suite and workflow; rows reported for heat only are never marked. Hover any cell for its n, interval, boundary and baseline.</div>`;
    sortTable($('lout'));
    $('lout').insertAdjacentHTML('beforeend', '<p class="status">Costs are the median of three rounds; counts cover all three rounds.</p>');
    $('lout').querySelectorAll('td[data-ev]').forEach(td => { const go = () => { const [i, k] = td.dataset.ev.split('|'); openEvidence(rows[+i], k, { bnd }); }; td.onclick = go; td.onkeydown = e => { if (e.key === 'Enter') go(); }; });
    $('ldl').onclick = () => download('hotgoals_campaign_leaderboard.csv', [['model', 'precision', 'suite', ...LBCOLS.map(c => colLabel(c, per, bnd))], ...rows.map(r => [r.model, r.precision, r.suite, ...LBCOLS.map(c => c[0] === 'counts' ? counts(r) : undef(r, c) ? 'undefined' : incomplete(r, c) ? 'incomplete' : val(r, c))])]);
  };
  v.querySelectorAll('select,#lmore').forEach(n => n.onchange = render); render();
}

// ---------- Goals (campaign)
export async function cGoals(arg, earlierLink = '#goals/characterisation') {
  await loadCampaign();
  const v = $('view'), pre = arg ? decodeURIComponent(arg).split('|') : null;
  v.innerHTML = head('Goals', 'Every campaign goal', `All ${C.goals.length} campaign goals. Each links to its thermal page and its replay. <a href="${earlierLink}">Executions of the characterization dataset →</a>`) + provisional() +
    `<div class="controls"><label>Search<input id="gq" placeholder="goal id, task, model…" size="30"></label>${sel('gr', 'Round', { all: 'All', 1: '1', 2: '2', 3: '3' }, 'all')}${sel('go', 'Outcome', { all: 'All', verified: 'Verified', completed: 'Completed only', failed: 'Not completed' }, 'all')}${sel('gh', 'Heat', { all: 'All', h85: 'Above 85 °C', h92: 'Above 92 °C' }, 'all')}</div><p class="status" id="gn"></p><div id="gout"></div>`;
  let gpage = 0;
  const render = () => {
    const s = $('gq').value.toLowerCase();
    const gs = C.goals.filter(g => (!pre || (g.model === pre[0] && g.precision === pre[1] && g.suite === pre[2])) && ($('gr').value === 'all' || g.round == $('gr').value) && ($('go').value === 'all' || outcomeOf(g) === $('go').value) && ($('gh').value === 'all' || ($('gh').value === 'h85' ? g.t85 > 0 : g.t92 > 0)) && [g.id, g.task, g.model, g.precision, g.suite].join(' ').toLowerCase().includes(s));
    $('gn').textContent = `${gs.length} goals${pre ? ' in ' + pre.join(' · ') : ''}`;
    // pages of 200: every goal is reachable without searching (sorting a column sorts the page shown)
    const PS = 200, pages = Math.max(1, Math.ceil(gs.length / PS)); gpage = Math.min(gpage, pages - 1);
    const pager = pages > 1 ? `<div class="controls pager"><button type="button" data-pg="-1"${gpage ? '' : ' disabled'}>Previous</button><span class="status">goals ${gpage * PS + 1} to ${Math.min(gs.length, (gpage + 1) * PS)} of ${gs.length}</span><button type="button" data-pg="1"${gpage < pages - 1 ? '' : ' disabled'}>Next</button></div>` : '';
    $('gout').innerHTML = pager + goalTable(gs.slice(gpage * PS, (gpage + 1) * PS)) + pager;
    $('gout').querySelectorAll('[data-pg]').forEach(b => b.onclick = () => { gpage += +b.dataset.pg; render(); $('gout').scrollIntoView(); });
    sortTable($('gout'));
  };
  v.querySelectorAll('input,select').forEach(n => n.oninput = () => { gpage = 0; render(); }); render();
}
export function goalTable(gs) {
  const cov = g => g.coverage != null && g.coverage < 0.9;
  return `<div class="scroll"><table><thead><tr>${['Goal', 'Round', 'Setup', 'Suite', 'Task', 'Outcome', 'Start °C', 'Peak °C', 'TEG', 'TCG', 'Energy kJ', 's', 'Open'].map(h => `<th data-sort>${h}</th>`).join('')}</tr></thead><tbody>` +
    gs.map(g => `<tr><td data-v="${g.id}"><a href="#goal/${g.id}">${g.id}</a></td><td data-v="${g.round}">${g.round}</td><td class="left">${esc(setupOf(g))}</td><td class="left">${esc(g.population === 'figure' ? 'figure example (characterization)' : g.suite)}</td><td class="left">${esc(g.task)}</td><td class="left" style="color:${OUTCOME[outcomeOf(g)]}">${outcomeLabel(g)}</td>` +
      `<td data-v="${g.start}" style="background:${tempColor(g.start)}33">${f(g.start, 1)}</td><td data-v="${g.peak}" style="background:${tempColor(g.peak)}33">${f(g.peak, 1)}</td>` +
      (cov(g) ? `<td colspan="2" class="hg-unrel">unreliable (coverage ${f(100 * g.coverage, 0)}%)</td>` : `<td data-v="${g.teg}"${tipAttr(`TEG ${f(g.teg, 2)} eq. s · start ${f(g.start, 1)} °C · ${baselineNote(g)}`)}>${f(g.teg, 1)}</td><td data-v="${g.tcg}">${f(g.tcg, 2)}</td>`) +
      `<td data-v="${g.energy_j}">${f(g.energy_j / 1000, 2)}</td><td data-v="${g.seconds}">${f(g.seconds, 0)}</td><td class="left"><a href="#trace/${g.session}/${g.id}">trace</a> · <a href="#replay/goal/${g.session}/${g.id}">replay</a>${g.page ? ` · <a href="${esc(g.page)}">page</a>` : ''}</td></tr>`).join('') + '</tbody></table></div>';
}

// ---------- Goal thermal: per task, metric and unit control
const GT = { tsg: ['TEG', 'teg'], tcg: ['TCG', 'tcg'], peak: ['Peak °C', 'peak'], rise: ['Rise °C', 'rise'], t85: ['Time above 85 °C', 't85'], energy: ['Energy kJ', 'energy_j'] };
export async function goalThermal() {
  await loadCampaign();
  const v = $('view'), setups = [...new Set(C.goals.map(setupOf))];
  v.innerHTML = head('Goal thermal', 'Thermal cost of each task, per goal', 'Per task and setup: thermal exposure (TEG), cycling (TCG) and the signature entries. Divide by submitted, completed or successful goals. A task is a row; each setup is a bar. Values are medians over the goals of all three rounds, with their start temperature in the hover card, because peak and exposure depend on where a goal starts.') + provisional() +
    `<div class="controls">${sel('tm', 'Measure', Object.fromEntries(Object.entries(GT).map(([k, x]) => [k, x[0]])), 'tsg')}${sel('tu', 'Per', { submitted: 'Submitted goal', completed: 'Completed goal', successful: 'Successful goal' }, 'submitted')}${sel('tw', 'Workflow', { agentic: 'Agentic', linear: 'Single call' }, 'agentic')}</div><div id="tout"></div>`;
  const col = i => ['#3d8bd9', '#e8423a', '#2fb57c', '#8b6cf0', '#e0a83a', '#33c3d6'][i % 6];
  const render = () => {
    const [lab, k] = GT[$('tm').value], u = $('tu').value, wf = $('tw').value;
    const pool = C.goals.filter(g => g.wf === wf && !(g.coverage < .9));
    const tasks = [...groupBy(pool, g => g.task)];
    const per = (gs) => { if (['peak', 'rise'].includes(k)) return median(gs.map(g => g[k])); const tot = sum(gs.map(g => g[k])); const d = u === 'submitted' ? gs.length : u === 'completed' ? gs.filter(g => g.completed).length : gs.filter(g => g.verified).length; return d ? tot / d * (k === 'energy_j' ? 1e-3 : 1) : null; };
    $('tout').innerHTML = `<div class="hg-legend">${setups.map((s, i) => `<span><i style="background:${col(i)}"></i>${esc(s)}</span>`).join('')}</div>` +
      tasks.map(([t, gs]) => `<div class="panel hg-reveal"><b>${esc(t)}</b> <small class="status">${gs.length} goals</small>${hbar(setups.map((s, i) => { const x = gs.filter(g => setupOf(g) === s); const val = x.length ? per(x) : null; return { label: s, v: val, color: col(i), d: k === 'tcg' ? 2 : 1, tip: `<b>${esc(t)} · ${esc(s)}</b><br>${esc(lab)} per ${u} goal: ${f(val, 2)}<br>n ${x.length} · verified ${x.filter(g => g.verified).length}<br>median start ${f(median(x.map(g => g.start)), 1)} °C` }; }))}</div>`).join('');
    reveal($('tout'));
  };
  v.querySelectorAll('select').forEach(n => n.onchange = render); render();
}

// ---------- Compare: two rows side by side, matched goals, cross product and break-even
export async function cCompare(arg) {
  await loadCampaign();
  const v = $('view'), L = (C.lb?.rows || []).filter(r => !r.heat_only && !(C.lb?.heat_only || {})[r.suite]), ids = L.map(rowId);   // heat only rows have no success to compare
  // default: two configurations of the same suite and workflow (the FP8 pair on common agentic when present), never one model against itself on another workflow
  const same = L.filter(r => r.suite === 'common agentic'), fp8 = same.filter(r => r.precision === 'FP8');
  const dflt = (fp8.length >= 2 ? fp8 : same.length >= 2 ? same : L).slice(0, 2).map(rowId);
  const [a0, b0] = arg ? decodeURIComponent(arg).split(',') : dflt;
  const opt = Object.fromEntries(ids.map(i => [i, i.split('|').join(' · ')]));
  v.innerHTML = head('Compare', 'Two setups, the same goals', 'Pick two leaderboard rows. They are compared on the tasks both ran, round by round. Exposure per goal and success rate trade off: a setup can heat less per goal and still cost more per success.') + provisional() +
    `<div class="controls">${sel('ca', 'A', opt, a0 || ids[0])}${sel('cb', 'B', opt, b0 || ids[1])}</div><div id="cout"></div>`;
  const render = () => {
    const A = L.find(r => rowId(r) === $('ca').value), B = L.find(r => rowId(r) === $('cb').value);
    const inS = g => g.in_b == null || !!g.in_b;   // goals outside the scope never enter a comparison
    const gA = C.goals.filter(g => rowId(g) === rowId(A) && inS(g)), gB = C.goals.filter(g => rowId(g) === rowId(B) && inS(g));
    const tasks = new Set(gA.map(g => g.task).filter(t => gB.some(g => g.task === t)));
    const mA = gA.filter(g => tasks.has(g.task)), mB = gB.filter(g => tasks.has(g.task));
    const cost = gs => gs.length ? sum(gs.map(g => g.teg)) / gs.length : null, succ = gs => gs.length ? gs.filter(g => g.verified).length / gs.length : null;
    const cA = cost(mA), cB = cost(mB), sA = succ(mA), sB = succ(mB);
    const cross = cA != null && cB != null ? cA * sB - cB * sA : null;
    const breakEven = cA && sA != null ? sA * cB / cA : null;
    const row = (lab, a, b, d = 1) => `<tr><td class="left"><b>${lab}</b></td><td data-v="${a ?? ''}">${f(a, d)}</td><td data-v="${b ?? ''}">${f(b, d)}</td><td>${a && b != null ? (b > a ? '+' : '') + f(100 * (b / a - 1), 0) + '%' : '—'}</td></tr>`;
    const only = [...new Set([...gA, ...gB].map(g => g.task))].filter(t => !tasks.has(t)).sort();
    const why = t => gA.some(g => g.task === t) ? 'not run by B' : 'not run by A';
    // the leaderboard's estimator: per round, the cost of every goal over that round's successes; reported, the median of rounds
    const perRound = (gs, k) => [1, 2, 3].map(r => { const x = gs.filter(g => g.round === r), n = x.filter(g => g.verified).length; return x.length && n ? sum(x.map(g => g[k] ?? 0)) / n : null; });
    const med3 = xs => { const y = xs.filter(Number.isFinite).sort((a, b) => a - b); return y.length ? (y.length % 2 ? y[(y.length - 1) / 2] : (y[y.length / 2 - 1] + y[y.length / 2]) / 2) : null; };
    const wfN = r => String(r.suite).replace('linear', 'single call'), nA = `${A.model} ${A.precision} (${wfN(A)})`, nB = `${B.model} ${B.precision} (${wfN(B)})`;
    const verdict = (k, lab) => { const ra = perRound(mA, k), rb = perRound(mB, k), both = ra.map((x, i) => x != null && rb[i] != null);
      const aw = ra.filter((x, i) => both[i] && x < rb[i]).length, bw = ra.filter((x, i) => both[i] && rb[i] < x).length, n = both.filter(Boolean).length;
      const ma = med3(ra), mb = med3(rb);
      const s = !n ? `${lab}: no round where both configurations have a successful goal.` : aw === n ? `<b>${esc(nA)}</b> has lower ${lab} in all ${n} rounds.` : bw === n ? `<b>${esc(nB)}</b> has lower ${lab} in all ${n} rounds.` : `Neither configuration consistently wins on ${lab}: ${esc(nA)} is lower in ${aw} of ${n} rounds, ${esc(nB)} in ${bw}.`;
      return { ra, rb, ma, mb, s }; };
    const X = verdict('teg', 'exposure per successful goal'), Y = verdict('tcg', 'cycling per successful goal');
    const fw = gs => [...new Set(gs.map(g => g.baseline_c).filter(v => v != null))].map(b => `${b} °C`).join(', ') || '—';
    const pooledA = sA ? cA / sA : null, pooledB = sB ? cB / sB : null;
    $('cout').innerHTML = `<div class="cmp-answer"><p>${X.s}</p><p>${Y.s}</p></div>
      ${A.wf !== B.wf ? '<div class="note"><b>Two workflows.</b> The agent is also asked for a complete and thorough answer; the single call is not. The difference shown is between the two workflows as run.</div>' : ''}
      <div class="note matched"><b>Scope.</b> ${mA.length} and ${mB.length} executions of ${tasks.size} tasks shared by both configurations (the full leaderboard entries hold ${gA.length} and ${gB.length}); costs on the leaderboard's rule: per round, every in-scope goal’s cost over that round’s successful goals, reported as the median of the three rounds. Idle baseline (firmware state): ${esc(fw(mA))} and ${esc(fw(mB))}. Median start temperature ${f(median(mA.map(g => g.start)), 1)} and ${f(median(mB.map(g => g.start)), 1)} °C.${only.length ? ` Not compared: ${only.slice(0, 8).map(t => `${esc(t)} (${why(t)})`).join(', ')}${only.length > 8 ? ' and more' : ''}.` : ''}</div>
      <div class="scroll"><table><thead><tr><th class="left">Round</th><th>TESG ${esc(nA)}</th><th>TESG ${esc(nB)}</th><th>TCSG ${esc(nA)}</th><th>TCSG ${esc(nB)}</th></tr></thead><tbody>
      ${[0, 1, 2].map(i => `<tr><td class="left">${i + 1}</td><td>${f(X.ra[i], 1)}</td><td>${f(X.rb[i], 1)}</td><td>${f(Y.ra[i], 2)}</td><td>${f(Y.rb[i], 2)}</td></tr>`).join('')}
      <tr><td class="left"><b>Median of rounds</b></td><td><b>${f(X.ma, 1)}</b></td><td><b>${f(X.mb, 1)}</b></td><td><b>${f(Y.ma, 2)}</b></td><td><b>${f(Y.mb, 2)}</b></td></tr></tbody></table></div>
      <div class="scroll"><table><thead><tr><th class="left">Measure (matched tasks, all rounds)</th><th>${esc(nA)}</th><th>${esc(nB)}</th><th>B against A</th></tr></thead><tbody>
      ${row('Success (%)', sA * 100, sB * 100)}${row('TEG per submitted goal (eq. s)', cA, cB)}${row('TCG per submitted goal', cost(mA.map(g => ({ teg: g.tcg }))), cost(mB.map(g => ({ teg: g.tcg }))), 2)}
      ${row('Median peak (°C)', median(mA.map(g => g.peak)), median(mB.map(g => g.peak)))}${row('Energy per submitted goal (kJ)', cost(mA.map(g => ({ teg: g.energy_j / 1000 }))), cost(mB.map(g => ({ teg: g.energy_j / 1000 }))), 2)}</tbody></table></div>
      <details class="panel"><summary><b>The arithmetic behind the answer</b></summary>
        <p>Pooled over all rounds, exposure per successful goal is ${f(pooledA, 1)} and ${f(pooledB, 1)} eq. s: total exposure over total successes. It differs from the median of rounds above because it weights every round by its size; the leaderboard reports the median of rounds.</p>
        <p>With c the exposure per submitted goal and s the success rate, A costs less per successful goal exactly when c<sub>A</sub>·s<sub>B</sub> − c<sub>B</sub>·s<sub>A</sub> &lt; 0; here it is ${f(cross, 2)}.</p>
        <p>${breakEven == null ? '' : breakEven > 1 ? `No attainable success rate closes this gap at the measured exposure per submission: ${esc(nB)} would need ${f(100 * breakEven, 1)}%.` : `${esc(nB)} would match ${esc(nA)}’s exposure per successful goal at a success rate of ${f(100 * breakEven, 1)}% (it has ${pct(sB, 1)}).`}</p></details>`;
  };
  v.querySelectorAll('select').forEach(n => n.onchange = render); render();
}

// ---------- Trace explorer: session trace, goal blocks, boundary switch, rainflow arcs, TSG card
export async function traceView(arg) {
  await loadCampaign();
  const v = $('view'), [s0, g0] = (arg || '').split('/').map(Number);
  const sid = s0 || C.figs.fig2_sessions?.[0] || C.sessions[0]?.session;
  v.innerHTML = head('Trace', 'Metrics explorer', 'The hottest-sensor trace of a session at 1 s, with its goals as blocks colored by verified outcome. Switch the boundary to see which heat each total counts: the whole session, the goal windows, or only the model runs. Arcs are the rainflow cycles; open half cycles are dashed.') + provisional() +
    `<div class="controls">${sel('ts', 'Session', Object.fromEntries(C.sessions.map(s => [s.session, `${s.session} · r${s.round} · ${s.model} ${s.precision} · ${s.suite}`])), sid)}<div class="hg-tabs" id="tb" role="tablist"><a href="#" data-b="session" class="on">Session</a><a href="#" data-b="goal">Goal windows</a><a href="#" data-b="runs">Model runs</a></div></div>
    <div class="panel chart"><div id="tsvg"><p class="status">Loading…</p></div><div class="hg-legend"><span><i style="background:${OUTCOME.verified}"></i>verified goal</span><span><i style="background:${OUTCOME.completed}"></i>completed, not verified</span><span><i style="background:${OUTCOME.failed}"></i>not completed</span><span><i class="hg-scale" style="width:90px;display:inline-block"></i>temperature</span></div></div>
    <div class="cards" id="tcards"></div><div id="tgoal"></div>
    <div class="note"><i>Measurement note.</i> Samples of the two recorders are merged on one clock; an interval longer than the gap rule is drawn as a gap and left out of every total. Totals come from the thermal library run by the measurement platform, at the baseline stated on each card.</div>`;
  let bnd = 'session', rep = null;
  const draw = async () => {
    const S = C.sessions.find(s => s.session == $('ts').value);
    rep = await getGz(`${D}replay/s${S.session}.json.gz`);
    if (!rep) { $('tsvg').innerHTML = '<p class="status">No trace file for this session.</p>'; return; }
    const T = rep.temp_c, n = T.length, w = 1100, h = 300, pad = { l: 46, r: 12, t: 26, b: 30 };
    const lo = 40, hi = Math.max(96, ...T.filter(x => x != null));
    const X = t => pad.l + t / n * (w - pad.l - pad.r), Y = c => h - pad.b - (c - lo) / (hi - lo) * (h - pad.t - pad.b);
    const goals = C.goals.filter(g => g.session === S.session);
    const runs = rep.events.filter(e => e.kind === 'run');
    const region = bnd === 'session' ? [[0, n]] : bnd === 'goal' ? goals.map(g => [g.t0, g.t1]) : runs.map(r => [r.t, r.end]);
    const inReg = c => region.some(([a, b]) => a <= c.t_open && c.t_close < b);
    const arcs = rep.cycles.map(c => { const x0 = X(c.t_open), x1 = X(c.t_close), r = (x1 - x0) / 2, on = inReg(c); return `<path d="M${x0} ${pad.t + 2} A ${r} ${Math.min(r, 18)} 0 0 0 ${x1} ${pad.t + 2}" fill="none" stroke="${tempColor(60 + c.range_c * 1.5)}" stroke-width="${on ? 2 : 1}" stroke-opacity="${on ? 1 : .25}" ${c.half ? 'stroke-dasharray="3 3"' : ''}${tipAttr(`${c.half ? 'Half' : 'Full'} cycle · range ${f(c.range_c, 1)} °C · weight ${f(c.w != null ? c.w : (c.range_c / 10) ** 2 * (c.half ? .5 : 1), 2)} · ${on ? 'counted' : 'outside this boundary'}`)}/>`; }).join('');
    const ys = [40, 55, 70, 85, 92];
    $('tsvg').innerHTML = `<svg class="hg-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="session ${S.session} temperature trace">
      ${region.map(([a, b]) => `<rect x="${X(a)}" y="${pad.t}" width="${Math.max(1, X(b) - X(a))}" height="${h - pad.t - pad.b}" fill="#3d8bd9" fill-opacity=".13">${reduced() ? '' : '<animate attributeName="fill-opacity" from="0" to=".13" dur=".35s"/>'}</rect>`).join('')}
      ${goals.map(g => `<rect x="${X(g.t0)}" y="${h - pad.b + 2}" width="${Math.max(2, X(g.t1) - X(g.t0))}" height="7" fill="${OUTCOME[outcomeOf(g)]}"${tipAttr(`<b>Goal ${g.id}</b> · ${esc(g.task)}<br>${outcomeLabel(g)}<br>start ${f(g.start, 1)} → peak ${f(g.peak, 1)} °C<br>TEG ${f(g.teg, 1)} eq. s · TCG ${f(g.tcg, 2)}`)} style="cursor:pointer" data-goal="${g.id}"/>`).join('')}
      ${[[rep.gate_c, 'gate', '#33c3d6'], [rep.stop_c, 'stop', '#e0a83a'], [rep.ceiling_c, 'ceiling', '#e8423a']].map(([y, l, c]) => y ? `<line x1="${pad.l}" x2="${w - pad.r}" y1="${Y(y)}" y2="${Y(y)}" stroke="${c}" stroke-dasharray="5 4"/><text x="${w - pad.r - 3}" y="${Y(y) - 3}" text-anchor="end" style="fill:${c}">${l} ${y} °C</text>` : '').join('')}
      ${heatPath([...T.keys()], T, X, Y, 40, 95, 1.8)}
      ${(rep.gaps || []).map(([a, d]) => `<rect x="${X(a)}" y="${pad.t}" width="${Math.max(2, X(a + d) - X(a))}" height="${h - pad.t - pad.b}" fill="#e0a83a" fill-opacity=".25"${tipAttr(`Recording gap of ${d} s: drawn as a gap, never interpolated`)}/>`).join('')}
      ${rep.events.filter(e => e.kind === 'guard_stop' || e.kind === 'guard_resume').map(e => `<line x1="${X(e.t)}" x2="${X(e.t)}" y1="${pad.t}" y2="${h - pad.b}" stroke="#e8423a" stroke-width="1.5"${tipAttr(esc(e.label) + ' at ' + e.t + ' s')}/>`).join('')}
      ${arcs}
      <g class="ax"><line x1="${pad.l}" x2="${w - pad.r}" y1="${h - pad.b}" y2="${h - pad.b}"/></g>
      ${ys.map(y => `<text x="${pad.l - 6}" y="${Y(y) + 4}" text-anchor="end">${y}</text>`).join('')}
      ${[0, .25, .5, .75, 1].map(k => `<text x="${X(k * n)}" y="${h - 6}" text-anchor="middle">${f(k * n / 60, 0)} min</text>`).join('')}</svg>`;
    const teg = bnd === 'session' ? S.teg_session : bnd === 'goal' ? S.teg_goal_sum : sum(goals.map(g => g.teg_runs));
    const tcg = bnd === 'session' ? S.tcg_session : bnd === 'goal' ? S.tcg_goal_sum : sum(goals.map(g => g.tcg_runs));
    $('tcards').innerHTML = (S.page ? `<a class="card" href="${esc(S.page)}"><small>Thermal page</small><b class="cw">session ${S.session} →</b></a>` : '') + [['Boundary', { session: 'whole session', goal: 'goal windows', runs: 'model runs' }[bnd], '', 1], ['TEG', f(teg, 1), 'equivalent seconds'], ['TCG', f(tcg, 2), 'equivalent 10 °C cycles'], ['Share of session cycling', S.tcg_session ? pct(tcg / S.tcg_session, 0) : '—', ''], ['Start', f(S.start, 1), '°C'], ['Baseline', f(rep.baseline_c, 2), '°C'], ['Goals', `${S.goals}`, `goals run · ${S.verified} verified by a rule`]]
      .map(([k, x, u, word]) => `<div class="card"><small>${k}</small><b class="${word ? 'cw' : ''}">${x}</b>${u ? `<small class="cu">${u}</small>` : ''}</div>`).join('');
    $('tsvg').querySelectorAll('[data-goal]').forEach(el => el.onclick = () => showGoal(+el.dataset.goal));
    if (g0 && goals.some(g => g.id === g0)) showGoal(g0);
  };
  const showGoal = id => {
    const g = C.byId.get(id); if (!g) return;
    const ent = [['Start', g.start, '°C', 1], ['Peak', g.peak, '°C', 1], ['Rise', g.rise, '°C', 1], ['Heating rate', g.rate, '°C/s', 2], ['Time above 85 °C', g.t85, 's', 0], ['Time above 92 °C', g.t92, 's', 0], ['Exposure (TEG)', g.teg, 'eq. s', 1], ['Cycling (TCG)', g.tcg, 'eq. 10 °C cycles', 2], ['Largest swing', g.swing, '°C', 1], ['Attempts', g.attempts, '', 0], ['Recovery fall', g.fall, '°C', 1], ['Recovery exposure', g.rexp, 'eq. s', 1]];
    $('tgoal').innerHTML = `<div class="panel hg-reveal on"><h3>Thermal signature of goal ${g.id} <small class="status">${esc(g.task)} · ${esc(setupOf(g))} · round ${g.round} · ${outcomeLabel(g)}</small></h3>
      ${g.coverage < .9 ? `<p class="hg-unrel">unreliable (coverage ${f(100 * g.coverage, 0)}%): values shown for inspection only, never ranked</p>` : ''}
      <div class="hg-tsg">${ent.map(([k, x, u, d]) => `<div><small>${k}</small><b>${f(x, d)}</b> <small style="display:inline">${u}</small></div>`).join('')}</div>
      <p class="status">Context: previous goal peak ${f(g.prev_peak, 1)} °C, length ${f(g.prev_len, 0)} s, pause ${f(g.prev_pause, 0)} s · lead in ${f(g.lead_in, 0)} s · ${g.calls} model calls · ${baselineNote(g)}</p>
      <div class="hg-two"><div class="chart"><b>Signature, as percentiles</b>${sigRadar([{ vals: sigPct(g), color: SIGCOL[0], label: 'goal ' + g.id }], { size: 320 })}<p class="hg-cap">${sigCap()} <a href="#signatures/${g.id}">Compare with other goals →</a></p></div></div>
      <p><a href="#replay/goal/${g.session}/${g.id}">Replay this goal →</a>${g.page ? ` · <a href="${esc(g.page)}">Thermal page →</a>` : ''}</p></div>`;
  };
  $('ts').onchange = draw;
  $('tb').querySelectorAll('a').forEach(a => a.onclick = e => { e.preventDefault(); bnd = a.dataset.b; $('tb').querySelectorAll('a').forEach(x => x.classList.toggle('on', x === a)); draw(); });
  draw();
}

// ---------- Boundaries: the schedule reversal, the cycling shortfall, the allocation and its residual
export async function boundaries(arg = '') {
  await loadCampaign();
  const B = await getJSON(D + 'boundaries.json'), v = $('view');
  if (!B) { v.innerHTML = head('Boundaries', 'Cooling schedules: not in this build', ''); return; }
  const groups = [...new Set(B.schedules.map(s => `${s.model} · ${s.workflow}${s.block != null ? ' · block ' + s.block : ''}`))];
  const gOf = s => `${s.model} · ${s.workflow}${s.block != null ? ' · block ' + s.block : ''}`;
  const P = B.pairs || [], revE = P.filter(p => p.metric === 'exposure' && p.reversed).length, nE = P.filter(p => p.metric === 'exposure').length;
  v.innerHTML = head('Methods', 'Which cooling schedule is cheaper depends on what you measure', `The same queue of goals ran with no scheduled pause (the harness's default short rests retained) and with scheduled pauses between goals. Measured over model runs, goal windows or the whole schedule, the preferred schedule can change: by exposure per completed goal, it reversed between model runs and the whole schedule in ${revE} of ${nE} paired comparisons. Few of these goals have a verdict, so every cost here is per completed goal.`) +
    `<div class="controls"><label>Queue <select id="bg">${groups.map(g => `<option>${esc(g)}</option>`).join('')}</select></label>
      <div class="hg-tabs" id="bb"><a href="#" data-m="run" class="on">Model runs</a><a href="#" data-m="goal">Goal windows</a><a href="#" data-m="session">Whole schedule</a></div>
      <div class="hg-tabs" id="bm"><a href="#" data-x="teg" class="on">Exposure</a><a href="#" data-x="tcg">Cycling</a></div></div>
    <div id="brank"></div><div class="hg-two" id="bsch"></div><div id="bpairs"></div>`;
  // queue, boundary and metric live in the address, so a view can be reopened exactly
  const st0 = Object.fromEntries(String(arg || '').replace(/^\//, '').split('&').filter(Boolean).map(x => x.split('=').map(decodeURIComponent)));
  let mode = ['run', 'goal', 'session'].includes(st0.b) ? st0.b : 'run', met = st0.m === 'tcg' ? 'tcg' : 'teg';
  if (st0.q && groups.includes(st0.q)) $('bg').value = st0.q;
  $('bb').querySelectorAll('a').forEach(x => x.classList.toggle('on', x.dataset.m === mode)); $('bm').querySelectorAll('a').forEach(x => x.classList.toggle('on', x.dataset.x === met));
  const KEY = { run: 'run_sum', goal: 'goal_sum', session: 'session' }, LAB = { run: 'model runs', goal: 'goal windows', session: 'the whole schedule' };
  const render = () => {
    history.replaceState(null, '', `#boundaries/schedules/q=${encodeURIComponent($('bg').value)}&b=${mode}&m=${met}`);
    const S = B.schedules.filter(s => gOf(s) === $('bg').value).sort((a, b) => a.pause_s - b.pause_s), k = `${met}_${KEY[mode]}`, den = s => s.completed;
    const ranked = S.filter(s => s[k] != null && den(s)).sort((a, b) => a[k] / den(a) - b[k] / den(b));
    $('brank').innerHTML = ranked.length ? `<div class="panel"><b>${met === 'tcg' ? 'Cycling' : 'Exposure'} per completed goal over ${LAB[mode]}</b> <small class="status">lowest first</small>${hbar(ranked.map((s, i) => ({ label: `${i + 1}. pause ${s.pause_s} s`, v: s[k] / den(s), color: i === 0 ? 'var(--good)' : 'var(--cycling,var(--energy))', d: met === 'tcg' ? 3 : 1, tip: `${esc(s.name)}: ${f(s[k], 3)} over ${den(s)} completed goals` })))}</div>` : '<p class="status">No value for this boundary.</p>';
    $('bsch').innerHTML = S.map(s => { const runs = (s.model_runs || []).map(([a, b]) => ({ x0: a, x1: b, color: 'var(--exposure,var(--hot))', op: mode === 'run' ? .25 : .05 }));
      const gw = (s.goal_windows || []).map(([a, b]) => ({ x0: a, x1: b, color: 'var(--cool)', op: mode === 'goal' ? .2 : .05 }));
      return `<div class="panel chart"><b>Pause ${s.pause_s} s</b> <small class="status">${s.completed} completed · ${f((s.temp_c || []).length / 60, 0)} min</small>${lineChart({ series: [{ x: [...(s.temp_c || []).keys()], y: s.temp_c, color: 'var(--exposure,var(--hot))', width: 1.4 }], bands: [...gw, ...runs, ...(mode === 'session' ? [{ x0: 0, x1: (s.temp_c || []).length, color: 'var(--cool)', op: .06 }] : [])], xlab: 'seconds', ylab: '°C', h: 190 })}</div>`; }).join('');
    const PB = P.filter(p => p.metric === (met === 'tcg' ? 'cycling' : 'exposure'));
    const fmtB = (p, b) => { const x = p.per_completed_goal?.[b]; return x ? `${f(x.default, met === 'tcg' ? 3 : 1)} / ${f(x.paused, met === 'tcg' ? 3 : 1)}` : '—'; };
    $('bpairs').innerHTML = PB.length ? `<div class="panel"><b>All paired comparisons, ${met === 'tcg' ? 'cycling' : 'exposure'} per completed goal (no scheduled pause / scheduled pause)</b> <small class="status">reversed between model runs and the whole schedule in ${PB.filter(p => p.reversed).length} of ${PB.length}${PB.some(p => p.reversed_opposite) ? `; the opposite way in ${PB.filter(p => p.reversed_opposite).length}` : ''}</small>
      <div class="scroll"><table><thead><tr><th class="left">Pair</th><th>Model runs</th><th>Goal windows</th><th>Whole schedule</th><th class="left">Preferred: runs → schedule</th></tr></thead><tbody>
      ${PB.map(p => `<tr${p.reversed ? ' class="rev"' : ''}><td class="left">${esc(p.label)}</td><td>${fmtB(p, 'model_runs')}</td><td>${fmtB(p, 'goal_windows')}</td><td>${fmtB(p, 'whole_schedule')}</td><td class="left">${esc(p.preferred_model_execution)} → ${esc(p.preferred_schedule)}${p.reversed ? ' <b>reversed</b>' : ''}</td></tr>`).join('')}
      </tbody></table></div></div>` : '';
  };
  $('bg').onchange = render;
  $('bb').querySelectorAll('a').forEach(a => a.onclick = e => { e.preventDefault(); mode = a.dataset.m; $('bb').querySelectorAll('a').forEach(x => x.classList.toggle('on', x === a)); render(); });
  $('bm').querySelectorAll('a').forEach(a => a.onclick = e => { e.preventDefault(); met = a.dataset.x; $('bm').querySelectorAll('a').forEach(x => x.classList.toggle('on', x === a)); render(); });
  render();
}

// ---------- Readings: sensors, baselines per machine and firmware, portability
export async function readingsTop() {
  await loadCampaign();
  const r = await getJSON(D + 'readings.json'), b = C.man?.baselines_c || {};
  return `<div class="panel"><h3>Baselines used</h3><p class="hg-cap"><i>One rule for every machine.</i> ${esc(r?.rule || 'The baseline is the 25th percentile of the store\'s idle before each workload window on the package sensor; a rising window is not idle and is excluded.')} Every campaign run is after the firmware update, so campaign values use the new firmware baseline.</p>
    <div class="scroll"><table><thead><tr><th>Machine and state</th><th>Baseline °C</th></tr></thead><tbody>${Object.entries(b).map(([k, x]) => `<tr><td class="left">${esc(k)}</td><td data-v="${x}">${f(x, 2)}</td></tr>`).join('')}</tbody></table></div>
    ${await machineCards(r?.machines || [])}
    ${r?.machines?.length ? `<h3>Portability</h3><div class="scroll"><table><thead><tr><th>Machine</th><th>Sensor</th><th>Rate</th><th>Not shown</th></tr></thead><tbody>${r.machines.map(m => `<tr><td class="left">${esc(m.name)}</td><td class="left">${esc(m.sensor)}</td><td class="left">${esc(m.rate)}</td><td class="left">${esc(m.hidden || '')}</td></tr>`).join('')}</tbody></table></div>` : ''}</div>`;
}

// ---------- Machines: one page per machine, its summary and every session and goal page of its board run
export async function machinesView(arg) {
  await loadCampaign();
  const r = (await getJSON(D + 'readings.json')) || {}, ms = r.machines || [], v = $('view');
  if (!ms.length) { v.innerHTML = head('Machines', 'No machines in this build', ''); return; }
  const m = ms.find(x => x.key === arg) || ms[0], b = await getJSON(`thermal/${m.key}/board.json`);
  const bl = Object.entries(m.baselines_c || {}).map(([st, x]) => `${f(x, 2)} °C${st ? ' (' + esc(st) + ')' : ''}`).join(', ') || '—';
  const n = x => (typeof x === 'number' ? f(x, Number.isInteger(x) ? 0 : 1) : esc(x ?? '—'));
  v.innerHTML = `<div class="hg-tabs">${ms.map(x => `<a href="#machines/${esc(x.key)}" class="${x.key === m.key ? 'on' : ''}">${esc(x.name)}</a>`).join('')}</div>` +
    head('Machine', esc(m.name), esc(m.description || '')) +
    // five numbers in one row, then the measurement specification in its own full width section
    `<div class="cards">${[['Sessions', n(b?.sessions)], ['Goals', n(b?.goals)], ['Completed', n(b?.completed)], ['Verified successful', n(b?.correct)], ['Highest peak', b?.peak_c == null ? '<span title="no peak reading from the run recorder on this machine; goal peaks from the continuous trace are on each session page">see sessions</span>' : n(b.peak_c) + ' °C']].map(([a, x]) => `<div class="card"><small>${a}</small><b>${x}</b></div>`).join('')}</div>
    <div class="panel"><dl class="hg-spec" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px 24px;margin:0">${[['Sensor', esc(m.sensor || '—')], ['Sampling', esc(m.rate || '—')], ['Idle baseline', bl]].map(([a, x]) => `<div><dt class="status">${a}</dt><dd style="margin:2px 0 0">${x}</dd></div>`).join('')}</dl></div>
    ${m.hidden ? `<div class="note"><b>Not shown for this machine:</b> ${esc(m.hidden)}.</div>` : ''}
    ${m.depth ? `<p><a href="#leaderboard">Leaderboard →</a> · <a href="#goals">Campaign goals →</a> · <a href="#replay">Replays →</a></p>` : ''}
    <h2>Every session and goal page</h2><p class="status">Each page is self contained and works offline. <a href="thermal/${esc(m.key)}/index.html">Open the list in its own tab →</a></p>
    ${b ? `<iframe src="thermal/${esc(m.key)}/index.html" title="thermal pages of ${esc(m.name)}" style="width:100%;height:78vh;border:1px solid var(--hg-line);border-radius:14px;background:transparent"></iframe>` : '<p class="status">No thermal pages for this machine in this build.</p>'}`;
}

// one card per machine from its thermal board run (thermal/<key>/board.json), linked to its pages
async function machineCards(ms) {
  const cards = [];
  for (const m of ms) {
    const b = await getJSON(`thermal/${m.key}/board.json`);
    if (!b) continue;
    const n = x => (typeof x === 'number' ? f(x, Number.isInteger(x) ? 0 : 1) : esc(x ?? '—'));
    cards.push(`<a class="hg-card" href="#machines/${esc(m.key)}"><h3>${esc(m.name)}</h3><small>${n(b.sessions)} sessions · ${n(b.goals)} goals · ${n(b.completed)} completed · ${n(b.correct)} verified · peak ${n(b.peak_c)} °C</small><br><small>Open the machine →</small></a>`);
  }
  return cards.length ? `<h3>Machines</h3><p class="hg-cap"><i>Same method, ${cards.length} machines.</i> Each machine's thermal pages come from the same accounting run on its own store, with its own baseline.</p><div class="hg-cards4">${cards.join('')}</div>` : '';
}

// ---------- Plan: thermal card per task and setup, and the start-or-wait calculator
export async function plan() {
  await loadCampaign();
  const v = $('view'), setups = [...new Set(C.goals.map(g => `${setupOf(g)} · ${g.wf}`))];
  v.innerHTML = head('Plan', 'Will this goal cross the level?', `Predicted peak = current temperature + the task's typical rise on this setup. On the GB10 this caught ${key('planCaughtTaskPct') ?? '—'}% of the goals that reached 85 °C and raised a false alarm for ${key('planFalseAlarmTaskPct') ?? '—'}% of the goals that stayed below it, against ${key('planCaughtBasePct') ?? '—'}% and ${key('planFalseAlarmBasePct') ?? '—'}% with one average rise for every task (${key('nPlanTestGoals') ?? '—'} goals in ${key('nPlanTestGroups') ?? '—'} groups of at least three; the goal being predicted is left out of its median).`) + provisional() +
    `<div class="controls">${sel('ps', 'Setup', Object.fromEntries(setups.map(s => [s, s])), setups[0])}<label>Task<select id="pt"></select></label><label>Current temperature (°C)<input id="pc" type="number" value="58" step="0.5" min="30" max="99"></label>${sel('pl', 'Level', { 85: '85 °C', 92: '92 °C' }, 85)}</div><div id="pout"></div><h2>Thermal card of every task on this setup</h2><div id="pcard"></div>
    <div class="note"><b>Planning advice.</b> Start a goal when its predicted peak stays under the level; otherwise run a cooler task first or wait until the chip is below the level minus the task's rise. Interleave hot and cool tasks rather than running hot ones back to back. The rise is a median over the campaign goals of that task and setup; the 90th percentile is shown for a cautious plan.</div>`;
  const pool = () => C.goals.filter(g => `${setupOf(g)} · ${g.wf}` === $('ps').value && g.rise != null);
  const fillTasks = () => { const ts = [...new Set(pool().map(g => g.task))].sort(); $('pt').innerHTML = ts.map(t => `<option>${esc(t)}</option>`).join(''); };
  const card = () => [...groupBy(pool(), g => g.task)].map(([t, gs]) => ({ t, n: gs.length, rise: median(gs.map(g => g.rise)), rise90: q(gs.map(g => g.rise), .9), start: median(gs.map(g => g.start)), peak: median(gs.map(g => g.peak)), rate: median(gs.map(g => g.rate)), t85: median(gs.map(g => g.t85)), t92: median(gs.map(g => g.t92)), teg: median(gs.map(g => g.teg)) })).sort((a, b) => a.rise - b.rise);
  const render = () => {
    const cc = card(), t = cc.find(x => x.t === $('pt').value) || cc[0], cur = +$('pc').value, lvl = +$('pl').value;
    if (!t) { $('pout').innerHTML = '<p class="status">No goals for this setup.</p>'; return; }
    const pk = cur + t.rise, pk90 = cur + t.rise90, go = pk < lvl, cooler = cc.filter(x => cur + x.rise < lvl && x.t !== t.t)[0];
    $('pout').innerHTML = `<div class="cards"><div class="card"><small>Predicted peak</small><b style="color:${tempColor(pk)}">${f(pk, 1)} °C</b><small>cautious (90th percentile) ${f(pk90, 1)} °C</small></div>
      <div class="card"><small>Decision</small><b style="color:${go ? '#2fb57c' : '#e06a3a'}">${go ? 'Start' : cooler ? 'Run a cooler task' : 'Wait'}</b><small>${go ? `stays ${f(lvl - pk, 1)} °C under ${lvl} °C` : cooler ? `${esc(cooler.t)} predicts ${f(cur + cooler.rise, 1)} °C` : `wait until ${f(lvl - t.rise, 1)} °C`}</small></div>
      <div class="card"><small>Typical rise</small><b>${f(t.rise, 1)} °C</b><small>n ${t.n} goals</small></div></div>`;
    $('pcard').innerHTML = `<div class="scroll"><table><thead><tr>${['Task', 'Goals', 'Start °C', 'Rise °C', 'Rise P90 °C', 'Heating rate °C/s', 'Peak °C', 'Time > 85 °C s', 'Time > 92 °C s', 'TEG'].map(h => `<th data-sort>${h}</th>`).join('')}</tr></thead><tbody>${cc.map(x => `<tr><td class="left">${esc(x.t)}</td><td>${x.n}</td><td data-v="${x.start}">${f(x.start, 1)}</td><td data-v="${x.rise}" style="background:${tempColor(55 + x.rise)}33">${f(x.rise, 1)}</td><td data-v="${x.rise90}">${f(x.rise90, 1)}</td><td data-v="${x.rate}">${f(x.rate, 2)}</td><td data-v="${x.peak}">${f(x.peak, 1)}</td><td data-v="${x.t85}">${f(x.t85, 0)}</td><td data-v="${x.t92}">${f(x.t92, 0)}</td><td data-v="${x.teg}">${f(x.teg, 1)}</td></tr>`).join('')}</tbody></table></div>`;
    sortTable($('pcard'));
  };
  $('ps').onchange = () => { fillTasks(); render(); }; ['pt', 'pc', 'pl'].forEach(i => $(i).oninput = render);
  fillTasks(); render();
}

// ---------- Trust, Verify and Data additions for the campaign (shown above the existing pages)
export async function trustTop() {
  await loadCampaign();
  const t = await getJSON(D + 'trust.json');
  const ex = [...(C.lb?.excluded || []).map(e => ({ what: e.model, why: e.reason })), ...(t?.exclusions || [])];
  return `<div class="panel"><h3>Campaign exclusions, listed</h3><div class="scroll"><table><thead><tr><th>What</th><th>Why</th></tr></thead><tbody>${ex.map(e => `<tr><td class="left"><b>${esc(e.what)}</b></td><td class="left">${esc(e.why)}</td></tr>`).join('')}</tbody></table></div>
    ${t?.incidents?.length ? `<h3>Incidents</h3>${t.incidents.map(i => `<p><b>${esc(i.when)}.</b> ${esc(i.what)}</p>`).join('')}` : ''}
    ${t?.limits?.length ? `<h3>Known limits</h3><ul>${t.limits.map(l => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}</div>`;
}
export async function verifyTop() {
  await loadCampaign();
  const p = await getJSON(D + 'parity.json'), m = C.man;
  const rows = Object.entries(m?.files || {});
  const out = `<div class="panel" id="camp-check"><h3>Campaign files and parity</h3><p>${p ? `Parity against the independent analysis pipeline: <b style="color:${p.pass ? '#2fb57c' : '#e06a3a'}">${p.pass ? 'passed' : 'failed'}</b> · ${p.cells_checked ?? 0} leaderboard cells and ${p.keys_checked ?? 0} keys within ${p.tolerance ?? '1e-9'} · ${esc(p.date || '')}` : 'Parity has not been run for this build (provisional).'}</p>
    <p>HeatSpan ${esc(m?.heatspan_version)} · parameters ${esc(m?.heatspan_param_hash)} · campaign freeze ${esc(m?.freeze_commit)} · exported ${esc(m?.export_date)}</p>
    <button id="vh">Check the sha256 of every campaign file</button> <span id="vhr" class="status"></span></div>
    ${(m?.gates || []).length ? `<div class="panel"><h3>Release gates, written by the build</h3><p class="status">The build checks these before it writes any file; a release with a failed gate is refused.</p><div class="scroll"><table><thead><tr><th class="left">Gate</th><th class="left">What it checks</th><th class="left">Result</th><th class="left">Detail</th></tr></thead><tbody>${m.gates.map(g => `<tr><td class="left"><b>${esc(g.id)}</b> ${esc(g.name)}</td><td class="left">${esc(g.what)}</td><td class="left"><span class="ob-st ob-st-${g.pass ? 'M' : g.optional ? 'U' : 'R'}">${g.pass ? 'passed' : g.optional ? 'not in this build' : 'failed'}</span></td><td class="left">${esc(g.detail || '')}</td></tr>`).join('')}</tbody></table></div></div>` : ''}`;
  setTimeout(() => { const b = document.getElementById('vh'); if (!b) return; b.onclick = async () => {
    let ok = 0, bad = []; for (const [name, h] of rows) { const buf = await (await fetch(D + name)).arrayBuffer(); const d = [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map(x => x.toString(16).padStart(2, '0')).join(''); if (d === h) ok++; else bad.push(name); document.getElementById('vhr').textContent = `${ok} of ${rows.length} match`; }
    document.getElementById('vhr').innerHTML = bad.length ? `<span style="color:#e06a3a">${bad.length} differ: ${bad.slice(0, 5).map(esc).join(', ')}</span>` : `<span style="color:#2fb57c">all ${ok} files match the manifest</span>`; }; }, 0);
  return out;
}
export async function analysis() {
  await loadCampaign();
  const a = await getJSON(D + 'analysis.json'), v = $('view');
  v.innerHTML = head('Analysis', 'Figures and tables from the released data', 'Each figure with the released file it is drawn from. Every value a figure prints is a key listed on the Verify page.') +
    (a?.figures?.length ? `<div class="hg-cards4">${a.figures.map(x => `<div class="hg-card hg-reveal">${x.image ? `<img src="${esc(x.image)}" alt="${esc(x.title)}" style="width:100%;border-radius:10px">` : ''}<h3>${esc(x.title)}</h3><small>source: <code>${esc(x.source)}</code></small></div>`).join('')}</div>` : '<p class="status">No figure list in this build.</p>');
  reveal(v);
}
export async function dataTop() {
  await loadCampaign();
  const m = C.man;
  return `<div class="panel"><h3>Campaign dataset card</h3><p>${esc(m?.dataset)}: ${C.goals.length} goals in ${C.sessions.length} sessions, three rounds. Store shown by sandbox name only: ${esc(m?.store_label || 'release store')}. Units: temperature °C (hottest sensor), exposure eq. s above the machine baseline, cycling eq. 10 °C cycles, energy J, time s, clock UTC. Licences: code MIT, data CC BY 4.0.</p>
    <div class="scroll"><table><thead><tr><th>File</th><th>sha256</th></tr></thead><tbody>${Object.entries(m?.files || {}).slice(0, 60).map(([k, h]) => `<tr><td class="left"><a href="${D + esc(k)}" download>${esc(k)}</a></td><td class="left"><code>${esc(h.slice(0, 16))}…</code></td></tr>`).join('')}</tbody></table></div></div>`;
}


// ---------- Thermal signature: the 12 spokes, each a mid rank percentile among the reliable campaign goals
export const SIG12 = [['start', 'Start', '°C', 1], ['peak', 'Peak', '°C', 1], ['rise', 'Rise', '°C', 1], ['rate', 'Heating rate', '°C/s', 2],
  ['t85', 'Above 85', 's', 0], ['t92', 'Above 92', 's', 0], ['teg', 'Exposure', 'eq. s', 1], ['tcg', 'Cycling', 'eq. 10 °C cycles', 2],
  ['swing', 'Largest swing', '°C', 1], ['attempts', 'Attempts', '', 0], ['fall', 'Recovery fall', '°C', 1], ['rexp', 'Recovery exp.', 'eq. s', 1]];
const sigPop = () => C._sigpop || (C._sigpop = C.goals.filter(g => (g.population ?? 'campaign') === 'campaign' && !(g.coverage != null && g.coverage < 0.9)));
const sigCols = () => C._sigcols || (C._sigcols = Object.fromEntries(SIG12.map(([k]) => [k, sigPop().map(g => g[k]).filter(v => v != null && isFinite(v))])));
// mid rank percentile (ties count half), null when the value is unobserved: the same rule as the platform's goal pages
export function sigPct(g) { return SIG12.map(([k]) => { const x = g[k], xs = sigCols()[k]; if (x == null || !isFinite(x) || !xs.length) return null; let lo = 0, eq = 0; for (const v of xs) { if (v < x) lo++; else if (v === x) eq++; } return (lo + eq / 2) / xs.length; }); }
// SVG radar: rings at 25, 50, 75 and 100th percentile; an unobserved spoke breaks the outline (a gap, never a zero)
export function sigRadar(series, { size = 360, labels = true } = {}) {
  const n = SIG12.length, R = size * (labels ? .33 : .40), cx = size / 2, cy = size / 2, ang = i => -Math.PI / 2 + 2 * Math.PI * i / n;
  const pt = (i, r) => [cx + r * Math.cos(ang(i)), cy + r * Math.sin(ang(i))];
  const pad = labels ? size * .22 : 0;
  let o = `<svg viewBox="${-pad} 0 ${size + 2 * pad} ${size}" class="hg-radar" role="img" aria-label="thermal signature">`;
  for (const r of [.25, .5, .75, 1]) o += `<polygon points="${SIG12.map((_, i) => pt(i, R * r).join(',')).join(' ')}" fill="none" stroke="var(--hg-line,#8884)" stroke-width="${r === 1 ? 1.2 : .6}"/>`;
  SIG12.forEach(([, l], i) => { const [x, y] = pt(i, R); o += `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="var(--hg-line,#8884)" stroke-width=".6"/>`;
    if (labels) { const [lx, ly] = pt(i, R + 16), a = Math.cos(ang(i)); o += `<text x="${lx}" y="${ly}" font-size="11" fill="currentColor" text-anchor="${a > .3 ? 'start' : a < -.3 ? 'end' : 'middle'}" dominant-baseline="middle">${esc(l)}</text>`; } });
  for (const s of series) {
    const p = s.vals, pts = p.map((v, i) => v == null ? null : pt(i, R * Math.max(.02, v)));
    // the shape always closes through the observed spokes; a dashed segment bridges an unobserved one, which keeps a hollow mark
    const obs = pts.map((q2, i) => q2 ? i : -1).filter(i => i >= 0);
    if (obs.length > 2) o += `<polygon points="${obs.map(i => pts[i].join(',')).join(' ')}" fill="${s.color}" fill-opacity=".14" stroke="none"/>`;
    for (let k = 0; k < obs.length && obs.length > 1; k++) { const i = obs[k], j = obs[(k + 1) % obs.length], a = pts[i], b = pts[j], gap = (j - i + n) % n !== 1;
      o += `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${s.color}" stroke-width="2.2"${gap ? ' stroke-dasharray="4 4" stroke-opacity=".7"' : ''}/>`; }
    pts.forEach((q2, i) => { if (!q2) { const [x, y] = pt(i, R); o += `<circle cx="${x}" cy="${y}" r="3.2" fill="none" stroke="${s.color}" stroke-width="1.4"><title>${esc(s.label)} · ${esc(SIG12[i][1])}: not observed</title></circle>`; } });
    pts.forEach((q2, i) => { if (q2) o += `<circle cx="${q2[0]}" cy="${q2[1]}" r="2.6" fill="${s.color}"><title>${esc(s.label)} · ${esc(SIG12[i][1])}: ${f(100 * p[i], 0)}th percentile</title></circle>`; });
  }
  return o + '</svg>';
}
const SIGCOL = ['#c8682a', '#1b7a68', '#7a4fc2'];
const sigCap = () => `Each spoke ranks one entry among the ${sigPop().length} reliable campaign goals (outer = highest). A hollow mark on the rim and a dashed edge mark an entry that was not observed. ${C.man?.recovery_s ? `Recovery entries cover the ${C.man.recovery_s} s after the goal.` : ''}`;

export async function cSignatures(arg) {
  await loadCampaign();
  const v = $('view'), G = C.goals.filter(g => (g.population ?? 'campaign') === 'campaign');
  const pick = (arg ? decodeURIComponent(arg).split(',').map(Number) : []).filter(i => C.byId.has(i)).slice(0, 3);
  const byTask = [...groupBy(G, g => g.task)].sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  const opts = s => `<option value="">choose a goal</option>` + byTask.map(([t, gs]) => `<optgroup label="${esc(t)}">${gs.map(g => `<option value="${g.id}"${g.id === s ? ' selected' : ''}>${g.id} · ${esc(setupOf(g))} · round ${g.round}</option>`).join('')}</optgroup>`).join('');
  v.innerHTML = head('Signatures', 'Every goal signs its heat', `The temperature curve of a goal reduces to ${SIG12.length} entries, the thermal signature. Pick up to three campaign goals to overlay, or browse the median signature of each goal type. `) + provisional() +
    `<div class="controls">${[0, 1, 2].map(i => `<label>Goal ${i + 1}<select id="sg${i}">${opts(pick[i])}</select></label>`).join('')}</div><div id="sgout"></div>
     <h2>Gallery: the median signature of each goal type</h2><p class="hg-cap">${sigCap()}</p><div class="hg-two" id="gal"></div>`;
  const show = () => {
    const ids = [0, 1, 2].map(i => +$('sg' + i).value).filter(Boolean), gs = ids.map(id => C.byId.get(id));
    history.replaceState(null, '', '#signatures' + (ids.length ? '/' + ids.join(',') : ''));
    $('sgout').innerHTML = ids.length ? `<div class="hg-two"><div class="panel chart"><b>Signature, as percentiles</b>${sigRadar(gs.map((g, i) => ({ vals: sigPct(g), color: SIGCOL[i], label: 'goal ' + g.id })))}
        <div class="legend" style="display:flex;flex-wrap:wrap;gap:4px 14px">${gs.map((g, i) => `<span><i style="background:${SIGCOL[i]}"></i><a href="#trace/${g.session}/${g.id}">goal ${g.id}</a> · ${esc(g.task)} · ${esc(setupOf(g))}${g.coverage != null && g.coverage < .9 ? ' · <span class="hg-unrel">unreliable</span>' : ''}</span>`).join('')}</div><p class="hg-cap">${sigCap()}</p></div>
      <div class="panel"><table class="hg-table"><thead><tr><th>Entry</th>${gs.map(g => `<th>Goal ${g.id}</th>`).join('')}</tr></thead><tbody>${SIG12.map(([k, l, u, d], j) => `<tr><td style="text-align:left"><b>${esc(l)}</b> <small class="status">${u}</small></td>${gs.map(g => { const p = sigPct(g)[j]; return `<td data-v="${g[k] ?? ''}">${f(g[k], d)}${p == null ? '' : ` <small class="status">${f(100 * p, 0)}th</small>`}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div></div>`
      : '<p class="status">Choose one to three goals above to overlay their signatures.</p>';
  };
  [0, 1, 2].forEach(i => $('sg' + i).onchange = show); show();
  const types = [...groupBy(G.filter(g => !(g.coverage != null && g.coverage < .9)), g => g.type ?? g.wf ?? 'goal')].sort((a, b) => b[1].length - a[1].length);
  $('gal').innerHTML = types.map(([t, gs], i) => { const med = Object.fromEntries(SIG12.map(([k]) => [k, median(gs.map(g => g[k]))]));
    return `<div class="panel"><b>${esc(t)}</b> <small class="status">${gs.length} goals · median peak ${f(med.peak, 1)} °C</small>${sigRadar([{ vals: sigPct(med), color: tempColor(med.peak), label: t }], { size: 300 })}</div>`; }).join('') || '<p class="status">No goal types in this build.</p>';
}


// ---------- Characterization: the 2,604 executions, one hub page for its seven views
export function studyHub() {
  const P = [['#leaderboard/characterisation', 'Configurations', 'every model and serving setup, ranked on the characterization data'],
    ['#goals/characterisation', 'Executions', 'every execution with its curve'],
    ['#signatures/characterisation', 'Signatures', 'the signature of each execution'],
    ['#heatmap', 'Heat map', 'peak temperature by task and setup'],
    ['#schedules', 'Pause schedules', 'how cooling pauses between goals changed the heat'],
    ['#retries', 'Retries', 'what failed attempts cost'],
    ['#physics', 'Physics', 'heat follows power: rise against GPU power, and cooling time']];
  $('view').innerHTML = head('Characterization', 'What drives the heat: the characterization studies', 'The characterization dataset: executions across tasks, setups, retries and pause schedules. The leaderboard ranks setups on the benchmark campaign; the characterization explains where the heat comes from. Its signature has the 10 entries recorded for these executions.') +
    `<div class="hg-two">${P.map(([h, t, d]) => `<a class="panel" href="${h}" style="display:block;text-decoration:none"><b>${t} →</b><p class="status" style="margin:6px 0 0">${d}</p></a>`).join('')}</div>`;
}

// ---------- One campaign goal: where it sits (session, goal, attempts, model calls, 1 s cells), its verdict and its signature
export function hierarchySVG(g, sessionLen) {
  const W = 900, rowH = 30, gap = 14, L = 230, XS = t => L + (W - L - 10) * t / Math.max(1, sessionLen);
  const a = g.t0 ?? 0, b = g.t1 ?? a + (g.seconds || 0), XG = t => L + (W - L - 10) * (t - a) / Math.max(1, b - a), att = Math.max(1, g.attempts || 1), calls = Math.max(1, g.calls || 1);
  const rows = [
    ['Session ' + g.session, `${f(sessionLen / 60, 0)} min, goals in order`, [[0, sessionLen]]],
    ['Goal ' + g.id, `${f(b - a, 0)} s window`, [[a, b]]],
    [att === 1 ? '1 attempt' : att + ' attempts', 'each a full try', Array.from({ length: att }, (_, i) => [a + (b - a) * i / att, a + (b - a) * (i + .92) / att])],
    [calls + (calls === 1 ? ' model call' : ' model calls'), 'inside the attempts', Array.from({ length: Math.min(calls, 60) }, (_, i) => [a + (b - a) * i / Math.min(calls, 60), a + (b - a) * (i + .7) / Math.min(calls, 60)])],
    [`${f(b - a, 0)} cells of 1 s`, 'hottest reading per second', [[a, b]]],
  ];
  let o = `<svg class="hg-svg hier" viewBox="0 0 ${W} ${rows.length * (rowH + gap) + 8}" role="img" aria-label="where goal ${g.id} sits in its session">`;
  rows.forEach(([lab, cap, segs], i) => {
    const y = 4 + i * (rowH + gap), X = i === 0 ? XS : XG;   // the session row is drawn to session time; the rows below zoom into the goal
    o += `<text x="0" y="${y + 13}" font-size="13" font-weight="600" fill="currentColor">${esc(lab)}</text><text x="0" y="${y + 27}" font-size="10" fill="var(--ink3,#889)">${esc(cap.length > 40 ? cap.slice(0, 40) + '…' : cap)}<title>${esc(cap)}</title></text>`;
    if (i === 4) { const n = Math.min(240, Math.round(b - a)), w = (X(b) - X(a)) / Math.max(1, n); for (let k = 0; k < n; k++) o += `<rect x="${X(a) + k * w}" y="${y + 4}" width="${Math.max(.6, w - .4)}" height="${rowH - 8}" fill="var(--heat,#f2a93b)" fill-opacity=".55"/>`; }
    else segs.forEach(([s, e]) => { o += `<rect x="${X(s)}" y="${y + 4}" width="${Math.max(1.5, X(e) - X(s))}" height="${rowH - 8}" rx="3" fill="${['var(--line2,#3a4a6a)', 'var(--cool,#34d3e0)', 'var(--gold,#ffd27a)', 'var(--accent2,#ff7a3d)'][i]}" fill-opacity="${i ? .75 : .5}"/>`; });
    if (i === 0) o += `<rect x="${XS(a)}" y="${y + 2}" width="${Math.max(3, XS(b) - XS(a))}" height="${rowH - 4}" rx="2" fill="var(--cool,#34d3e0)"><title>goal ${g.id}</title></rect>`;
    if (i === 1) o += `<polygon points="${XS(a)},${y - gap + 2} ${XS(b)},${y - gap + 2} ${XG(b)},${y + 2} ${XG(a)},${y + 2}" fill="var(--cool,#34d3e0)" fill-opacity=".18"/>`;
  });
  return o + `</svg><p class="status">The rows below the session zoom into this goal. Attempts and calls are drawn evenly inside the goal window to show nesting and count; their exact times are in the replay.</p>`;
}

export async function cGoal(id) {
  await loadCampaign();
  const g = C.byId.get(+id), v = $('view');
  if (!g) return false;
  const sess = C.goals.filter(x => x.session === g.session), sLen = Math.max(...sess.map(x => x.t1 ?? 0), g.t1 ?? 0);
  const verdict = g.resolved_verdict ?? (g.verified ? 'correct' : g.completed ? 'wrong' : null);
  const word = verdict === 'correct' ? 'Successful goal' : verdict === 'wrong' || verdict === 'incorrect' ? 'Not verified correct' : 'No verdict';
  const src = g.verdict_source ? ({ correction: 'reviewed correction', assessed: 'stored verifier assessment' }[g.verdict_source] || g.verdict_source) : null;
  const pct = sigPct(g);
  const pub = s => String(s || '').replace('linear', 'single call');
  v.innerHTML = head('Goal ' + g.id, `${esc(g.task)}`, `${esc(g.model)} ${esc(g.precision)} · ${esc(pub(g.suite))} · session ${g.session} · round ${g.round ?? '—'}`) +
    `<div class="cards"><div class="card"><small>Outcome</small><b>${word}</b><small>${src ? 'from the ' + esc(src) : 'verdict rule: reviewed correction, then the stored assessment'}</small></div>
      <div class="card"><small>Start to peak</small><b>${f(g.start, 1)} → ${f(g.peak, 1)} °C</b><small>rise ${f(g.rise, 1)} °C</small></div>
      <div class="card"><small>Exposure TEG</small><b>${f(g.teg, 1)}</b><small>eq. s at the reference temperature</small></div>
      <div class="card"><small>Cycling TCG</small><b>${f(g.tcg, 2)}</b><small>eq. 10 °C cycles</small></div>
      <div class="card"><small>Energy</small><b>${f(g.energy_j / 1000, 2)} kJ</b><small>${f(g.seconds, 0)} s</small></div></div>
    <section class="panel"><h2>Where this goal sits</h2>${hierarchySVG(g, sLen)}</section>
    <div class="grid2"><section class="panel"><h2>Thermal signature</h2>${sigRadar([{ vals: pct, color: SIGCOL[0], label: 'goal ' + g.id }])}<p class="status">${sigCap()}</p></section>
      <section class="panel"><h2>The twelve entries</h2><table class="tbl"><thead><tr><th class="left">Entry</th><th>Value</th><th>Percentile</th></tr></thead><tbody>
      ${SIG12.map(([k, l, u, d], i) => `<tr><td class="left">${esc(l)}</td><td>${g[k] == null ? '<span class="undef">not observed</span>' : f(g[k], d) + (u ? ' ' + esc(u) : '')}</td><td>${pct[i] == null ? '—' : f(100 * pct[i], 0)}</td></tr>`).join('')}</tbody></table></section></div>
    <section class="panel"><h2>Open it</h2><p><a href="#replay/goal/${g.session}/${g.id}">Replay this goal</a> · <a href="#trace/${g.session}/${g.id}">Trace explorer</a> · <a href="#replay/session/${g.session}">The whole session</a>${g.page ? ` · <a href="${esc(g.page)}">Thermal page</a>` : ''} · <a href="#signatures/${g.id}">Compare signatures</a> · <a href="#" id="gjson">Download this goal (JSON)</a></p></section>`;
  $('gjson').onclick = e => { e.preventDefault(); const blob = new Blob([JSON.stringify(g, null, 1)], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `hotgoals_goal_${g.id}.json`; a.click(); };
  return true;
}
