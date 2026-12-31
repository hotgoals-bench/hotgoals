// Engineering, methods, resources and learn pages (phase 3): profiles (F8), explore by objective (F10), contribute (F7),
// verification levels and flowchart, dataset card, session checks, guided tours and explainers (F11).
// Every number is read from the released files; nothing thermal is recomputed here.
import { C, D, loadCampaign, getJSON, getGz, esc, f, median, rowId, download } from './kit.js';

const $ = id => document.getElementById(id);
const head = (eye, title, lead) => `<div class="eyebrow">${esc(eye)}</div><h1>${title}</h1>${lead ? `<p class="lead">${lead}</p>` : ''}`;
const pub = s => String(s || '').replace('linear', 'single call');
const inScope = g => g.in_b == null || !!g.in_b;
const camp = () => C.goals.filter(g => (g.population ?? 'campaign') === 'campaign');

// ---------- a small flowchart: rows of boxes, arrows top to bottom and left to right inside a row
export function flow(rows, { w = 900, boxH = 46, gapY = 30, label = 'flowchart' } = {}) {
  let o = '', y = 6;
  const centers = [];
  rows.forEach((row, ri) => {
    const n = row.length, bw = Math.min(230, (w - 20 * (n + 1)) / n), total = n * bw + (n - 1) * 20, x0 = (w - total) / 2;
    const cs = [];
    row.forEach((b, i) => {
      const x = x0 + i * (bw + 20), kind = b.kind || 'step';
      const fill = { step: 'var(--surface,#12203a)', check: 'color-mix(in srgb,var(--cool,#34d3e0) 16%,var(--surface,#12203a))', out: 'color-mix(in srgb,var(--good,#3fbf7f) 18%,var(--surface,#12203a))', stop: 'color-mix(in srgb,var(--bad,#e5534b) 16%,var(--surface,#12203a))' }[kind];
      o += `<g><rect x="${x}" y="${y}" width="${bw}" height="${boxH}" rx="${kind === 'check' ? 18 : 6}" fill="${fill}" stroke="var(--line2,#3a4a6a)"/>`;
      o += `<text x="${x + bw / 2}" y="${y + (b.sub ? 19 : 28)}" text-anchor="middle" font-size="13" font-weight="600" fill="currentColor">${esc(b.t)}</text>`;
      if (b.sub) o += `<text x="${x + bw / 2}" y="${y + 35}" text-anchor="middle" font-size="10.5" fill="var(--ink3,#8a97ad)">${esc(b.sub)}</text>`;
      o += '</g>';
      if (i > 0 && b.from) o += `<line x1="${x - 20}" y1="${y + boxH / 2}" x2="${x - 3}" y2="${y + boxH / 2}" stroke="currentColor" stroke-opacity=".5" marker-end="url(#ah)"/>`;
      cs.push([x + bw / 2, y, y + boxH]);
    });
    if (ri > 0) { const p = centers[ri - 1], top = cs.length === 1 ? cs : cs; for (const c of top) { const s = p.length === 1 ? p[0] : p[Math.min(p.length - 1, cs.indexOf(c))]; o += `<path d="M${s[0]} ${s[2]} C ${s[0]} ${s[2] + gapY / 2}, ${c[0]} ${c[1] - gapY / 2}, ${c[0]} ${c[1] - 3}" fill="none" stroke="currentColor" stroke-opacity=".5" marker-end="url(#ah)"/>`; } }
    centers.push(cs);
    y += boxH + gapY;
  });
  return `<svg class="hg-svg flow" viewBox="0 0 ${w} ${y - gapY + 10}" role="img" aria-label="${esc(label)}"><defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="currentColor" fill-opacity=".6"/></marker></defs>${o}</svg>`;
}

