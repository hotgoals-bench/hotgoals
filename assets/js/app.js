// HotGoals single page application. Views are selected by the URL hash.
import { S, loadCore, loadSessions, loadPhysics, loadTrace, rawOf, json, sum, mean, median, quantile, group, intersect, esc, fmt, signed,
  cfgName, rowKey, wfLabel, tasksOf, score, lever, leaderboardRows, fit, af, teg, SIG, setEa, setMachine, tegRef } from './core.js';
import { scatter, goalTrace, radar, spark, hbars, heat, heatScale, heatInk, heatCurve } from './charts.js';
import { runVerification } from './verify.js';
import { learnView } from './learn.js';
import { initTips, reveal } from './kit.js';
import { cLeaderboard, cGoals, goalThermal, cCompare, traceView, boundaries, readingsTop, plan, trustTop, verifyTop, analysis, dataTop, machinesView, cSignatures, studyHub, cGoal } from './campaign.js';
import { replayView } from './replay.js';
import { homePage } from './home.js';
import { accountsPage } from './accounts.js';
import { observe } from './observe.js';
import { categoriesPanel } from './benchmark.js';
import { decide, pareto, tray, pinButton, wirePins } from './decide.js';
import { contributeV2, community } from './community.js';
import { profiles, objectives, contribute, verificationTop, datasetCard, sessionChecks, explain, reproduce, runLocal } from './phase3.js';
import { landing } from './landing.js';
import { sessionsPage, setsPage, firmwarePage, walkthroughs, schedulesFinal } from './chunk3.js';

const $ = id => document.getElementById(id);
const view = () => $('view');
const V = k => S.values[k];
const N = k => { const v = S.values[k]; if (v == null) return null; const n = parseFloat(String(v).replace(/[−–]/g, '-').replace(/\\[,;:!]?/g, '').replace(/[,\s$]/g, '')); return Number.isFinite(n) ? n : null; };

// ---------- UI helpers
// energy per successful goal; per completed goal (marked *) where no goal of the row has a recorded verdict
const epCell = r => r.epsg != null ? { h: fmt(r.epsg / 1000, 1), v: r.epsg } : r.epcg != null ? { h: fmt(r.epcg / 1000, 1) + '<sup title="no goals with a recorded verdict: energy per completed goal">*</sup>', v: r.epcg } : { h: '—', v: null };