const hist = (vals, bins, unit, color = 'var(--heat,#f2a93b)') => {
  const v = vals.filter(Number.isFinite); if (!v.length) return '<p class="status">No values in this release.</p>';
  const lo = Math.min(...v), hi = Math.max(...v), n = bins, w = (hi - lo) / n || 1, c = Array(n).fill(0);
  v.forEach(x => c[Math.min(n - 1, Math.floor((x - lo) / w))]++);
  const W = 420, H = 140, m = Math.max(...c), bw = W / n;
  return `<svg class="hg-svg" viewBox="0 0 ${W} ${H + 24}" role="img" aria-label="distribution">${c.map((k, i) => `<rect x="${i * bw + 1}" y="${H - H * k / m}" width="${bw - 2}" height="${H * k / m}" fill="${color}" fill-opacity=".75"><title>${f(lo + i * w, 1)} to ${f(lo + (i + 1) * w, 1)} ${unit}: ${k} goals</title></rect>`).join('')}
    <text x="0" y="${H + 16}" font-size="11" fill="currentColor">${f(lo, 1)} ${esc(unit)}</text><text x="${W}" y="${H + 16}" font-size="11" text-anchor="end" fill="currentColor">${f(hi, 1)} ${esc(unit)}</text></svg><p class="status">${v.length} goals, median ${f(median(v), 1)} ${esc(unit)}</p>`;
};

// ---------- F8 Workload and thermal profiles
export async function profiles() {
  await loadCampaign();
  const gs = camp().filter(g => !(g.coverage != null && g.coverage < 0.9));
  const pr = (m, a, b) => { const A = gs.filter(g => g.model === m && g.precision === a && inScope(g)), B = gs.filter(g => g.model === m && g.precision === b && inScope(g)); return [A, B]; };
  const qs = [...new Set(gs.map(g => g.model))].map(m => [m, [...new Set(gs.filter(g => g.model === m).map(g => g.precision))]]).filter(([, p]) => p.length > 1);
  $('view').innerHTML = head('Engineering', 'Workload and thermal profiles', 'What the released measurements already show about how AI work loads a desktop accelerator thermally, and what they could support later. Demonstrated results and future directions are kept apart on this page.') +
    `<section class="panel"><h2>Demonstrated in this release</h2><p>Each panel is drawn from the comparison campaign goals with coverage of at least 90 %.</p>
      <div class="grid2"><div><h3>Peak temperature per goal</h3>${hist(gs.map(g => g.peak), 24, '°C')}</div>
      <div><h3>Time at or above 85 °C per goal</h3>${hist(gs.map(g => g.t85), 24, 's')}</div>
      <div><h3>Exposure per goal (TEG)</h3>${hist(gs.map(g => g.teg), 24, 'eq. s', 'var(--accent2,#ff7a3d)')}</div>
      <div><h3>Cycling per goal (TCG)</h3>${hist(gs.map(g => g.tcg), 24, 'eq. cycles', 'var(--copper,#c98a4b)')}</div></div>
      ${qs.length ? `<h3>Matched precision comparison</h3><table class="tbl"><thead><tr><th class="left">Model</th><th class="left">Precision</th><th>Goals in scope</th><th>Median peak °C</th><th>Median TEG eq. s</th><th>Median TCG</th><th>Median energy kJ</th></tr></thead><tbody>${qs.flatMap(([m, ps]) => ps.map(p => { const A = gs.filter(g => g.model === m && g.precision === p && inScope(g)); return `<tr><td class="left">${esc(m)}</td><td class="left">${esc(p)}</td><td>${A.length}</td><td>${f(median(A.map(g => g.peak)), 1)}</td><td>${f(median(A.map(g => g.teg)), 1)}</td><td>${f(median(A.map(g => g.tcg)), 2)}</td><td>${f(median(A.map(g => g.energy_j)) / 1000, 2)}</td></tr>`; })).join('')}</tbody></table><p class="status">Medians over all suites of the comparison campaign; the matched comparison of costs per successful goal is on <a href="#compare">Compare</a>.</p>` : ''}
      <p>Also demonstrated: <a href="#replay">continuous session profiles</a> with every goal, pause and model call in order; <a href="#boundaries">rainflow cycles and their boundaries</a>; <a href="#readings">sensor and power domain histories</a>; <a href="#tasks">reproducible workload descriptions</a>.</p></section>
    <section class="panel future"><h2>Future directions <span class="tag">not demonstrated</span></h2>
      <div class="grid3"><div><h3>Device use conditions</h3><p>Profiles of how AI work loads the device over a long session, as input for use condition definitions.</p></div>
      <div><h3>Physical design research</h3><p>How logical sensor zones interact, when the hottest zone changes, and how sensors differ. Logical zones are not die locations.</p></div>
      <div><h3>Silicon validation scenarios</h3><p>Sustained generation, prefill heavy, decode heavy, short requests, agentic tools, retries, pause schedules, long sessions, precision, recovery after a protection event.</p></div></div></section>
    <section class="panel"><h2>Never claimed</h2><ul class="cols2"><li>die hotspots from logical sensor zones</li><li>layout weaknesses</li><li>junction temperature without calibration</li><li>remaining life</li><li>failure probability</li><li>qualification of a part or product</li><li>safety of a workload that was not tested</li></ul></section>`;
}

// ---------- F10 Explore by engineering objective
const OBJ = [
  ['sustained', 'Sustained high temperature', 'Longest time at or above 85 °C', g => g.t85, 's', 0],
  ['excursion', 'Large excursions', 'Largest single swing', g => g.swing, '°C', 1],
  ['heating', 'Rapid heating', 'Fastest heating rate', g => g.rate, '°C/s', 2],
  ['recovery', 'Long recovery', 'Largest exposure in the recovery window', g => g.rexp, 'eq. s', 1],
];
export async function objectives(arg) {
  await loadCampaign();
  const gs = camp().filter(g => !(g.coverage != null && g.coverage < 0.9));
  const sel = arg === 'similar' || OBJ.find(o => o[0] === arg) ? arg : 'sustained';
  const link = g => `<a href="#goal/${g.id}">goal ${g.id}</a>`;
  const row = (g, v, d, u) => `<tr><td class="left">${link(g)}</td><td class="left"><a href="#tasks/${encodeURIComponent(g.task)}">${esc(g.task)}</a></td><td class="left">${esc(g.model)} ${esc(g.precision)} · ${esc(pub(g.suite))}</td><td>${f(v, d)} ${esc(u)}</td><td>${f(g.start, 1)} °C</td><td class="left"><a href="#replay/goal/${g.session}/${g.id}">replay</a> · <a href="#trace/${g.session}/${g.id}">trace</a></td></tr>`;
  let body;
  if (sel === 'similar') {
    const xs = gs.filter(g => Number.isFinite(g.energy_j) && g.energy_j >= 100 && Number.isFinite(g.teg) && g.teg >= 5).sort((a, b) => a.energy_j - b.energy_j), pairs = [];
    for (let i = 0; i < xs.length; i++) for (let j = i + 1; j < xs.length && xs[j].energy_j <= xs[i].energy_j * 1.05; j++) { const r = Math.max(xs[i].teg, xs[j].teg) / Math.min(xs[i].teg, xs[j].teg); pairs.push([r, xs[i], xs[j]]); }
    pairs.sort((a, b) => b[0] - a[0]);
    const used = new Set(), top = [];
    for (const p of pairs) { if (used.has(p[1].id) || used.has(p[2].id)) continue; used.add(p[1].id); used.add(p[2].id); top.push(p); if (top.length === 10) break; }
    body = `<table class="tbl"><thead><tr><th class="left">Pair</th><th>Energy kJ</th><th>TEG eq. s</th><th>Ratio</th><th class="left">Open</th></tr></thead><tbody>${top.map(([r, a, b]) => `<tr><td class="left">${link(a)} and ${link(b)}</td><td>${f(a.energy_j / 1000, 2)} · ${f(b.energy_j / 1000, 2)}</td><td>${f(a.teg, 1)} · ${f(b.teg, 1)}</td><td>${f(r, 1)}×</td><td class="left"><a href="#signatures/${a.id},${b.id}">signatures side by side</a></td></tr>`).join('')}</tbody></table><p class="status">Pairs of goals whose energy differs by at most 5 %, among goals with at least 0.1 kJ and 5 eq. s of exposure, ranked by how much their exposure differs; each goal appears once.</p>`;
  } else {
    const [, , what, fn, u, d] = OBJ.find(o => o[0] === sel);
    const top = gs.filter(g => Number.isFinite(fn(g))).sort((a, b) => fn(b) - fn(a)).slice(0, 15);
    body = `<table class="tbl"><thead><tr><th class="left">Goal</th><th class="left">Task</th><th class="left">Configuration</th><th>${esc(what)}</th><th>Start</th><th class="left">Open</th></tr></thead><tbody>${top.map(g => row(g, fn(g), d, u)).join('')}</tbody></table><p class="status">The 15 campaign goals ranked by ${esc(what.toLowerCase())}; each row links its task, goal page, replay and trace, with the start temperature as the condition it began from.</p>`;
  }
  $('view').innerHTML = head('Engineering', 'Explore by engineering objective', 'Start from a thermal behaviour and find the goals that show it most strongly. Every result links its task, configuration, trace and conditions.') +
    `<div class="pills">${[...OBJ.map(o => [o[0], o[1]]), ['similar', 'Similar energy, different heat']].map(([k, l]) => `<a class="pill${k === sel ? ' on' : ''}" href="#objectives/${k}">${esc(l)}</a>`).join('')}</div><section class="panel">${body}</section>`;
}