function head(eyebrow, title, lead) { return `<div class="eyebrow">${esc(eyebrow)}</div><h1>${title}</h1>${lead ? `<p class="lead">${lead}</p>` : ''}`; }
function select(id, label, opts, value) { return `<label>${esc(label)}<select id="${id}">${Object.entries(opts).map(([k, v]) => `<option value="${esc(k)}"${k === value ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></label>`; }
function cards(pairs) { return '<div class="cards">' + pairs.map(([k, v, s]) => `<div class="card"><small>${esc(k)}</small><b>${v}</b>${s ? `<small>${s}</small>` : ''}</div>`).join('') + '</div>'; }
function table(headers, rows) {
  const cell = c => typeof c === 'object' && c !== null ? `<td data-v="${esc(c.v)}"${c.left ? ' class="left"' : ''}${c.style ? ` style="${c.style}"` : ''}>${c.h}</td>` : `<td>${c ?? '—'}</td>`;
  return `<div class="scroll"><table><thead><tr>${headers.map(h => `<th scope="col" data-sort>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => '<tr>' + r.map(cell).join('') + '</tr>').join('')}</tbody></table></div>`;
}
function sortable(root = document) {
  root.querySelectorAll('table').forEach(t => t.querySelectorAll('th[data-sort]').forEach((th, i) => th.onclick = () => {
    const body = t.tBodies[0], rows = [...body.rows], dir = th.dataset.dir === 'asc' ? -1 : 1;
    t.querySelectorAll('th').forEach(x => delete x.dataset.dir); th.dataset.dir = dir === 1 ? 'asc' : 'desc';
    const val = r => { const c = r.cells[i]; const v = c.dataset.v ?? c.textContent; const n = parseFloat(String(v).replace(/[−]/g, '-').replace(/[,%+]/g, '')); return isNaN(n) ? String(v) : n; };
    rows.sort((a, b) => { const x = val(a), y = val(b); return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))) * dir; });
    rows.forEach(r => body.appendChild(r));
  }));
}
function csv(rows, name) {
  const blob = new Blob([rows.map(r => r.map(v => '"' + String(v ?? '').replaceAll('"', '""') + '"').join(',')).join('\r\n')], { type: 'text/csv' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const outcome = g => g.correct === 1 ? '<span class="tag good">successful</span>' : g.correct === 0 ? '<span class="tag bad">failed check</span>' : g.completed ? '<span class="tag">no recorded verdict</span>' : '<span class="tag bad">not completed</span>';
const rowLink = name => `<a href="#row/${encodeURIComponent(name)}">${esc(name.replace(/ · (agentic|linear)$/, ''))}</a>`;
const pctCell = v => ({ h: `<span class="${v < 0 ? 'neg' : v > 0 ? 'pos' : ''}">${signed(v, 0)}%</span>`, v });
const tempCell = (v, lo = 50, hi = 95) => ({ h: `<span class="heatcell" style="background:${heatScale(v, lo, hi)};color:${heatInk(v, lo, hi)}">${fmt(v, 1)}</span>`, v });
const wfSpan = w => `<span class="${w === 'agentic' ? 'agent' : 'linear'}">${wfLabel(w)}</span>`;
function sigNorm(g, ref) { return SIG.map(([k]) => { const r = ref[k]; return r && g[k] != null ? (g[k] - r.lo) / ((r.hi - r.lo) || 1) : 0; }); }
function sigRef(gs) { return Object.fromEntries(SIG.map(([k]) => [k, { lo: quantile(gs.map(g => g[k]), 0.02) ?? 0, hi: quantile(gs.map(g => g[k]), 0.98) ?? 1 }])); }

// ---------- Home
async function earlierHome(el) {
  const K = S.kept, nT = tasksOf(K).size, nC = group(K, cfgName).size;
  const ag = score(K.filter(g => g.wf === 'agentic')), li = score(K.filter(g => g.wf === 'linear'));
  const pair = (N('figOneEnergyAkJ') && N('figOneTegA')) ? { eA: N('figOneEnergyAkJ'), eB: N('figOneEnergyBkJ'), tA: N('figOneTegA'), tB: N('figOneTegB') } : null;
  const ses = await loadSessions(); const P = ses?.rows || [];
  const sp = m => { const x = P.filter(r => r.model.includes(m)); return x.length ? sum(x.map(r => r.sess_phi)) / sum(x.map(r => r.hours)) : null; };
  const mis = sp('Mistral'), qw = sp('Qwen');
  const pol = [...group(P, r => r.pause_s)].sort((a, b) => a[0] - b[0]).map(([p, x]) => ({ p, perGoal: sum(x.map(r => r.sess_phi)) / (sum(x.map(r => r.done)) || 1) }));
  const star = K.filter(g => g.trace).reduce((x, y) => (y.teg > (x?.teg ?? -1) ? y : x), null);
  el.innerHTML = `
    ${cards([['Goals', fmt(K.length)], ['Setups', nC, 'model and serving engine'], ['Tasks', nT], ['Entries per signature', SIG.length], ['Median peak, agent', fmt(ag.peak, 1) + ' °C', 'single call ' + fmt(li.peak, 1) + ' °C']])}
    <p class="status">These come from the characterization studies (${fmt(S.kept.length)} executions in the analysis population), kept apart from the verified campaign.</p>
    <div class="grid3">
      <div class="panel finding"><div class="eyebrow">Energy is not exposure</div><div class="big grad">${pair ? `${signed(100 * (pair.tB / pair.tA - 1), 0)}% exposure` : 'Same energy'}</div><p>${pair ? `Two executions of one agentic task used ${fmt(pair.eA, 1)} and ${fmt(pair.eB, 1)} kJ, almost the same chip energy, but their thermal exposure differed by ${fmt(Math.abs(100 * (pair.tB / pair.tA - 1)), 0)}%. The curve, not the energy, sets the exposure.` : 'An example pair appears here when its values are in the release.'}</p><a href="#goals">Open the goals →</a></div>
      <div class="panel finding"><div class="eyebrow">Model size is not heat</div><div class="big grad">${mis && qw ? fmt(mis / qw, 1) + '×' : '—'}</div><p>Exposure per scheduled hour of the smaller Mistral 7B against Qwen3 30B in the pause sessions. A small model that serves goals faster keeps the GPU busier and the chip hotter.</p><a href="#schedules">See the schedules →</a></div>
      <div class="panel finding"><div class="eyebrow">Pauses trade work for heat</div><div class="big grad">${pol.length > 1 ? fmt(pol[pol.length - 1].perGoal / pol[0].perGoal, 1) + '×' : '—'}</div><p>Session exposure per completed goal under the longest pause against no pause. Pauses lower the exposure per hour, but fewer goals finish, so the exposure per goal does not fall.</p><a href="#schedules">See the trade-off →</a></div>
    </div>
    <h2>Start here</h2>
    <div class="grid3">
      <div class="panel"><h3>🔥 Leaderboard</h3><p>Exposure per goal and per successful goal (TESG), peak, start, time above 85 °C and heating rate, per setup and workflow.</p><a href="#leaderboard">Open →</a></div>
      <div class="panel"><h3>✍️ Signatures</h3><p>Every goal leaves a thermal signature. Overlay up to three as fingerprints and browse the gallery by goal type.</p><a href="#signatures/characterisation">Compare signatures →</a></div>
      <div class="panel"><h3>🧪 Verify</h3><p>Recomputes exposure from the released temperature traces in your browser and checks every goal for consistency.</p><a href="#verify">Run the checks →</a></div>
    </div>`;
}

// ---------- Leaderboard
function leaderboard() {
  view().innerHTML = head('Leaderboard', 'Thermal exposure per AI goal', 'One row per setup and workflow. TEG is the thermal exposure of a goal in equivalent seconds at 50 °C, failed attempts included; TESG divides the exposure of every goal in scope, failures and goals without a verdict included, by the successful ones. Lower is better at the same success rate. Temperatures are the hottest reported sensor.') +
    `<div class="controls">${select('ea', 'Activation energy', { teg: '0.7 eV (main)', teg05: '0.5 eV', teg09: '0.9 eV' }, S.tegKey)}${select('wf', 'Workflow', { all: 'Both workflows', linear: 'Single call', agentic: 'Agent' }, 'all')}${select('plan', 'Runs', { all: 'All runs', cont: 'Continuous only', pause: 'Pause sweep only' }, 'all')}${select('cohort', 'Tasks', { matched: 'Shared by every row (fair)', all: 'All goals of each row' }, 'matched')}<label>Model<input id="q" placeholder="filter"></label><button id="dl">Download CSV</button></div><div id="out"></div>`;
  const render = () => {
    setEa($('ea').value);
    const pl = $('plan').value, f = g => ($('wf').value === 'all' || g.wf === $('wf').value) && (pl === 'all' || (pl === 'cont' ? !(g.pause_s > 0) && g.plan !== 'fixed_pause' : (g.pause_s > 0 || g.plan === 'fixed_pause'))) && g.model.toLowerCase().includes($('q').value.toLowerCase());
    const rows = leaderboardRows({ matched: $('cohort').value === 'matched', filter: f }).sort((a, b) => a.wf > b.wf ? -1 : a.wf < b.wf ? 1 : (a.tegPerGoal ?? 1e12) - (b.tegPerGoal ?? 1e12));
    const pts = rows.filter(r => r.tegPerGoal > 0).map(r => ({ x: r.peak, y: r.tegPerGoal, color: r.wf === 'agentic' ? 'var(--agent)' : 'var(--linear)', shape: r.wf === 'agentic' ? 'tri' : 'circle', r: 6, opacity: .95, title: `${r.name}: ${fmt(r.tegPerGoal)} eq. s per goal, median peak ${fmt(r.peak, 1)} °C`, href: '#row/' + encodeURIComponent(r.name) }));
    const cols = ['Setup', 'Workflow', 'Tasks', 'Goals', 'Completed', 'With a recorded verdict', 'Successful', 'Success %', 'TEG / goal', 'TEG / completed', 'TESG', 'Median start °C', 'Median peak °C', 'Median rise °C', 'Heating rate °C/s', 'Time > 85 °C (s)', 'Goals over 85 °C', 'Energy / goal (kJ)', 'Energy / successful goal (kJ)'];
    $('out').innerHTML = `<div class="panel chart"><b>Exposure per goal against median peak</b> <small class="status">log scale; click a point to open its goals</small>${scatter({ points: pts, ylog: true, xlabel: 'median peak temperature (°C)', ylabel: 'TEG per goal (eq. s)', height: 300 })}<div class="legend"><span><i style="background:var(--linear);border-radius:50%"></i>single call</span><span><i style="background:var(--agent)"></i>agent</span></div></div>` +
      table(cols, rows.map(r => [{ h: rowLink(r.name), v: r.name, left: true }, { h: wfSpan(r.wf), v: r.wf }, r.tasks, r.n, r.completed, r.judged, r.correct, { h: fmt(r.success, 0), v: r.success },
        { h: `<b>${fmt(r.tegPerGoal)}</b>`, v: r.tegPerGoal }, { h: fmt(r.tegPerCompleted), v: r.tegPerCompleted }, { h: fmt(r.tesg), v: r.tesg }, tempCell(r.start), tempCell(r.peak), { h: fmt(r.rise, 1), v: r.rise }, { h: fmt(r.rate, 2), v: r.rate }, { h: fmt(r.t85, 1), v: r.t85 }, { h: fmt(r.hotShare, 0) + '%', v: r.hotShare }, { h: fmt(r.energy / 1000, 1), v: r.energy }, epCell(r)])) +
      ($('cohort').value === 'matched' ? '' : '<div class="note"><b>Different task mixes.</b> Configurations ran different mixes of tasks. Compare the two workflows within a configuration; do not rank configurations. Choose "Shared by every row" for a like for like view.</div>') +
      `<div class="note"><b>How to read this table.</b> Counts are real goals. TEG per goal averages each task once, so it differs from the paper's values, which count each goal; TESG uses only goals with a recorded verdict and divides by successful ones, so it is empty until a row has one. Energy per successful goal counts the same way; where a row has no goal with a recorded verdict it shows energy per completed goal, marked *. ${$('cohort').value === 'matched' ? `Fair mode keeps only the tasks every visible row ran in its workflow (${rows.find(r => r.wf === 'linear')?.common ?? '—'} single call, ${rows.find(r => r.wf === 'agentic')?.common ?? '—'} agent).` : 'Rows use all their goals and are not directly comparable.'} Temperatures in a pause session depend on the heat left by earlier goals; compare pause policies on the <a href="#schedules">Schedules</a> page.</div>`;
    sortable($('out'));
    $('dl').onclick = () => csv([cols, ...rows.map(r => [r.name.replace(/ · (agentic|linear)$/, ''), wfLabel(r.wf), r.tasks, r.n, r.completed, r.judged, r.correct, r.success?.toFixed(1), r.tegPerGoal?.toFixed(0), r.tegPerCompleted?.toFixed(0), r.tesg?.toFixed(0), r.start?.toFixed(1), r.peak?.toFixed(1), r.rise?.toFixed(1), r.rate?.toFixed(2), r.t85?.toFixed(1), r.hotShare?.toFixed(0), (r.energy / 1000)?.toFixed(2), r.epsg != null ? (r.epsg / 1000).toFixed(2) : r.epcg != null ? (r.epcg / 1000).toFixed(2) + ' (per completed)' : ''])], 'hotgoals_leaderboard.csv');
  };
  view().querySelectorAll('select,input').forEach(n => n.oninput = render); render();
}
function rowView(name) {
  const gs = S.kept.filter(g => rowKey(g) === name);
  if (!gs.length) { view().innerHTML = head('Row', 'Not found', ''); return; }
  const s = score(gs), ref = sigRef(S.kept);
  const byTask = [...group(gs, g => g.task)].map(([t, x]) => [{ h: `<a href="#task/${encodeURIComponent(t)}">${esc(t)}</a>`, v: t, left: true }, esc(x[0].type), x.length, sum(x.map(g => g.correct === 1 ? 1 : 0)) + ' / ' + x.filter(g => g.correct != null).length, { h: fmt(mean(x.map(g => g.teg))), v: mean(x.map(g => g.teg)) }, tempCell(median(x.map(g => g.peak))), { h: fmt(mean(x.map(g => g.seconds)), 1), v: mean(x.map(g => g.seconds)) }]);
  const avgSig = SIG.map(([k]) => { const v = median(gs.map(g => g[k])), r = ref[k]; return (v - r.lo) / ((r.hi - r.lo) || 1); });
  view().innerHTML = head('Leaderboard row', esc(name.replace(' · agentic', ' · agent').replace(' · linear', ' · single call')), 'Every kept goal of this row, including tasks outside the shared set.') +
    cards([['Goals', s.n], ['Successful / with a recorded verdict', s.correct + ' / ' + s.judged], ['TEG per goal', fmt(s.tegPerGoal) + ' eq. s'], ['Median peak', fmt(s.peak, 1) + ' °C'], ['TESG', fmt(s.tesg) + ' eq. s'], [s.epsg != null ? 'Energy / successful goal' : 'Energy / completed goal', fmt((s.epsg ?? s.epcg) / 1000, 1) + ' kJ']]) +
    `<div class="grid2"><div class="panel chart"><b>Median signature of this row</b>${radar(SIG.map(x => x[1]), [{ vals: avgSig, color: 'var(--accent)', label: name }])}</div><div class="panel chart"><b>Peak against energy, every goal</b>${scatter({ points: gs.map(g => ({ x: g.energy_j / 1000, y: g.peak, color: heatScale(g.teg, 1, quantile(S.kept.map(x => x.teg), .98), true), r: 3.5, title: `goal ${g.id}: ${fmt(g.energy_j / 1000, 1)} kJ, ${fmt(g.peak, 1)} °C`, href: '#goal/' + g.id })), xlabel: 'energy (kJ)', ylabel: 'peak (°C)', height: 280 })}</div></div>` +
    '<h2>Per task</h2>' + table(['Task', 'Goal type', 'Goals', 'Successful', 'Mean TEG', 'Median peak °C', 'Mean s'], byTask) + '<h2>Goals</h2>' + goalTable(gs);
  sortable();
}

// ---------- Compare
const LEVERS = {
  workflow: [g => g.wf === 'linear', g => g.wf === 'agentic', 'Workflow: single call → agent'],
  engine: [g => g.model.startsWith('Mistral 7B') && g.engine === 'vLLM', g => g.model.startsWith('Mistral 7B') && g.engine === 'SGLang', 'Engine: vLLM → SGLang (Mistral 7B)'],
  precision: [g => g.model.startsWith('Qwen3 4B') && !/FP8/.test(g.model), g => g.model.startsWith('Qwen3 4B') && /FP8/.test(g.model), 'Precision: Qwen3 4B → FP8'],
  model: [g => g.model.startsWith('Qwen3 30B'), g => g.model.startsWith('Mistral 7B') && g.engine === 'vLLM', 'Model: Qwen3 30B → Mistral 7B']
};
function compare(preset) {
  const p = LEVERS[preset] ? preset : 'workflow';
  view().innerHTML = head('Compare', 'Change one thing, measure the heat', 'Each lever compares two sets of goals on the tasks both ran, each task counted once. Energy and exposure are shown side by side, because they do not always move together.') +
    `<div class="chips">${Object.entries(LEVERS).map(([k, v]) => `<a href="#compare/characterisation/${k}"><button${k === p ? ' class="on"' : ''}>${esc(v[2])}</button></a>`).join('')}</div><div id="cmp"></div>`;
  const [fa, fb] = LEVERS[p], L = lever(fa, fb);
  const A = S.kept.filter(fa), B = S.kept.filter(fb), T = intersect([tasksOf(A), tasksOf(B)]);
  const per = [...T].map(t => { const ea = mean(A.filter(g => g.task === t).map(g => g.teg)), eb = mean(B.filter(g => g.task === t).map(g => g.teg)), ja = mean(A.filter(g => g.task === t).map(g => g.energy_j)), jb = mean(B.filter(g => g.task === t).map(g => g.energy_j)); return { t, dt: 100 * (eb / ea - 1), de: 100 * (jb / ja - 1) }; }).filter(x => isFinite(x.dt) && isFinite(x.de));
  $('cmp').innerHTML = cards([['Shared tasks', L.tasks], ['TEG per goal, change', `<span class="${L.tegChange < 0 ? 'neg' : 'pos'}">${signed(L.tegChange, 0)}%</span>`], ['Energy per goal, change', `<span class="${L.energyChange < 0 ? 'neg' : 'pos'}">${signed(L.energyChange, 0)}%</span>`], ['Median peak, A → B', `${fmt(L.a.peak, 1)} → ${fmt(L.b.peak, 1)} °C`], ['TESG change', signed(L.tesgChange, 0) + '%']]) +
    table(['Measure', 'A', 'B', 'Change'], [['TEG per goal (eq. s)', L.a.tegPerGoal, L.b.tegPerGoal], ['TESG (eq. s)', L.a.tesg, L.b.tesg], ['Energy per goal (kJ)', L.a.energy / 1000, L.b.energy / 1000], ['Energy per successful goal (kJ)', (L.a.epsg ?? L.a.epcg) / 1000, (L.b.epsg ?? L.b.epcg) / 1000], ['Median start (°C)', L.a.start, L.b.start], ['Median peak (°C)', L.a.peak, L.b.peak], ['Median heating rate (°C/s)', L.a.rate, L.b.rate], ['Mean time above 85 °C (s)', L.a.t85, L.b.t85]].map(([k, a, b]) => [{ h: `<b>${k}</b>`, v: k, left: true }, { h: fmt(a, a < 10 ? 2 : 0), v: a }, { h: fmt(b, b < 10 ? 2 : 0), v: b }, pctCell(a && b ? 100 * (b / a - 1) : null)])) +
    `<div class="panel chart"><b>Energy change against exposure change, task by task</b> <small class="status">points off the diagonal are tasks where the exposure moved differently from the energy</small>${scatter({ points: per.map(x => ({ x: x.de, y: x.dt, color: x.dt < 0 ? 'var(--good)' : 'var(--hot)', r: 4.5, opacity: .9, title: `${x.t}: energy ${signed(x.de, 0)}%, exposure ${signed(x.dt, 0)}%` })), lines: [{ points: [[-100, -100], [400, 400]], color: 'var(--sub)', dash: '4 4' }], xlabel: 'change in energy per goal (%)', ylabel: 'change in TEG per goal (%)', height: 300 })}</div>`;
  sortable($('cmp'));
}

// ---------- Goals
function goalTable(gs) {
  return table(['Goal', 'Setup', 'Workflow', 'Task', 'Runs', 'Outcome', 'Start °C', 'Peak °C', 'TEG', 'Energy kJ', 's', 'Curve'], gs.map(g => [{ h: `<a href="#goal/${g.id}">${g.id}</a>`, v: g.id }, { h: esc(cfgName(g)), v: cfgName(g), left: true }, { h: wfSpan(g.wf), v: g.wf }, { h: `<a href="#task/${encodeURIComponent(g.task)}">${esc(g.task)}</a>`, v: g.task, left: true }, esc(g.plan), outcome(g), tempCell(g.start), tempCell(g.peak), { h: fmt(g.teg), v: g.teg }, { h: fmt(g.energy_j / 1000, 1), v: g.energy_j }, { h: fmt(g.seconds, 0), v: g.seconds }, g.trace ? `<a href="#goal/${g.id}">open</a>` : '—'])) + (gs.length > 400 ? `<p class="status">Showing 400 of ${fmt(gs.length)}. Narrow the search to see the rest.</p>` : '');
}
function goals() {
  view().innerHTML = head('Goals', 'Every goal and its curve', `All ${fmt(S.goals.length)} goals in the release, including excluded ones with their reason. Open a goal for its temperature curve, its signature and its attempts.`) +
    `<div class="controls"><label>Search<input id="q" placeholder="goal id, task, model, type…" size="38"></label>${select('wf', 'Workflow', { all: 'Both', linear: 'Single call', agentic: 'Agent' }, 'all')}${select('oc', 'Outcome', { all: 'All', ok: 'Successful', bad: 'Failed check', nj: 'No recorded verdict', ex: 'Excluded' }, 'all')}${select('hot', 'Heat', { all: 'All', h85: 'Reached 85 °C or more', h90: 'Reached 92 °C or more' }, 'all')}</div><p id="n" class="status"></p><div id="out"></div>`;
  const render = () => {
    const q = $('q').value.toLowerCase(), wf = $('wf').value, oc = $('oc').value, hot = $('hot').value;
    const gs = S.goals.filter(g => (wf === 'all' || g.wf === wf) && (oc === 'all' || (oc === 'ok' && g.correct === 1) || (oc === 'bad' && g.correct === 0) || (oc === 'nj' && g.correct == null) || (oc === 'ex' && g.reason)) && (hot === 'all' || (hot === 'h85' ? g.t85 > 0 : (g.t92 ?? g.t90) > 0)) && [g.id, g.task, g.model, g.engine, g.type, g.plan, g.reason].join(' ').toLowerCase().includes(q));
    const PS = 300, pages = Math.max(1, Math.ceil(gs.length / PS)); pg = Math.min(pg, pages - 1);
    const pager = pages > 1 ? `<div class="controls pager"><button type="button" data-pg="-1"${pg ? '' : ' disabled'}>Previous</button><span class="status">goals ${fmt(pg * PS + 1)} to ${fmt(Math.min(gs.length, (pg + 1) * PS))} of ${fmt(gs.length)}</span><button type="button" data-pg="1"${pg < pages - 1 ? '' : ' disabled'}>Next</button></div>` : '';
    $('n').textContent = fmt(gs.length) + ' goals'; $('out').innerHTML = pager + goalTable(gs.slice(pg * PS, (pg + 1) * PS)) + pager; sortable($('out'));
    $('out').querySelectorAll('[data-pg]').forEach(b => b.onclick = () => { pg += +b.dataset.pg; render(); $('out').scrollIntoView(); });
  };
  let pg = 0;
  view().querySelectorAll('select,input').forEach(n => n.oninput = () => { pg = 0; render(); }); render();
}
async function goal(id) {
  const g = S.byId.get(+id);
  if (!g) { view().innerHTML = head('Goal', 'Not found', 'No goal with that id in this release.'); return; }
  const ref = sigRef(S.kept), C = S.consts;
  view().innerHTML = head('Goal ' + g.id, `<a href="#task/${encodeURIComponent(g.task)}" style="color:inherit">${esc(g.task)}</a>`, `${esc(g.model)} · ${esc(g.engine)} · ${wfLabel(g.workflow || g.wf)} · ${esc(g.type)} · runs: ${esc(g.plan)} ${g.reason ? `<span class="tag bad">${esc(g.reason)}</span>` : ''}`) +
    cards([['Outcome', outcome(g)], ['Start → peak', `${fmt(g.start, 1)} → ${fmt(g.peak, 1)} °C`], ['TEG', fmt(g.teg) + ' eq. s'], ['Energy', fmt(g.energy_j / 1000, 2) + ' kJ'], ['Time above 85 °C', fmt(g.t85, 1) + ' s'], ['Attempts', g.attempts]]) +
    `<div class="panel chart" id="tr"><b>Temperature curve</b> <p class="status">Loading the trace…</p></div>
     <div class="grid2"><div class="panel chart"><b>Thermal signature</b> <small class="status">each axis scaled to the 2nd to 98th percentile of all goals</small>${radar(SIG.map(x => x[1]), [{ vals: sigNorm(g, ref), color: 'var(--accent)', label: 'goal ' + g.id }])}</div>
     <div class="panel"><b>The ${SIG.length} entries</b>${table(['Entry', 'Value', 'Percentile among goals'], SIG.map(([k, l, u]) => { const all = S.kept.map(x => x[k]).filter(Number.isFinite).sort((a, b) => a - b); const pr = all.length && Number.isFinite(g[k]) ? 100 * all.filter(v => v <= g[k]).length / all.length : null; return [{ h: `<b>${l}</b>`, v: l, left: true }, fmt(g[k], u === '°C/s' ? 2 : u === '°C' ? 1 : 0) + ' ' + u, { h: `<div style="display:flex;gap:6px;align-items:center"><div style="width:90px;height:7px;border-radius:4px;background:var(--line)"><div style="width:${fmt(pr, 0)}%;height:7px;border-radius:4px;background:${heat((pr || 0) / 100)}"></div></div>${pr == null ? '—' : fmt(pr, 0)}</div>`, v: pr }]; }))}</div></div>
     <div class="note">Reproduce this goal with SQL: <code>SELECT * FROM goals WHERE id = ${g.id}</code> in <a href="#learn">Learn SQL</a>.</div>`;
  sortable();
  const tr = await loadTrace(g.id);
  if (!tr) { $('tr').innerHTML = '<b>Temperature curve</b><p class="status">No trace for this goal in this release (excluded goals and goals without a recorded run have none).</p>'; return; }
  const rw = rawOf(tr), tb = g.baseline_c ?? tr.baseline_c ?? C.baseline_c, local = rw ? tegRef(rw.ts, rw.T, { from: tr.exec[0], to: tr.exec[1], tb }) : tegRef(tr.t, tr.z1, { from: tr.exec[0], to: tr.exec[1], tb });   // the published rule (midpoint partition)
  $('tr').innerHTML = `<b>Temperature curve</b> <small class="status">hottest sensor colored by temperature, GPU zone in violet, GPU power in cyan below; green: execution window, amber: ${C.recovery_window_s} s recovery; dashed lines mark attempt starts</small>${goalTrace(tr, { thresholds: C.thresholds_c, baseline: C.baseline_c })}
    <div class="legend"><span><i style="background:${heat(.8)}"></i>hottest sensor</span><span><i style="background:var(--gpu)"></i>GPU zone</span><span><i style="background:var(--cool)"></i>GPU power</span><span>TEG recomputed here from the trace: <b>${fmt(local.teg)}</b> eq. s (stored ${fmt(g.teg)})</span></div>`;
}


// ---------- Retries
function retries() {
  const R = S.kept.filter(g => /^retry/.test(g.plan) || g.attempts > 1), A = S.kept.filter(g => g.wf === 'agentic');
  const by = [...group(A, g => g.attempts)].sort((a, b) => a[0] - b[0]).map(([n, gs]) => ({ n, goals: gs.length, teg: median(gs.map(g => g.teg)), energy: median(gs.map(g => g.energy_j)), start: median(gs.map(g => g.start)), peak: median(gs.map(g => g.peak)) }));
  const ctl = S.kept.filter(g => /^retry/.test(g.plan) && g.wf === 'agentic');
  const pairs = [...group(ctl, g => g.task)].map(([t, gs]) => gs.sort((a, b) => a.attempts - b.attempts)).filter(gs => gs.length > 1);
  view().innerHTML = head('Retries', 'What each added attempt costs', 'A goal includes all its attempts, so a retry is never free. The controlled retry runs held each agent goal to a fixed number of attempts on the same tasks; the other runs show retries as they happened.') +
    cards([['Goals with more than one attempt', fmt(R.filter(g => g.attempts > 1).length)], ['Controlled retry goals', fmt(ctl.length)], ['Tasks in the controlled runs', new Set(ctl.map(g => g.task)).size]]) +
    `<div class="grid2"><div class="panel chart"><b>Exposure against attempts, agent goals</b>${scatter({ points: A.map(g => ({ x: g.attempts + (Math.random() - .5) * .25, y: g.teg, color: /^retry/.test(g.plan) ? 'var(--hot)' : 'var(--agent)', r: 3, opacity: .55, title: `goal ${g.id}: ${g.attempts} attempts, ${fmt(g.teg)} eq. s`, href: '#goal/' + g.id })), lines: [{ points: by.map(b => [b.n, b.teg]), color: 'var(--gold)', width: 2.4 }], xlabel: 'attempts', ylabel: 'TEG (eq. s)', height: 300 })}<div class="legend"><span><i style="background:var(--hot)"></i>controlled retry runs</span><span><i style="background:var(--agent)"></i>other runs</span><span><i style="background:var(--gold)"></i>median</span></div></div>
    <div class="panel chart"><b>The same task at more attempts (controlled runs)</b>${pairs.length ? scatter({ points: [], lines: pairs.map((gs, i) => ({ points: gs.map(g => [g.attempts, g.teg]), color: heat(.3 + .6 * i / Math.max(1, pairs.length - 1)), width: 1.8 })), xlabel: 'attempts', ylabel: 'TEG (eq. s)', height: 300 }) : '<p class="status">No controlled retry runs in this release.</p>'}<p class="status">One line per task. Each attempt level ran once, so the start temperature of each run is shown in the table below.</p></div></div>` +
    table(['Attempts', 'Agent goals', 'Median TEG', 'Median energy (kJ)', 'Median start °C', 'Median peak °C'], by.map(b => [b.n, b.goals, { h: fmt(b.teg), v: b.teg }, { h: fmt(b.energy / 1000, 1), v: b.energy }, tempCell(b.start), tempCell(b.peak)]));
  sortable();
}


// ---------- Tasks (the suite)
async function tasksView(arg) {
  const T = (await json('data/suite/tasks.json', true)) || [], ver = await json('data/suite/version.json', true);
  const R = (await json('data/suite/rubrics.json', true)) || [];
  if (!T.length) { view().innerHTML = head('Tasks', 'The suite is not in this build', 'Run scripts/make_suite.py.'); return; }
  const show = v => typeof v === 'object' ? `<pre>${esc(JSON.stringify(v, null, 1))}</pre>` : esc(v);
  if (arg) {
    const t = T.find(x => x.id === decodeURIComponent(arg));
    if (!t) { view().innerHTML = head('Task', 'Not found', ''); return; }
    const gs = S.kept.filter(g => g.task === t.id), rub = R.find(r => r.task_category === t.category);
    view().innerHTML = head('Task · ' + esc(t.goal_type || t.category || ''), esc(t.name || t.id), esc(t.description || '')) +
      cards([['Task id', `<code>${esc(t.id)}</code>`], ['Goals in the release', fmt(gs.length)], ['Median TEG', fmt(median(gs.map(g => g.teg))) + ' eq. s'], ['Median peak', fmt(median(gs.map(g => g.peak)), 1) + ' °C'], ['Suite', `${esc(ver?.suite)} · ${esc(ver?.fingerprint)}`]]) +
      `<div class="panel"><h3>Prompt</h3><pre>${esc(t.prompt ?? '—')}</pre><h3>How success is decided</h3>${show(t.expectation ?? 'judge with the category rubric')}${rub ? `<h3>Judge rubric (${esc(t.category)})</h3>${show(rub.rubric || rub.judge_method)}` : ''}</div>
      <details class="panel"><summary><b>Full task definition</b></summary>${show(t)}</details>
      <h2>Every setup on this task</h2>` + table(['Setup', 'Workflow', 'Goals', 'Successful', 'Median TEG', 'Median peak °C'], [...group(gs, rowKey)].map(([n, x]) => [{ h: rowLink(n), v: n, left: true }, { h: wfSpan(x[0].wf), v: x[0].wf }, x.length, sum(x.map(g => g.correct === 1 ? 1 : 0)) + ' / ' + x.filter(g => g.correct != null).length, { h: fmt(median(x.map(g => g.teg))), v: median(x.map(g => g.teg)) }, tempCell(median(x.map(g => g.peak)))])) +
      '<h2>Goals</h2>' + goalTable(gs);
    sortable(); return;
  }
  view().innerHTML = head('Tasks', 'Exactly what was measured', `<a href="#catalog">The Workload Catalog</a> distinguishes runnable, automatically checked and historical workloads, with their measurements; this page is the suite exactly as the campaign ran it. HotGoals ${esc(ver?.suite)} (fingerprint <code>${esc(ver?.fingerprint)}</code>): ${T.length} tasks with their catalog prompts, tools and success rules (the questions as written in the catalog; the prompts and answers of individual executions are not released). Numbers are comparable only within one fingerprint.`) +
    `<div class="controls"><label>Search<input id="q" placeholder="task, type, prompt…" size="34"></label></div><div id="out"></div>`;
  const render = () => { const q = $('q').value.toLowerCase();
    const rows = T.filter(t => JSON.stringify(t).toLowerCase().includes(q));
    $('out').innerHTML = table(['Task', 'Goal type', 'Prompt (start)', 'Tool calls', 'Success decided by', 'Goals'], rows.map(t => [{ h: `<a href="#task/${encodeURIComponent(t.id)}">${esc(t.name || t.id)}</a><br><small class="status">${esc(t.id)}</small>`, v: t.id, left: true }, esc(t.goal_type || t.category), { h: esc(String(t.prompt ?? '').slice(0, 90)) + (String(t.prompt ?? '').length > 90 ? '…' : ''), v: t.prompt, left: true }, t.tool_calls ?? '—', esc(t.expectation?.scorer_type || 'judge'), S.kept.filter(g => g.task === t.id).length]));
    sortable($('out')); };
  $('q').oninput = render; render();
}

// ---------- Signatures
async function signatures(arg) {
  const K = S.kept, ref = sigRef(K), pick = (arg ? decodeURIComponent(arg).split(',').map(Number) : []).filter(i => S.byId.has(i)).slice(0, 3);
  const colors = ['var(--accent)', 'var(--cool)', 'var(--hot)'];
  // goals grouped by task, each option names the goal, its setup and workflow; nothing is chosen until the reader picks
  const byTask = [...group(K, g => g.task)].sort((a, b) => a[0].localeCompare(b[0]));
  const opts = sel => `<option value="">choose a goal</option>` + byTask.map(([t, gs]) => `<optgroup label="${esc(t)}">${gs.map(g => `<option value="${g.id}"${g.id === sel ? ' selected' : ''}>${g.id} · ${esc(cfgName(g))} · ${wfLabel(g.wf)}</option>`).join('')}</optgroup>`).join('');
  view().innerHTML = head('Signatures', 'Every execution signs its heat', `Like a handwritten signature, the temperature curve records how a goal ran. The ${SIG.length} entries recorded for the characterization studies reduce it to a fingerprint. Pick up to three goals to overlay, or browse typical signatures by goal type.`) +
    `<div class="controls">${[0, 1, 2].map(i => `<label>Goal ${i + 1}<select id="sg${i}">${opts(pick[i])}</select></label>`).join('')}</div><div id="sgout"></div>
    <h2>Gallery: the median signature of each goal type</h2><div class="gallery" id="gal"></div>`;
  const show = () => {
    const ids = [0, 1, 2].map(i => +$('sg' + i).value).filter(Boolean);
    history.replaceState(null, '', '#signatures/characterisation' + (ids.length ? '/' + ids.join(',') : ''));
    $('sgout').innerHTML = ids.length ? `<div class="grid2"><div class="panel chart">${radar(SIG.map(x => x[1]), ids.map((id, i) => ({ vals: sigNorm(S.byId.get(id), ref), color: colors[i], label: 'goal ' + id })))}<div class="legend">${ids.map((id, i) => `<span><i style="background:${colors[i]}"></i><a href="#goal/${id}">goal ${id}</a> · ${esc(S.byId.get(id).task)} · ${wfLabel(S.byId.get(id).wf)}</span>`).join('')}</div></div>
      <div class="panel">${table(['Entry', ...ids.map(id => 'Goal ' + id)], SIG.map(([k, l, u]) => [{ h: `<b>${l}</b>`, v: l, left: true }, ...ids.map(id => fmt(S.byId.get(id)[k], u === '°C/s' ? 2 : u === '°C' ? 1 : 0))]))}</div></div>` : '<p class="status">Choose one to three goals above to overlay their signatures.</p>';
    sortable($('sgout'));
  };
  [0, 1, 2].forEach(i => $('sg' + i).onchange = show);
  show();
  const types = [...group(K, g => g.type)].sort((a, b) => b[1].length - a[1].length);
  $('gal').innerHTML = types.map(([t, gs]) => { const vals = SIG.map(([k]) => { const v = median(gs.map(g => g[k])), r = ref[k]; return (v - r.lo) / ((r.hi - r.lo) || 1); }); return `<div class="panel"><b>${esc(t)}</b> <small class="status">${gs.length} goals · peak ${fmt(median(gs.map(g => g.peak)), 1)} °C</small>${radar(SIG.map(x => x[1].split(' ')[0]), [{ vals, color: heat(Math.min(1, median(gs.map(g => g.peak - 50)) / 45)), label: t }], { size: 220 })}</div>`; }).join('');
}

// ---------- Heat map
function heatmap() {
  view().innerHTML = head('Heat map', 'Every task, every setup', 'Mean value per task and setup on the inferno scale: dark is cool, bright is hot. Empty cells were not run. Click a row to open the task\'s goals.') +
    `<div class="controls">${select('wf', 'Workflow', { linear: 'Single call', agentic: 'Agent' }, 'agentic')}${select('m', 'Measure', { teg: 'TEG per goal', peak: 'Peak °C', rise: 'Rise °C', t85: 'Time above 85 °C', rate: 'Heating rate' }, 'teg')}</div><div class="ramp"></div><div id="out"></div>`;
  const render = () => {
    const wf = $('wf').value, m = $('m').value, pool = S.kept.filter(g => g.wf === wf && g.plan === 'none');
    const cfgs = [...new Set(pool.map(cfgName))].sort(), ts = [...new Set(pool.map(g => g.task))].sort();
    const cell = (t, c) => mean(pool.filter(g => g.task === t && cfgName(g) === c).map(g => g[m]));
    const all = ts.flatMap(t => cfgs.map(c => cell(t, c))).filter(v => v != null), lo = quantile(all, .02), hi = quantile(all, .98), log = m === 'teg';
    $('out').innerHTML = `<div class="scroll"><table><thead><tr><th>Task</th>${cfgs.map(c => `<th title="${esc(c)}">${esc(c.replace(' · vLLM', '').replace(' · SGLang', ' (SGLang)'))}</th>`).join('')}</tr></thead><tbody>${ts.map(t => `<tr><td><a href="#goals" onclick="setTimeout(()=>{const q=document.getElementById('q');if(q){q.value='${esc(t)}';q.dispatchEvent(new Event('input'))}},60)">${esc(t)}</a></td>${cfgs.map(c => { const v = cell(t, c); return `<td style="background:${v == null ? 'transparent' : heatScale(v, Math.max(lo, log ? 1 : lo), hi, log)};color:${v == null ? 'inherit' : heatInk(v, Math.max(lo, log ? 1 : lo), hi, log)};text-align:center" title="${esc(t)} · ${esc(c)}: ${v == null ? 'not run' : fmt(v, 1)}">${v == null ? '' : fmt(v, m === 'rate' ? 2 : 0)}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div><p class="status">Continuous runs only, so that the heat left by a pause schedule does not color the comparison.</p>`;
  };
  view().querySelectorAll('select').forEach(n => n.onchange = render); render();
}

// ---------- Schedules
async function schedules() {
  if (S.consts?.export === 'final') return schedulesFinal(view());   // the final export: schedules from boundaries.json
  const d = await loadSessions(); const R = d?.rows || [];
  view().innerHTML = head('Schedules', 'What a pause buys, and what it costs', 'The pause sweep ran the same goals with no pause or a pause of 150, 500 or 1500 s between goals. Waiting time counts in the hour; session exposure includes goals, pauses and cooling; TESG counts exposure inside the execution windows per successful goal.') + '<div id="out"></div>';
  if (!R.length) { $('out').innerHTML = '<p class="status">sessions.json is not in this build.</p>'; return; }
  const rows = [...group(R, r => r.model + '|' + r.pause_s)].map(([k, x]) => { const [m, p] = k.split('|'), h = sum(x.map(r => r.hours)); return { m, p: +p, n: x.length, goals: sum(x.map(r => r.goals)), doneH: sum(x.map(r => r.done)) / h, succH: sum(x.map(r => r.succ)) / h, assessed: sum(x.map(r => r.assessed)), peak: median(x.map(r => r.peak)), phiH: sum(x.map(r => r.sess_phi)) / h, phiDone: sum(x.map(r => r.sess_phi)) / (sum(x.map(r => r.done)) || 1), tesg: sum(x.map(r => r.succ)) ? sum(x.map(r => r.teg_judged ?? r.teg)) / sum(x.map(r => r.succ)) : null }; }).sort((a, b) => a.m.localeCompare(b.m) || a.p - b.p);
  const models = [...new Set(rows.map(r => r.m))], col = ['var(--accent)', 'var(--cool)', 'var(--hot)'];
  $('out').innerHTML = `<div class="grid2"><div class="panel chart"><b>Exposure per hour against goals per hour</b> <small class="status">each line is one model, from no pause (right) to the longest pause (left)</small>${scatter({ points: rows.map(r => ({ x: r.doneH, y: r.phiH, color: col[models.indexOf(r.m)], r: 6, opacity: .95, title: `${r.m}, pause ${r.p} s: ${fmt(r.doneH, 1)} goals/h, ${fmt(r.phiH)} eq. s/h` })), lines: models.map((m, i) => ({ points: rows.filter(r => r.m === m).map(r => [r.doneH, r.phiH]), color: col[i], width: 2 })), xlabel: 'completed goals per scheduled hour', ylabel: 'session exposure per hour (eq. s)', height: 300 })}<div class="legend">${models.map((m, i) => `<span><i style="background:${col[i]}"></i>${esc(m)}</span>`).join('')}</div></div>
    <div class="panel chart"><b>Exposure per completed goal by pause</b>${hbars(rows.map(r => ({ label: `${r.m.split(' ').slice(0, 2).join(' ')} · ${r.p} s`, v: r.phiDone, color: col[models.indexOf(r.m)], title: `${fmt(r.phiDone)} eq. s per completed goal` })), { unit: '' })}</div></div>` +
    table(['Model', 'Pause (s)', 'Sessions', 'Goals', 'Assessed', 'Completed / h', 'Successful / h', 'Median peak °C', 'Session exposure / h', 'Exposure / completed goal', 'TESG'], rows.map(r => [{ h: esc(r.m), v: r.m, left: true }, r.p, r.n, r.goals, r.assessed, { h: fmt(r.doneH, 1), v: r.doneH }, { h: fmt(r.succH, 1), v: r.succH }, tempCell(r.peak), { h: fmt(r.phiH), v: r.phiH }, { h: fmt(r.phiDone), v: r.phiDone }, { h: fmt(r.tesg), v: r.tesg }])) +
    `<div class="note"><b>Reading the trade-off.</b> A pause lowers the exposure per hour, but it costs completed goals, so the exposure per goal does not fall. Before each goal the guard also waits until the chip cools below its start limit, which lengthens the real gap beyond the policy; that waiting is part of the hour. Successful goals per hour fill in as goals get a verdict.</div>`;
  sortable($('out'));
}

// ---------- Physics
async function physics() {
  const ph = await loadPhysics();
  view().innerHTML = head('Physics', 'Why the heat follows the power, and where it does not', 'The chip behaves like a heat store with a fixed leak: at steady state the temperature rise is the power times a constant R. Over a finite window the area under the rise is R times the energy above idle plus a timing term. These views test that on real goals.') +
    cards([['Calibrated R (GPU rail → GPU zone)', fmt(N('rCalibration'), 3) + ' °C·s/J', `cycles ${V('rCycleLow') ?? '—'} to ${V('rCycleHigh') ?? '—'}, at about ${V('calPowerW') ?? '—'} W`], ['Rate fit over executions', fmt(N('rRateAll'), 2) + ' °C/W', 'R² ' + (V('rRateR2All') ?? '—')], ['Fast time scale', `${V('tauFastLowS') ?? '—'} to ${V('tauFastHighS') ?? '—'} s`], ['Slow time scale', `${V('tauSlowLowS') ?? '—'} to ${V('tauSlowHighS') ?? '—'} s`]]) +
    '<div id="out"></div>';
  if (!ph?.rate?.length) { $('out').innerHTML = '<p class="status">physics.json is not in this build.</p>'; return; }
  const P = ph.rate, F = fit(P.map(p => p[0]), P.map(p => p[1])), xr = [Math.min(...P.map(p => p[0])), Math.max(...P.map(p => p[0]))], Rc = N('rCalibration');
  const bands = [[0, 55], [55, 60], [60, 65], [65, 70], [70, 200]].map(([lo, hi]) => { const s = P.filter(p => p[3] >= lo && p[3] < hi); return { label: hi < 200 ? `${lo}–${hi} °C` : `≥${lo} °C`, n: s.length, k: s.length >= 20 ? fit(s.map(p => p[0]), s.map(p => p[1])).k : null }; });
  $('out').innerHTML = `<div class="grid2"><div class="panel chart"><b>Mean GPU-zone rise against mean GPU power, one point per execution</b><br><small class="status">fit ${fmt(F.k, 3)} °C/W (R² ${fmt(F.r2, 2)}, n ${fmt(F.n)}); dashed: steady state with the calibrated R</small>${scatter({ points: P.map(p => ({ x: p[0], y: p[1], color: p[2] === 'agentic' ? 'var(--agent)' : 'var(--linear)', r: 2.4, opacity: .5, shape: p[2] === 'agentic' ? 'tri' : 'circle' })), lines: [{ points: xr.map(x => [x, F.k * x + F.c]), color: 'var(--gold)', width: 2.2 }, ...(Rc ? [{ points: xr.map(x => [x, Rc * x + F.c]), color: 'var(--hot)', dash: '6 5' }] : [])], xlabel: 'mean GPU power (W)', ylabel: 'mean rise above idle (°C)', height: 300 })}<div class="legend"><span><i style="background:var(--linear)"></i>single call</span><span><i style="background:var(--agent)"></i>agent</span><span><i style="background:var(--gold)"></i>fit</span><span><i style="background:var(--hot)"></i>steady state</span></div></div>
    <div class="panel chart"><b>Does the slope change when the chip starts hot?</b><br><small class="status">fit within each band of GPU-zone start temperature; bands with fewer than 20 executions are left empty</small>${hbars(bands.map(b => ({ label: `${b.label} (n ${b.n})`, v: b.k ?? 0, color: heat(0.25 + 0.15 * bands.indexOf(b)), title: b.k == null ? 'too few executions' : fmt(b.k, 3) + ' °C/W' })), { unit: ' °C/W' })}<p class="status">A flat profile means one regime over that range. Other owners of this chip report that the firmware raises the fan in steps at about 80 and 90 °C on the hottest sensor, which would change the slope above that point.</p></div></div>
    <div class="note"><b>Why real executions sit below the steady line.</b> An execution of about a minute ends before the chip reaches its steady temperature, and part of its heat leaves after the window closes. The slope across executions is consistent with that, although two slopes alone cannot prove it; isolated goals followed by a full cool-down test it directly.</div>`;
}

// ---------- Machine
function machine() {
  const zones = [['tj_max', 'package maximum (hottest sensor)', 'all headline results'], ['cpu_e_clu0', 'efficiency cores, cluster 0', ''], ['cpu_p_clu0', 'performance cores, cluster 0', ''], ['cpu_e_clu1', 'efficiency cores, cluster 1', ''], ['cpu_p_clu1', 'performance cores, cluster 1', 'often the hottest at peaks'], ['gpu', 'GPU zone', 'used for R and the GPU analysis'], ['soc', 'rest of the system on chip', '']];
  view().innerHTML = head('Machine', 'The first machine: a desktop NVIDIA GB10', 'A 20-core Arm CPU and a Blackwell GPU share one package and its cooler in a small air-cooled box. These are the signals the benchmark reads, and the machine\'s thermal card.') +
    `<div class="grid2"><div class="panel chart"><b>The seven temperature zones</b>${pkgMap()}</div><div class="panel"><b>Thermal card</b>${table(['Item', 'Value'], [['Hottest sensor', 'package maximum; a CPU cluster at the peaks'], ['GPU sensor offset at peaks', `${V('gpuGapLowC') ?? '—'} to ${V('gpuGapHighC') ?? '—'} °C below the package maximum`], ['Idle baseline (25th percentile of idle readings before work, per firmware state)', BASELINES()], ['Time scales', `fast ${V('tauFastLowS') ?? '—'} to ${V('tauFastHighS') ?? '—'} s · slow ${V('tauSlowLowS') ?? '—'} to ${V('tauSlowHighS') ?? '—'} s`], ['R (GPU rail → GPU zone)', `${V('rCalibration') ?? '—'} °C·s/J at about ${V('calPowerW') ?? '—'} W`], ['Vendor limits (NVML, GPU)', `slowdown ${V('nvmlSlowdownC') ?? '—'} °C · shutdown ${V('nvmlShutdownC') ?? '—'} °C`], ['Firmware power limits', 'package 140 and 142 W · system 231 and 244 W'], ['Fan reading', 'constant 2, including at 87 to 92 °C; no speed or control interface'], ['Guard used in the runs', `stop at ${S.consts.guard_stop_c} °C held for 3 s (our setting)`], ['Cooling condition', 'cooler cleaned on 30 November; room air conditioned, setpoint 75 °F']].map(([a, b]) => [{ h: `<b>${a}</b>`, v: a, left: true }, { h: esc(b), v: b, left: true }]))}</div></div>
    <h2>Zones</h2>${table(['Zone', 'What it covers', 'Used for'], zones.map(z => [{ h: `<code>${z[0]}</code>`, v: z[0], left: true }, { h: esc(z[1]), v: z[1], left: true }, { h: esc(z[2]), v: z[2], left: true }]))}
    <div class="note"><b>More machines.</b> The method also runs on an Intel x86 laptop and an Apple M4; their goals join this site as machine tabs when their release data is built.</div>`;
  sortable();
}
function pkgMap() {
  const b = (x, y, w, h, t, c) => `<g><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="${c}" fill-opacity=".25" stroke="${c}" stroke-width="1.6"/><text x="${x + w / 2}" y="${y + h / 2 + 4}" text-anchor="middle" style="fill:var(--ink);font-size:12px;font-weight:650">${t}</text></g>`;
  return `<svg viewBox="0 0 420 300" role="img" aria-label="package map"><rect x="8" y="8" width="404" height="284" rx="18" fill="none" stroke="var(--line)" stroke-width="2"/><text x="20" y="28" style="font-size:11px">one package · one cooler</text>
    ${b(24, 44, 180, 70, 'CPU P cluster 0', heat(.75))}${b(216, 44, 180, 70, 'CPU P cluster 1', heat(.85))}${b(24, 124, 180, 46, 'CPU E cluster 0', heat(.45))}${b(216, 124, 180, 46, 'CPU E cluster 1', heat(.45))}${b(24, 182, 260, 92, 'Blackwell GPU', 'var(--gpu)')}${b(296, 182, 100, 92, 'SoC', heat(.35))}
    <text x="210" y="290" text-anchor="middle" style="font-size:10.5px">tj_max reports the maximum over the package</text></svg>`;
}

// ---------- Trust
function trust() {
  const K = S.kept, cov = K.map(g => g.coverage).filter(Number.isFinite), ex = S.goals.filter(g => g.reason);
  view().innerHTML = head('Trust', 'When is a curve complete enough?', 'Exposure is integrated between neighboring samples; an interval longer than the gap rule is left out and reported as missing coverage. Two recorders, one per session and one per model run, share one clock and are merged.') +
    cards([['Median coverage', fmt(100 * median(cov), 1) + '%'], ['Goals at ≥ 95% coverage', fmt(100 * cov.filter(c => c >= .95).length / (cov.length || 1), 0) + '%'], ['Gap rule', S.consts.max_gap_s + ' s'], ['Excluded goals', ex.length]]) +
    `<div class="panel chart"><b>Coverage of every goal</b>${scatter({ points: K.filter(g => isFinite(g.coverage)).map(g => ({ x: g.seconds, y: 100 * g.coverage, color: g.coverage >= .95 ? 'var(--good)' : 'var(--warn)', r: 2.4, opacity: .5, title: `goal ${g.id}: ${fmt(100 * g.coverage, 1)}%`, href: '#goal/' + g.id })), xlog: true, xlabel: 'goal duration (s)', ylabel: 'covered share of the window (%)', height: 280 })}</div>
    <h2>What we checked, and how the analysis handles it</h2>${table(['Check', 'Finding', 'Handling'], [['Recorder coverage', 'Up to and including the pause sweep, the session recorder paused during model runs', 'Merged with the run recorder on the common clock; from the matched-throughput runs on, the session recorder runs without interruption'], ['Hottest sensor', 'The GPU reads several degrees below the package maximum at peaks', 'Package maximum for all headline results'], ['Firmware units', 'Raw channel values need a channel-specific divisor', 'Converted per channel and cross-checked against the ACPI zone'], ['Machine state', 'Dust raised peaks before cleaning; three abrupt power losses', 'Cleaned period analyzed; an independent guard watched the hottest sensor'], ['Aborted sessions', 'A session that ended without closing has no end time', 'It ends where the next session starts, so no goal is lost'], ['Room temperature', 'Not recorded; air conditioning set to 75 °F', 'Stated as a limitation']].map(r => r.map((c, i) => ({ h: i ? esc(c) : `<b>${esc(c)}</b>`, v: c, left: true }))))}
    <h2>Excluded goals</h2>${ex.length ? table(['Goal', 'Setup', 'Task', 'Reason'], ex.map(g => [{ h: `<a href="#goal/${g.id}">${g.id}</a>`, v: g.id }, { h: esc(cfgName(g)), v: cfgName(g), left: true }, { h: esc(g.task), v: g.task, left: true }, `<span class="tag bad">${esc(g.reason)}</span>`])) : '<p>None.</p>'}`;
  sortable();
}

// ---------- Science
async function science() {
  const C = S.consts, a = t => fmt(af(t), 2);
  view().innerHTML = head('Science', 'From a temperature curve to a number', 'The arithmetic behind every view, in the order you need it. Every formula here is the one behind every number on this site.') +
    `<div class="lessons"><div class="panel toc"><b>Contents</b>${['af', 'teg', 'tesg', 'trap', 'sig', 'r', 'tau', 'taylor', 'limits'].map(k => `<a href="#science" data-j="${k}">${{ af: '1. Why temperature weighted time matters', teg: '2. Exposure of one goal (TEG)', tesg: '3. Per successful goal (TESG)', trap: '4. Adding up between samples', sig: '5. The thermal signature', r: '6. Heat follows power (R)', tau: '7. How fast it cools', taylor: '8. Exposure and energy, to second order', limits: '9. What this does not claim' }[k]}</a>`).join('')}</div><div>
    <section id="s-af" class="panel"><h2>1. Weighting time by temperature</h2><p>Several aging mechanisms in chips accelerate with temperature following the Arrhenius law, so exposure weights each second by an Arrhenius factor; the weighting is a benchmark convention for comparing stress, not an estimate of damage. The acceleration factor compares the rate at temperature T with the rate at a reference of ${C.t0_c} °C:</p><div class="math">AF(T) = exp[ (E<sub>a</sub>/k) · (1/T<sub>0</sub> − 1/T) ]</div><p>with T in kelvin, k = 8.617×10⁻⁵ eV/K, T₀ = ${C.t0_c} °C and activation energy E<sub>a</sub> = ${C.ea_ev} eV (results are also reported for 0.5 and 0.9 eV). Live values: AF(60 °C) = ${a(60)}, AF(70 °C) = ${a(70)}, AF(85 °C) = ${a(85)}, AF(90 °C) = ${a(90)}. A second at 90 °C counts as about ${a(90)} seconds at 50 °C.</p></section>
    <section id="s-teg" class="panel"><h2>2. Exposure of one goal (TEG)</h2><p>Thermal exposure measures temperature-weighted time relative to the machine’s idle baseline over the goal’s execution window W<sub>g</sub>. It is a stress indicator and does not estimate physical damage or remaining lifetime.</p><div class="math">TEG(g) = ∫<sub>W<sub>g</sub></sub> [ AF(T(t)) − AF(T<sub>b</sub>) ] dt</div><p>in equivalent seconds at ${C.t0_c} °C, with T the hottest sensor and T<sub>b</sub> the idle baseline of the machine and firmware state, the 25th percentile of its idle readings before measurement windows (${BASELINES()}); results from different firmware states are never pooled. A goal includes all its attempts, so failures are never free. The same integral over the ${C.recovery_window_s} s after the goal gives the recovery exposure, and over a whole session the session exposure.</p></section>
    <section id="s-tesg" class="panel"><h2>3. Per successful goal (TESG)</h2><div class="math">TESG(S) = Σ<sub>g∈S</sub> TEG(g) / (number of successful goals in S)</div><p>Failed goals add their exposure to the numerator and nothing to the denominator, in the same way that energy per successful goal counts energy. TESG is undefined when no goal in S succeeds.</p></section>
    <section id="s-trap" class="panel"><h2>4. Adding up between samples</h2><p>Temperatures are samples, not a continuous curve. Between neighboring samples the integrand is taken as the average of its two ends times the time between them (the trapezoid rule). When two samples are more than ${C.max_gap_s} s apart, that interval is left out and reported as missing coverage, because a straight line across a long gap is a guess.</p></section>
    <section id="s-sig" class="panel"><h2>5. The thermal signature</h2><p>The curve of each goal is reduced to twelve entries: start, peak, rise, heating rate, time at or above 85 °C and 92 °C, exposure (TEG), cycling (TCG), largest swing, attempts, recovery fall and recovery exposure over the recovery window after the goal. The same twelve entries are used on every goal page and on <a href="#signatures">Signatures</a>. Each answers one question an engineer asks about a goal.</p></section>
    <section id="s-r" class="panel"><h2>6. Heat follows power (R)</h2><p>For a linear thermal system the area under the temperature rise over a window relates to the energy above idle:</p><div class="math">∫<sub>W</sub> ΔT dt = R · E<sub>W</sub> + ε<sub>W</sub></div><p>R was calibrated for the GPU zone against the GPU rail: ${V('rCalibration') ?? '—'} °C·s/J at about ${V('calPowerW') ?? '—'} W. Since a joule per second is a watt, the same number is the steady rise per watt. ε<sub>W</sub> collects a warm start, cooling that falls outside the window and heat from other sources. The <a href="#physics">Physics</a> page tests this on every execution.</p></section>
    <section id="s-tau" class="panel"><h2>7. How fast it cools</h2><p>After a load stops, the chip cools with a fast and a slow time scale (${V('tauFastLowS') ?? '—'} to ${V('tauFastHighS') ?? '—'} s and ${V('tauSlowLowS') ?? '—'} to ${V('tauSlowHighS') ?? '—'} s). If cooling were a single exponential towards T<sub>b</sub>, the wait needed to fall from T<sub>end</sub> to a start limit T<sub>s</sub> would be</p><div class="math">gap = τ · ln[ (T<sub>end</sub> − T<sub>b</sub>) / (T<sub>s</sub> − T<sub>b</sub>) ]</div><p>This is a prediction to test against recorded pauses, not a rule the benchmark relies on.</p></section>
    <section id="s-taylor" class="panel"><h2>8. Exposure and energy, to second order</h2><p>Write ΔT = T − T<sub>b</sub> and β = E<sub>a</sub>/(k T<sub>b</sub>²). Expanding AF around T<sub>b</sub> gives</p><div class="math">Φ<sub>W</sub> ≈ AF(T<sub>b</sub>) [ β ∫ ΔT dt + ½ (β² − 2β/T<sub>b</sub>) ∫ ΔT² dt ]</div><p>The first term depends only on the area under the rise, and so, through R, on the energy. The second grows with the square of the rise: two goals with the same area, and so about the same energy, can differ in exposure if one spends more of that area at higher temperatures. That is why the benchmark reports the curve and not only the energy.</p></section>
    <section id="s-limits" class="panel"><h2>9. What this does not claim</h2><p>The acceleration factor ranks exposure; it does not predict when a chip fails. R was measured at one power level. Exposure is computed at the reported sensors, not at every point of the die. One machine is measured in depth; the others check that the method carries over.</p></section></div></div>`;
  view().querySelectorAll('[data-j]').forEach(x => x.onclick = e => { e.preventDefault(); document.getElementById('s-' + x.dataset.j).scrollIntoView({ behavior: 'smooth' }); });
}

// ---------- Guide
function guideMap() {
  if (!SECTIONS) return '';
  const tag = { answers: 'answers a question', decides: 'examines a decision', verifies: 'verifies a measurement' };
  return `<section class="panel"><h2>Every page and what it is for</h2><p class="status">Generated from the same section list as the menus, so this map and the site cannot disagree.</p>` +
    SECTIONS.groups.map(g => `<h3>${esc(g.name)}</h3><table class="tbl"><tbody>${g.pages.map(p => `<tr><td class="left" style="width:240px"><a href="#${p.route}">${esc(p.title)}</a></td><td class="left">${esc(p.purpose)}</td><td class="left status" style="width:170px">${tag[p.kind] || ''}</td></tr>`).join('')}</tbody></table>`).join('') + '</section>';
}
async function guide() {
  await NAVP;
  view().innerHTML = head('Guide', 'How to read HotGoals', 'Every page, what it is for, and how to read the numbers.') + guideMap() +
    `<div class="grid2"><div class="panel"><h3>The goal is the unit</h3><p>A goal is one task given to one setup. It may take several attempts; its curve and its exposure include all of them. An attempt is internal; the goal is what a user asked for.</p></div>
    <div class="panel"><h3>Three units of exposure</h3><p><b>TEG per goal</b>: what a setup costs in exposure when you give it a task. <b>TEG per completed goal</b>: for each goal that finishes, right or wrong. <b>TESG</b>: for each goal whose result passed its check, charging every failure to the successes.</p></div>
    <div class="panel"><h3>Fair comparisons</h3><p>Two rows are compared only on the tasks both ran, each task counted once. Pause sessions carry heat from earlier goals, so compare pause policies over equal scheduled time on the Schedules page, not by peak alone.</p></div>
    <div class="panel"><h3>Which temperature</h3><p>Headline numbers use the hottest reported sensor, the package maximum. The GPU sensor reads several degrees lower at peaks and is used only where power and temperature must refer to the same block (Physics).</p></div>
    <div class="panel"><h3>Limits</h3><p>One machine in depth; one request at a time; R at one power level; room temperature not recorded; exposure and cycling are stress indicators; they do not estimate physical damage, failure or remaining lifetime.</p></div>
    <div class="panel"><h3>How to cite</h3><p>The paper describing HotGoals is under double-blind review; the full citation appears here after the review. Until then, please cite this site and its release version (footer).</p></div></div>`;
}

// ---------- Data
async function data() {
  const man = await json('data/manifest.json', true);
  const files = [['goals.json', 'one row per goal: setup, task, type, outcome, the ten signature entries, energy, coverage'], ['traces/g{id}.json', 'temperature (hottest sensor, GPU zone) and GPU power at 1 s for each goal, with attempt marks'], ['sessions.json', 'pause sessions: hours, goals, completed, successful, peak, session exposure'], ['physics.json', 'per execution: mean GPU power, mean GPU-zone rise, workflow, start'], ['paper_values.json', 'every headline value of the release'], ['tables/goals.csv', 'SQL table goals'], ['tables/attempts.csv', 'SQL table attempts'], ['tables/sessions.csv', 'SQL table sessions'], ['tables/physics.csv', 'SQL table physics'], ['lessons.json', 'the SQL lessons']];
  view().innerHTML = head('Data', 'Files and formats', 'The data behind this site in the form the site uses. Prompts, answers, tool payloads, paths, host names and author names are not included.') +
    table(['File', 'What it holds', 'Download'], files.map(([f, d]) => [{ h: `<code>${f}</code>`, v: f, left: true }, { h: esc(d), v: d, left: true }, f.includes('{') ? '—' : `<a href="data/${f}" download>download</a>`])) +
    `<h2>Provenance</h2><div class="panel"><p>Data version ${esc(S.meta.version)} · built ${esc(S.meta.built)} · ${esc(S.meta.machine)}</p>${man ? `<p>Release ${esc(man.release)}. File hashes are in <a href="data/manifest.json">manifest.json</a> and checked on the <a href="#verify">Verify</a> page.</p>` : ''}</div>`;
  sortable();
}

// ---------- router
// campaign pages sit above the earlier-study pages; the earlier pages stay reachable unchanged
const addTop = html => { const lead = view().querySelector('.lead') || view().querySelector('h1'); (lead || view()).insertAdjacentHTML(lead ? 'afterend' : 'afterbegin', html); };
const home = () => homePage(view(), N);   // earlierHome (characterization summary) stays on the study hub
// ---------- one page per concept (S16): both populations behind one selector; retired routes redirect
const go = h => location.replace('#' + h);
function popBar(concept, ch) {
  const html = `<div class="popbar" role="tablist" aria-label="Population"><span>Population</span>` +
    `<a role="tab" href="#${concept}" class="${ch ? '' : 'on'}" aria-selected="${!ch}">comparison campaign</a>` +
    `<a role="tab" href="#${concept}/characterisation" class="${ch ? 'on' : ''}" aria-selected="${ch}">characterization studies</a></div>`;
  view().insertAdjacentHTML('afterbegin', html);
}
const pop = (concept, campaignFn, charFn) => async a => {
  const ch = a === 'characterisation' || String(a || '').startsWith('characterisation/');
  const rest = ch ? String(a).split('/').slice(1).join('/') : a;
  await (ch ? charFn(rest) : campaignFn(rest));
  popBar(concept, ch);
};

// ---------- public words (the paper's): a last safety net over labels rendered from data keys
const PUBLIC = [[/\b(common|extended)\s+linear\b/g, '$1 single call'], [/·\s*linear\b/g, '· single call'], [/\(linear\)/g, '(single call)'],
  [/\bearlier studies\b/g, 'characterization studies'], [/\bEarlier studies\b/g, 'Characterization studies']];
function publicWords(root) {
  if (!root) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    let t = n.nodeValue; if (!/linear|arlier studies/.test(t)) continue;
    for (const [re, to] of PUBLIC) t = t.replace(re, to);
    if (t !== n.nodeValue) n.nodeValue = t;
  }
}
new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => publicWords(n.nodeType === 1 ? n : n.parentNode))))
  .observe(document.getElementById('view'), { childList: true, subtree: true });

// ---------- glossary (F3, F4, F6): the paper's terms, one sentence each
async function glossaryView() {
  const g = await fetch('assets/glossary.json').then(r => r.json());
  view().innerHTML = head('Methods', 'Glossary', 'The words this site uses, each with one meaning, the same as in the paper. Every number states its population, boundary and denominator in these terms.') +
    g.groups.map(grp => `<section class="panel"><h2>${esc(grp.name)}</h2><dl class="gloss">${grp.terms.map(t => `<dt id="t-${esc(t.id)}">${esc(t.term)}</dt><dd>${esc(t.def)}</dd>`).join('')}</dl></section>`).join('') +
    '';   // the banned word list stays in the tests, never on a public page
}

// ---------- navigation from the one section list (assets/sections.json): menus and guide cannot disagree.
// One menu open at a time; hover opens after a short intent delay and leaving closes after a grace delay, so moving
// the pointer into the menu never drops it; click, Enter and Escape work too.
let SECTIONS = null, menus = [];
const closeAll = except => menus.forEach(d => { if (d !== except) d.open = false; });
function wireMenus() {
  menus = [...document.querySelectorAll('.groups details')];
  menus.forEach(d => {
    let tIn = 0, tOut = 0;
    d.addEventListener('toggle', () => d.open && closeAll(d));
    d.addEventListener('mouseenter', () => { clearTimeout(tOut); tIn = setTimeout(() => { closeAll(d); d.open = true; }, 120); });
    d.addEventListener('mouseleave', () => { clearTimeout(tIn); tOut = setTimeout(() => { d.open = false; }, 450); });
  });
}
async function buildNav() {
  try { SECTIONS = await (await fetch('assets/sections.json')).json(); } catch (e) { wireMenus(); return; }
  const nav = document.querySelector('nav.groups');
  if (nav && SECTIONS?.groups) nav.innerHTML = SECTIONS.groups.map(g => `<details><summary>${esc(g.name)}</summary><div class="menu">${g.pages.map(p => `<a href="#${p.route}" title="${esc(p.purpose)}">${esc(p.title)}</a>`).join('')}</div></details>`).join('');
  wireMenus();
}
const NAVP = buildNav();
document.addEventListener('click', e => { if (!e.target.closest('.groups') || e.target.closest('.groups a')) closeAll(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeAll(); });
const q = document.getElementById('q');
if (q) q.addEventListener('keydown', e => { if (e.key !== 'Enter') return; const v = q.value.trim();
  location.hash = /^s\d+$/i.test(v) ? '#replay/session/' + v.slice(1) : /^\d+$/.test(v) ? '#goal/' + v : '#tasks'; });

// ---------- downloads behind every scientific result: each table gets its CSV, each chart its SVG (P0).
// Applied after every page render and again when a page redraws itself, so no table is left without its data.
function tableCsv(t) {
  const rows = [...t.querySelectorAll('tr')].map(tr => [...tr.children].map(c => (c.dataset.v ?? c.innerText).replace(/\s+/g, ' ').trim()));
  return rows.filter(r => r.length).map(r => r.map(x => /[",\n]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x).join(',')).join('\n');
}
function saveBlob(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
function addDownloads(root, route) {
  const slug = String(route || 'page').replace(/[^a-z0-9]+/gi, '_');
  root.querySelectorAll('table').forEach((t, i) => {
    if (t.dataset.dl || t.closest('.tg, .hg-rp') || t.querySelectorAll('tr').length < 2) return;
    t.dataset.dl = 1;
    const box = t.closest('.scroll') || t;
    if (box.previousElementSibling?.classList?.contains('dlrow') || box.parentElement?.querySelector(':scope > .controls button')?.innerText.match(/csv/i)) return;
    const b = document.createElement('div'); b.className = 'dlrow';
    b.innerHTML = '<button class="dl" type="button" title="Download this table as CSV">CSV</button>';
    b.querySelector('button').onclick = () => saveBlob(`hotgoals_${slug}_table${i + 1}.csv`, tableCsv(t), 'text/csv');
    box.insertAdjacentElement('afterend', b);
  });
  root.querySelectorAll('svg.hg-svg, .panel > svg').forEach((g, i) => {
    if (g.dataset.dl || g.closest('.tg') || g.getBoundingClientRect().height < 60) return;
    g.dataset.dl = 1;
    const b = document.createElement('div'); b.className = 'dlrow';
    b.innerHTML = '<button class="dl" type="button" title="Download this chart as SVG">SVG</button>';
    b.querySelector('button').onclick = () => saveBlob(`hotgoals_${slug}_chart${i + 1}.svg`, new XMLSerializer().serializeToString(g), 'image/svg+xml');
    g.insertAdjacentElement('afterend', b);
  });
}
new MutationObserver(() => { clearTimeout(window.__dlT); window.__dlT = setTimeout(() => addDownloads(view(), (location.hash.slice(1).split('/')[0]) || 'home'), 300); }).observe(document.getElementById('view'), { childList: true, subtree: true });

// baselines of the released machines, from the campaign manifest (the frozen values); never a constant typed here
let MANB = null;
import('./kit.js').then(async k => { await k.loadCampaign(); MANB = k.C.man?.baselines_c || null; const v = document.getElementById('relid'); if (v && k.C.man?.release) v.textContent = k.C.man.release; });
function BASELINES() {
  const b = MANB || {}, gb = Object.entries(b).filter(([k]) => /GB10/.test(k));
  return gb.length ? gb.map(([k, v]) => `${v} °C ${k.replace(/^.*GB10\s*/, '').replace('old firmware', 'before the firmware update').replace('new firmware', 'after it')}`).join(', ') : '49.8 °C before the firmware update, 43.6 °C after it';
}
// the characterization dataset on this site is the first export; say so wherever it is shown
const FIRST_ONLY = new Set(['physics']);   // still read from the first export's session and physics files
const CHAR_ROUTES = new Set(['study', 'heatmap', 'schedules', 'retries', 'physics', 'task', 'tasks', 'esignatures', 'levers', 'goalthermal']);
function charBanner(p, arg) {
  const final = S.consts?.export === 'final';
  const ch = final ? FIRST_ONLY.has(p) : (CHAR_ROUTES.has(p) || String(arg || '').includes('characterisation') || (p === 'goal' && /^\d+$/.test(String(arg)) && S.byId?.has(+arg)));
  if (!ch || view().querySelector('.char-banner')) return;
  if (final) { view().insertAdjacentHTML('afterbegin', `<div class="note char-banner"><b>Session rates and physics from the first export.</b> The goals on this site are on the final method (HeatSpan 1.2.1, firmware baselines, 85 and 92 °C); the session rate and physics tables on this page still come from the first export and are replaced in the next release. Cite the paper's values for them.</div>`); return; }
  view().insertAdjacentHTML('afterbegin', `<div class="note char-banner"><b>Characterization dataset, first export.</b> These values were computed before the final method: idle baseline ${esc(String(S.consts?.baseline_c ?? '—'))} °C, thresholds ${esc((S.consts?.thresholds_c || []).join(' and '))} °C and a ten entry signature. The paper reports the characterization studies on HeatSpan 1.2.1 with the firmware baselines (${BASELINES()}), thresholds 85 and 92 °C and twelve entries. The re-export on the final method replaces these pages; until then, cite the paper's values, not these.</div>`);
}

// mobile menu: one button opens the same five groups; any navigation closes it
(() => { const b = document.getElementById('navbtn'); if (!b) return;
  b.onclick = () => { const o = document.body.classList.toggle('navopen'); b.setAttribute('aria-expanded', o); b.setAttribute('aria-label', o ? 'Close the menu' : 'Open the menu'); };
  window.addEventListener('hashchange', () => { document.body.classList.remove('navopen'); b.setAttribute('aria-expanded', false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') document.body.classList.remove('navopen'); }); })();

const ROUTES = { home, tasks: tasksView, task: tasksView, catalog: async a => (await import('./catalog.js')).catalogView(view(), a, { head, table, cards, sortable }), scale: async () => (await import('./scale.js')).scaleView(view(), { head, table, cards, sortable }), workload: async a => (await import('./catalog.js')).workloadView(view(), a, { head, table, cards, sortable }), leaderboard: async a => { const ch = a === 'characterisation' || a === 'earlier'; await cLeaderboard(ch ? 'earlier' : a, leaderboard); popBar('leaderboard', ch); }, row: a => rowView(decodeURIComponent(a)),
  compare: pop('compare', cCompare, compare), levers: a => go('compare/characterisation' + (a ? '/' + a : '')),
  goals: pop('goals', a => cGoals(a, '#goals/characterisation'), goals), egoals: () => go('goals/characterisation'), goal: async a => { if (!(await cGoal(a))) await goal(a); },
  signatures: pop('signatures', cSignatures, signatures), esignatures: a => go('signatures/characterisation' + (a ? '/' + a : '')), glossary: glossaryView, study: async () => { studyHub(); const el = document.createElement('section'); el.innerHTML = '<h2>Findings from the characterization dataset</h2>'; const box = document.createElement('div'); el.append(box); view().append(el); await earlierHome(box); }, retries, heatmap, schedules, physics,
  goalthermal: goalThermal, trace: traceView, replay: replayView, observe, decide, pareto, boundaries: a => (a && /^schedules(\/|$)/.test(a) ? boundaries(a.slice(10)) : accountsPage(a)), plan, analysis: () => go('data'), machines: machinesView,
  machine: () => ROUTES.readings(), readings: async () => { machine(); const e = view().querySelector('.eyebrow'), h = view().querySelector('h1'), l = view().querySelector('.lead');
    if (e) e.textContent = 'Readings'; if (h) h.textContent = 'Sensors, baselines and machines'; if (l) l.textContent = 'Which temperature every number uses, the baseline of each machine and firmware state, and the three machines the method runs on. The desktop GB10 is measured in depth; its thermal card follows the machine list.';
    view().querySelectorAll('.note').forEach(n => { if (/More machines/.test(n.textContent)) n.remove(); });
    addTop(await readingsTop()); },
  trust: async () => { trust(); addTop(await trustTop()); },
  verify: async () => { await runVerification(view(), { head, table, cards, sortable }); addTop(await verifyTop()); addTop(await verificationTop()); },
  sessions: sessionsPage, sets: setsPage, firmware: firmwarePage, walkthroughs,
  profiles, objectives, contribute: contributeV2, community, explain, reproduce, run: runLocal,
  learn: async () => { await learnView(view(), { head, table, sortable }); const e = view().querySelector('.eyebrow'), h = view().querySelector('h1'); if (e) e.textContent = 'Query the data'; if (h && /learn/i.test(h.textContent)) h.textContent = 'Query the released data with SQL'; }, science: async () => { await science(); const cat = await categoriesPanel(); if (cat) view().querySelector('.lessons')?.insertAdjacentHTML('beforebegin', cat); view().insertAdjacentHTML('beforeend', sessionChecks()); }, guide, data: async () => { await data(); addTop(await dataTop()); addTop(await datasetCard()); } };
const NAV_OF = { row: 'leaderboard', goal: 'goals', task: 'tasks', workload: 'catalog', levers: 'compare', machine: 'readings' };
// route tokens: a slow earlier page must never leave its content or its errors on the current route
let routeSeq = 0, routeDone = 0;
async function route() {
  const my = ++routeSeq;
  const [p, ...rest] = (location.hash.slice(1) || 'home').split('/');
  const arg = rest.join('/');
  const full = location.hash.slice(1) || 'home';
  document.querySelectorAll('nav a').forEach(a => a.toggleAttribute('aria-current', a.hash === '#' + full || (!document.querySelector(`nav a[href="#${CSS.escape(full)}"]`) && a.hash === '#' + (NAV_OF[p] || p))));
  document.body.dataset.route = ROUTES[p] ? p : 'home';
  // a page that reads large files (a replay, a trace) says so after a short wait instead of looking frozen
  const slow = setTimeout(() => { if (my === routeSeq && routeDone !== my) { const v = view(); if (v && !v.querySelector('.hg-loading')) v.insertAdjacentHTML('afterbegin', '<p class="status hg-loading" role="status">Loading. Pages with large recordings take a few seconds…</p>'); } }, 600);
  try { await (ROUTES[p] || home)(arg); } catch (e) { if (my !== routeSeq) return; console.error(e); view().innerHTML = head('Error', 'Something went wrong', esc(e.message)); }
  if (my !== routeSeq) { if (routeDone === routeSeq) route(); return; }   // stale: redraw the current route if it already finished
  routeDone = my;
  clearTimeout(slow); view().querySelectorAll('.hg-loading').forEach(x => x.remove());
  // any table not already in a scrolling box gets one, so a wide table never widens the page
  view().querySelectorAll('table').forEach(t => { if (t.closest('.scroll,.scroll-x,.hg-svg')) return; const w = document.createElement('div'); w.className = 'scroll-x'; t.before(w); w.appendChild(t); });
  addDownloads(view(), p);
  tray();
  charBanner(p, arg);
  if (p === 'row' && arg) { const h = view().querySelector('h1'); if (h && !view().querySelector('[data-pin]')) { h.insertAdjacentHTML('afterend', `<p>${pinButton(decodeURIComponent(arg))} <span class="status">pin two configurations to compare them from any page</span></p>`); wirePins(view()); } }
  reveal(view()); scrollTo({ top: 0 });
}
function themeButton() { $('theme').textContent = document.documentElement.classList.contains('light') ? '☀ Dawn' : '☾ Night'; }
$('theme').onclick = () => { const l = document.documentElement.classList.toggle('light'); try { localStorage.theme = l ? 'light' : 'dark'; } catch (e) { } themeButton();
  // embedded thermal pages (same origin) follow at once, without a reload
  document.querySelectorAll('iframe').forEach(f => { try { const d = f.contentDocument; if (d?.documentElement) { d.documentElement.classList.toggle('light', l); const b = d.querySelector('.th-theme'); if (b) b.textContent = l ? '\u2600 Dawn' : '\u263e Night'; } } catch (e) { } }); };
themeButton();
function machineSelect() {
  const ids = Object.keys(S.machines); if (ids.length < 2) return;
  const sel = document.createElement('select'); sel.id = 'machine'; sel.setAttribute('aria-label', 'Machine');
  sel.innerHTML = `<option value="all">All machines</option>` + ids.map(k => `<option value="${esc(k)}">${esc(S.machines[k])}</option>`).join('');
  sel.onchange = () => { setMachine(sel.value); route(); };
  $('theme').before(sel);
}
initTips();
import('./kit.js').then(async k => { const r = await k.getJSON(k.D + 'readings.json'); const ms = r?.machines || [];
  const nav = document.getElementById('navmachines'); if (nav) nav.outerHTML = ms.map(m => `<a href="#machines/${k.esc(m.key)}">${k.esc(m.name)}</a>`).join('\n');
  const ft = document.getElementById('footmachines'); if (ft && ms.length) ft.textContent = 'machines: ' + ms.map(m => m.name + (m.depth ? ' (in depth)' : '')).join(', ');
  if (location.hash.startsWith('#machines')) route(); });
loadCore().then(async () => { machineSelect(); const sv = await json('data/suite/version.json', true); if (sv) $('ver').textContent += ` · suite ${sv.suite} (${sv.fingerprint})`; const man = await json('data/manifest.json', true); if (man?.release) $('ver').textContent = man.release; addEventListener('hashchange', route); route(); })
  .catch(e => { view().innerHTML = `<h1>Could not load the data</h1><p>${esc(e.message)}. If you opened the file directly, serve the folder instead: <code>python -m http.server</code> in <code>site/</code>.</p>`; });