// ---------- F7 Contribute
const SECTIONS = [
  ['identity', 'submitter label, submission id, date, track'],
  ['ai_configuration', 'model, precision, serving engine, workflow (single call or agentic), settings'],
  ['workload', 'suite and version, tasks, rounds, seeded order'],
  ['environment', 'machine, processor, memory, firmware, cooling, room conditions'],
  ['measurement', 'sensors, sampling rate, idle baseline and how it was measured, method version and parameter hash'],
  ['outcomes', 'per goal verdict with its source and the verifier version'],
  ['accounting', 'goal windows, model runs, pauses, excluded goals with reasons'],
  ['results', 'per goal TEG, TCG, energy and the costs per successful goal'],
  ['integrity', 'sha256 of every file in the bundle'],
  ['repetition', 'number of rounds and how they agree'],
];
export const TRACKS = [['Reference', 'the published suite, protocol and settings on new hardware or models; can enter the leaderboard after a rerun'], ['Open', 'the published protocol with your own settings; listed beside the leaderboard, never ranked with it'], ['Exploratory', 'new workloads or measurements; shown as studies, with their own definitions']];

function exampleBundle() {
  const g = camp().find(x => x.verified && inScope(x)) || camp()[0] || {};
  const man = C.man || {};
  return {
    identity: { submitter: 'example', submission_id: 'example-0001', date: new Date().toISOString().slice(0, 10), track: 'Reference', note: 'built from one released goal to show the format' },
    ai_configuration: { model: g.model, precision: g.precision, engine: g.engine, workflow: g.wf },
    workload: { suite: pub(g.suite), task: g.task, rounds: [g.round] },
    environment: { machine: 'desktop accelerator (as released)', firmware: 'as released', cooling: 'stock' },
    measurement: { sensor: 'hottest package zone', sampling_s: 1, idle_baseline_c: g.baseline_c, method: 'HeatSpan ' + (man.heatspan_version || ''), parameter_hash: man.heatspan_param_hash || '' },
    outcomes: [{ goal: g.id, verdict: g.resolved_verdict ?? (g.verified ? 'correct' : null), source: g.verdict_source ?? 'assessed' }],
    accounting: { boundary: 'goal windows', excluded: [] },
    results: [{ goal: g.id, teg: g.teg, tcg: g.tcg, energy_j: g.energy_j }],
    integrity: { files: {} },
    repetition: { rounds: 1 },
  };
}
export function validateBundle(b) {
  const out = [];
  if (!b || typeof b !== 'object') return ['not a JSON object'];
  for (const [k] of SECTIONS) if (!(k in b)) out.push(`missing section: ${k}`);
  const t = b.identity?.track; if (t && !TRACKS.some(([n]) => n === t)) out.push(`identity.track must be one of ${TRACKS.map(x => x[0]).join(', ')}`);
  if (b.measurement && !b.measurement.parameter_hash) out.push('measurement.parameter_hash is empty');
  if (Array.isArray(b.outcomes)) b.outcomes.forEach((o, i) => { if (o.verdict != null && !o.source) out.push(`outcomes[${i}]: a verdict needs its source`); });
  if (Array.isArray(b.results) && Array.isArray(b.outcomes)) { const ids = new Set(b.outcomes.map(o => o.goal)); b.results.forEach((r, i) => { if (!ids.has(r.goal)) out.push(`results[${i}]: goal ${r.goal} has no outcome`); }); }
  return out;
}
export async function contribute() {
  await loadCampaign();
  $('view').innerHTML = head('Resources', 'Contribute', 'Add a model, a machine or a workload. A submission is a pull request on the dataset with a manifest and an evidence bundle. It is listed as <b>submitted, not reproduced</b> until a maintainer reruns the validation.') +
    `<div class="note">Intake opens after the review period. For now the protocol, one example bundle and the validator are published so a bundle can be prepared and checked locally.</div>
    <section class="panel"><h2>Three tracks</h2><div class="grid3">${TRACKS.map(([n, d]) => `<div class="card"><b>${n}</b><small>${esc(d)}</small></div>`).join('')}</div></section>
    <section class="panel"><h2>How a submission moves</h2>${flow([[{ t: 'Prepare the bundle', sub: 'manifest and evidence' }, { t: 'Validate locally', sub: 'validator, no errors', kind: 'check', from: true }], [{ t: 'Pull request', sub: 'on the dataset' }], [{ t: 'Listed', sub: 'submitted, not reproduced' }], [{ t: 'Maintainer rerun', sub: 'same protocol', kind: 'check' }], [{ t: 'Reproduced', sub: 'enters its track', kind: 'out' }, { t: 'Not reproduced', sub: 'stays listed, with the reason', kind: 'stop' }]], { label: 'submission flowchart' })}</section>
    <section class="panel"><h2>Mandatory evidence</h2><table class="tbl"><thead><tr><th class="left">Section</th><th class="left">Contents</th></tr></thead><tbody>${SECTIONS.map(([k, d]) => `<tr><td class="left"><code>${k}</code></td><td class="left">${esc(d)}</td></tr>`).join('')}</tbody></table></section>
    <section class="panel"><h2>Example bundle and validator</h2><p>The example is built in your browser from one released goal, so its values are real measurements of this release.</p>
      <p><button class="primary" id="exb">Download the example bundle</button></p>
      <p>Check a bundle here, or run <code>python3 scripts/validate_submission.py bundle.json</code>.</p>
      <textarea id="vb" rows="8" spellcheck="false" placeholder="paste a bundle (JSON)"></textarea>
      <p><button id="vgo">Validate</button> <span id="vout" class="status"></span></p></section>`;
  $('exb').onclick = () => { const blob = new Blob([JSON.stringify(exampleBundle(), null, 2)], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'hotgoals_example_bundle.json'; a.click(); };
  $('vgo').onclick = () => { let b; try { b = JSON.parse($('vb').value); } catch (e) { $('vout').textContent = 'not valid JSON: ' + e.message; return; } const errs = validateBundle(b); $('vout').innerHTML = errs.length ? errs.map(esc).join('<br>') : '<b>valid</b>: every mandatory section is present'; };
}

// ---------- Verification: three levels, gates, flowchart, where reproducibility ends
export async function verificationTop() {
  await loadCampaign();
  const man = C.man || {}, gates = man.gates || null;
  const G = [['G1', 'identity', 'machine, session, goal and population ids'], ['G2', 'outcomes', 'eligibility and resolved verdicts'], ['G3', 'measurements', 'every per goal value against the reference'], ['G4', 'aggregation', 'numerators, denominators, every leaderboard cell, paper keys'], ['G5', 'replay', 'replay endpoints equal the published values'], ['G6', 'integrity', 'every file matches the manifest'], ['G7', 'publication', 'anonymity, links, accessibility, clean build']];
  const st = k => gates && gates[k] ? esc(gates[k]) : (k === 'G7' ? 'run on the published repository before the tag' : 'checked before release');
  return `<section class="panel"><h2>Three levels of verification</h2><div class="grid3">
      <div class="card"><b>Integrity</b><small>Every released file matches its sha256 in the manifest. Runs in your browser on this page.</small></div>
      <div class="card"><b>Recalculation</b><small>Every aggregate is recalculated from the goal records: <code>python3 scripts/recompute_cell.py</code>, or Verify this number on any leaderboard cell.</small></div>
      <div class="card"><b>Recomputation</b><small>Thermal values are recomputed from the released traces and windows with HeatSpan ${esc(man.heatspan_version || '')} and compared within 1e-9.</small></div></div>
      ${flow([[{ t: 'Snapshot store', sub: 'read only' }], [{ t: 'Export', sub: 'goals, traces, windows' }], [{ t: 'HeatSpan', sub: 'parameter hash fixed' }, { t: 'Verdict rule', sub: 'reviewed, then assessed' }], [{ t: 'Gates G1 to G6', sub: 'tolerance 1e-9', kind: 'check' }], [{ t: 'Release files', sub: 'with manifest', kind: 'out' }, { t: 'Nothing written', sub: 'any gate fails', kind: 'stop' }]], { label: 'verification flowchart' })}
      <h3>Gates</h3><table class="tbl"><thead><tr><th class="left">Gate</th><th class="left">Checks</th><th class="left">Status</th></tr></thead><tbody>${G.map(([k, n, d]) => `<tr><td class="left"><b>${k}</b> ${n}</td><td class="left">${d}</td><td class="left">${st(k)}</td></tr>`).join('')}</tbody></table>
      <h3>Where reproducibility ends</h3><p>Prompts, answers, tool payloads, the measurement store and the 20 Hz acquisition are not released. Verdicts are reproducible from the released resolved verdict table and the verifier version only. An anonymised export of the source rows behind each verdict is planned for the dataset release.</p></section>`;
}

// ---------- Dataset card
export async function datasetCard() {
  await loadCampaign();
  const man = C.man || {}, gs = C.goals, scoped = C.goals.some(g => g.in_b != null), ranked = gs.filter(g => (g.population ?? 'campaign') === 'campaign' && inScope(g)), outs = gs.filter(g => (g.population ?? 'campaign') === 'campaign' && !inScope(g)), ill = gs.filter(g => g.population === 'figure');
  return `<section class="panel"><h2>Populations and versions</h2><div class="grid3">
      <div class="card"><b>${scoped ? ranked.length : '—'}</b><small>ranked: comparison campaign goals in scope; these enter the leaderboard</small></div>
      <div class="card"><b>${scoped ? outs.length : '—'}</b><small>outside the scope: released with their measurements, never ranked</small></div>
      <div class="card"><b>${ill.length}</b><small>illustrative: characterisation goals used in figures</small></div></div>
      <p>The characterisation studies are released as their own population. Goals that never started (no model run) are a named category there, without a count.</p>
      <table class="tbl"><tbody><tr><td class="left">Release</td><td class="left">${esc(man.release || '—')}</td></tr><tr><td class="left">Method</td><td class="left">HeatSpan ${esc(man.heatspan_version || '—')}, parameters ${esc(String(man.heatspan_param_hash || '—').slice(0, 12))}</td></tr><tr><td class="left">Dataset</td><td class="left">${esc(man.dataset || '—')}, exported ${esc(man.export_date || '—')}</td></tr><tr><td class="left">Verification</td><td class="left">${man.draft ? 'local draft' : 'every release check passed'}</td></tr></tbody></table></section>`;
}

// ---------- Methods: session checks
export function sessionChecks() {
  return `<section class="panel"><h2>Session checks</h2><p>Each session page lists checks on the recording. Some report events that do not change any goal's numbers; they are explained here once.</p>
    <table class="tbl"><thead><tr><th class="left">Check</th><th class="left">What it measures</th><th class="left">Effect on the numbers</th></tr></thead><tbody>
    <tr><td class="left">Recorder gaps</td><td class="left">largest gap of the session recorder between model runs, at the hand over to the run sampler; usually under 1 s, a few sessions longer</td><td class="left">none: sampling inside each run covers the run, and coverage clips any gap that falls in a goal window</td></tr>
    <tr><td class="left">Cooldown reached</td><td class="left">whether the pre session cooldown reached its band; a timeout reads "timed out after 1500 s"</td><td class="left">none on accounting: every goal's start temperature is measured and is part of its signature</td></tr>
    <tr><td class="left">External GPU activity</td><td class="left">GPU processes outside the harness's own processes; a separate local model server process triggers it</td><td class="left">none</td></tr>
    <tr><td class="left">Run slots</td><td class="left">run slots without exactly one model run row; written as a warning</td><td class="left">none on goal accounting</td></tr></tbody></table></section>`;
}

// ---------- F11 Learn: explainers on real traces and guided tours
export async function explain(arg) {
  await loadCampaign();
  const tours = [
    ['session', 'Read a session page', [['Open a session replay', '#replay/session/' + (C.goals[0]?.session ?? '')], ['Find the goals as blocks on the trace', null], ['Switch the boundary and see what moves', '#boundaries'], ['Open one goal from the session', '#goal/' + (C.goals[0]?.id ?? '')]]],
    ['verify', 'Verify one leaderboard number', [['Open the leaderboard', '#leaderboard'], ['Click a cost cell: the drawer shows the equation, numerator and denominator', null], ['Download the contributions and sum them yourself', null], ['Run the recompute command; it prints MATCH', null]]],
    ['compare', 'Compare two configurations fairly', [['Open Compare', '#compare'], ['Read the matched population banner first', null], ['Look at success and exposure together: one can heat less per goal and still cost more per success', null], ['Check the tasks that are not shared', null]]],
  ];
  const g = C.goals.filter(x => (x.t85 || 0) > 0 && inScope(x)).sort((a, b) => b.t85 - a.t85)[0] || C.goals[0];
  $('view').innerHTML = head('Learn', 'Learn the method on real traces', 'Short explainers and guided tours that run in your browser on the released data. Every step names the quantity it shows.') +
    `<section class="panel"><h2>Time above a threshold, second by second</h2><p>Goal <a href="#goal/${g?.id}">${g?.id}</a>. Move the slider: the count of 1 s cells at or above each threshold grows as the goal runs. The released value is shown beside it; the replay is on the 1 s grid of the session.</p>
      <div id="xp"><p class="status">Loading the trace…</p></div></section>
    <section class="panel"><h2>Exposure and cycling</h2><p>Exposure weights each second by how hot it was relative to the reference temperature, so a hotter second counts more. Cycling counts each rise and fall by its size with rainflow counting, so the order of the temperatures matters. <a href="#boundaries">Thermal boundaries</a> show both on real goals, and <a href="#glossary">the glossary</a> gives each definition.</p></section>
    <section class="panel"><h2>Guided tours</h2><div class="grid3">${tours.map(([k, t, steps]) => `<div class="card"><b>${t}</b><ol>${steps.map(([s, h]) => `<li>${h ? `<a href="${h}">${esc(s)}</a>` : esc(s)}</li>`).join('')}</ol></div>`).join('')}</div></section>
    <section class="panel"><h2>Query the data</h2><p>Every released table can be queried with SQL in your browser: <a href="#learn">Query the data</a>.</p></section>`;
  if (!g) return;
  const rep = await getGz(`${D}replay/s${g.session}.json.gz`).catch(() => null);
  if (!rep?.temp_c) { $('xp').innerHTML = '<p class="status">No replay for this goal in this release.</p>'; return; }
  const t0 = Math.max(0, Math.floor(g.t0 ?? 0)), t1 = Math.min(rep.temp_c.length, Math.ceil(g.t1 ?? rep.temp_c.length)), T = rep.temp_c.slice(t0, t1), n = T.length;
  const W = 900, H = 160, lo = Math.min(...T.filter(Number.isFinite)) - 2, hi = Math.max(...T.filter(Number.isFinite), 93) + 1, X = i => i / Math.max(1, n - 1) * W, Y = c => H - (c - lo) / (hi - lo) * H;
  let d = '', pen = false; T.forEach((c, i) => { if (!Number.isFinite(c)) { pen = false; return; } d += (pen ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(c).toFixed(1); pen = true; });
  $('xp').innerHTML = `<svg class="hg-svg" viewBox="0 0 ${W} ${H + 4}" role="img" aria-label="goal trace"><line x1="0" x2="${W}" y1="${Y(85)}" y2="${Y(85)}" stroke="var(--heat,#f2a93b)" stroke-dasharray="4 4"/><line x1="0" x2="${W}" y1="${Y(92)}" y2="${Y(92)}" stroke="var(--hot,#ff7a3d)" stroke-dasharray="4 4"/><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.4"/><rect id="xpc" x="0" y="0" width="1.5" height="${H}" fill="var(--cool,#34d3e0)"/></svg>
    <input type="range" id="xps" min="0" max="${n}" value="${n}" style="width:100%"><div class="cards"><div class="card"><small>Elapsed</small><b id="xe">—</b></div><div class="card"><small>At or above 85 °C</small><b id="x85">—</b></div><div class="card"><small>At or above 92 °C</small><b id="x92">—</b></div><div class="card"><small>Released value, above 85</small><b>${f(g.t85, 0)} s</b></div></div>`;
  const upd = () => { const k = +$('xps').value, s = T.slice(0, k); $('xpc').setAttribute('x', X(Math.max(0, k - 1))); $('xe').textContent = k + ' s'; $('x85').textContent = s.filter(c => c >= 85).length + ' s'; $('x92').textContent = s.filter(c => c >= 92).length + ' s'; };
  $('xps').oninput = upd; upd();
}
