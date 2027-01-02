// Engineering experience pages: the sessions list (#sessions), saved comparison sets (#sets), firmware and GPU power
// (#firmware), walkthroughs by role (#walkthroughs) and the cooling schedules page from the final export (schedulesFinal).
// Every number is read from released files; nothing is typed here.
import { C, D, loadCampaign, getJSON, esc, f, median, rowId, download, sortTable } from './kit.js';
import { S } from './core.js';

const $ = id => document.getElementById(id);
const head = (eye, title, lead) => `<div class="eyebrow">${esc(eye)}</div><h1>${title}</h1>${lead ? `<p class="lead">${lead}</p>` : ''}`;
const pub = s => String(s || '').replace('linear', 'single call');
const med = xs => { const v = xs.filter(Number.isFinite); return v.length ? median(v) : null; };
const cell = (x, d = 1) => x == null ? '—' : f(x, d);

// ---------- sessions list
export async function sessionsPage(arg = '') {
  await loadCampaign();
  const tab = arg === 'characterisation' ? 'char' : 'campaign', v = $('view');
  const tabs = `<div class="hg-tabs" role="tablist"><a href="#sessions" class="${tab === 'campaign' ? 'on' : ''}" role="tab">Campaign sessions</a><a href="#sessions/characterisation" class="${tab === 'char' ? 'on' : ''}" role="tab">Characterization sessions</a></div>`;
  if (tab === 'campaign') {
    const R = C.sessions || [];
    v.innerHTML = tabs + head('Explore', 'Every session', 'One row per campaign session: what ran, how hot it got and both accounts of its heat. Goal windows hold only what happened inside goals; the session account follows the continuous trace.') +
      `<div class="scroll"><table class="sess"><thead><tr>${['Session', 'Round', 'Configuration', 'Suite', 'Goals', 'Verified', 'Start °C', 'Peak °C', 'Minutes', 'Guard stops', 'Exposure, goal windows', 'Exposure, session', 'Open'].map(h => `<th data-sort>${h}</th>`).join('')}</tr></thead><tbody>
      ${R.map(r => `<tr><td data-v="${r.session}">s${r.session}</td><td>${r.round ?? '—'}</td><td class="left">${esc(r.model)} ${esc(r.precision)}</td><td class="left">${esc(pub(r.suite))}</td><td>${r.goals}</td><td>${r.verified}</td><td>${cell(r.start)}</td><td>${cell(r.peak)}</td><td data-v="${r.seconds}">${cell(r.seconds / 60, 0)}</td><td>${r.guard_stops ?? 0}</td><td data-v="${r.teg_goal_sum}">${cell(r.teg_goal_sum, 0)}</td><td data-v="${r.teg_session}">${cell(r.teg_session, 0)}</td>
        <td class="left"><a href="#replay/session/${r.session}">replay</a> · <a href="#boundaries/${r.session}">accounts</a> · <a href="#observe/${r.session}">levels</a>${r.page ? ` · <a href="${esc(r.page)}">thermal page</a>` : ''}</td></tr>`).join('')}</tbody></table></div>
      <p class="status">${R.length} sessions. Exposure in eq. s above the idle baseline of the firmware state the session ran under.</p>`;
  } else {
    const X = await getJSON('data/characterisation/session_accounts.json'), R = X?.rows || [];
    v.innerHTML = tabs + head('Explore', 'Every characterization session', 'The sessions behind the cycling result: cycling of the continuous trace (C), of the goals counted alone (G), and the shortfall between them.') +
      (R.length ? `<div class="scroll"><table class="sess"><thead><tr>${['Session', 'Goals', 'Minutes', 'Exposure (eq. s)', 'Cycling, session (C)', 'Cycling, goals alone (G)', 'Shortfall %', 'Baseline °C'].map(h => `<th data-sort>${h}</th>`).join('')}</tr></thead><tbody>
      ${R.map(r => `<tr><td data-v="${r.session}">s${r.session}</td><td>${r.goals}</td><td data-v="${r.duration_s}">${cell(r.duration_s / 60, 0)}</td><td>${cell(r.exposure, 0)}</td><td>${cell(r.session_cycling_C, 1)}</td><td>${cell(r.goals_alone_G, 1)}</td><td>${cell(r.shortfall_pct, 1)}</td><td>${cell(r.baseline_c, 1)}</td></tr>`).join('')}</tbody></table></div>
      <p class="status">${R.length} sessions · <a href="#boundaries/characterisation">continuous accounting for this population →</a></p>` : '<p class="status">This build has no characterization session accounts.</p>');
  }
  sortTable(v);
}

// ---------- saved comparison sets: any number of leaderboard rows, saved to a file and compared against a later release
const SET_KEY = 'hg_set', SET_COLS = [['success_rate', 'Success %', 1, x => x * 100], ['tesg', 'TESG (eq. s)', 1], ['tcsg', 'TCSG', 2], ['epsg_j', 'EpSG (kJ)', 2, x => x / 1000], ['peak_p95', 'Peak P95 °C', 1], ['verified_per_h', 'Successful goals/h', 1]];
const valOf = (r, c) => r?.[c[0]] == null ? null : c[3] ? c[3](r[c[0]]) : r[c[0]];
export async function setsPage(arg = '') {
  await loadCampaign();
  const rows = C.lb?.rows || [], byId = new Map(rows.map(r => [rowId(r), r])), rel = C.man?.release || 'this release';
  let ids = arg ? decodeURIComponent(arg).split(',').filter(x => byId.has(x)) : (() => { try { return JSON.parse(localStorage.getItem(SET_KEY) || '[]').filter(x => byId.has(x)); } catch { return []; } })();
  let saved = null;
  const v = $('view');
  v.innerHTML = head('Engineering', 'Comparison sets', `Choose any configurations, save the set as a file, and open it again later: the page shows each saved value next to the value in ${esc(rel)} and flags what changed. The set stays in this browser and in the address; the file is the durable copy.`) +
    `<div class="grid2"><div class="panel"><b>Configurations</b><div class="set-pick">${rows.map(r => `<label class="chk"><input type="checkbox" data-id="${esc(rowId(r))}"> ${esc(r.model)} ${esc(r.precision)} · ${esc(pub(r.suite))}</label>`).join('')}</div></div>
     <div class="panel"><b>File</b><p><button id="set-save" type="button">Save set file</button> <label class="h5-b" style="cursor:pointer">Open set file<input id="set-open" type="file" accept=".json,application/json" hidden></label></p><p class="status" id="set-msg">A set file holds the release, the configurations and their six values.</p></div></div>
     <div id="set-out"></div>`;
  const render = () => {
    try { localStorage.setItem(SET_KEY, JSON.stringify(ids)); } catch { /* storage off */ }
    history.replaceState(null, '', ids.length ? `#sets/${encodeURIComponent(ids.join(','))}` : '#sets');
    v.querySelectorAll('[data-id]').forEach(b => b.checked = ids.includes(b.dataset.id));
    const old = saved ? new Map(saved.rows.map(x => [x.id, x.values])) : null;
    const show = [...new Set([...ids, ...(saved ? saved.rows.map(x => x.id) : [])])];
    $('set-out').innerHTML = show.length ? `<div class="scroll"><table><thead><tr><th class="left">Configuration</th>${SET_COLS.map(c => `<th>${c[1]}</th>`).join('')}</tr></thead><tbody>${show.map(id => {
      const r = byId.get(id), o = old?.get(id);
      return `<tr><td class="left">${r ? `<a href="#row/${encodeURIComponent(id)}">${esc(id.split('|').slice(0, 2).join(' '))}</a> <small>${esc(pub(id.split('|')[2]))}</small>` : `${esc(id)} <small class="bad">not in ${esc(rel)}</small>`}</td>${SET_COLS.map(c => {
        const now = valOf(r, c), was = o ? o[c[0]] : undefined;
        if (was === undefined) return `<td>${cell(now, c[2])}</td>`;
        const same = was == null ? now == null : now != null && Math.abs(now - was) < 10 ** -c[2] / 2;
        return `<td class="${same ? '' : 'set-chg'}">${cell(now, c[2])}${same ? '' : `<br><small>was ${cell(was, c[2])}</small>`}</td>`;
      }).join('')}</tr>`; }).join('')}</tbody></table></div>
      ${saved ? `<p class="status">Compared with the file saved from ${esc(saved.release)} on ${esc(saved.saved)}. Highlighted cells changed.</p>` : ''}` : '<p class="status">No configuration chosen yet.</p>';
  };
  v.querySelectorAll('[data-id]').forEach(b => b.onchange = () => { ids = b.checked ? [...ids, b.dataset.id] : ids.filter(x => x !== b.dataset.id); render(); });
  $('set-save').onclick = () => {
    const out = { format: 'hotgoals-set/1', release: rel, saved: new Date().toISOString().slice(0, 10), rows: ids.map(id => ({ id, values: Object.fromEntries(SET_COLS.map(c => [c[0], valOf(byId.get(id), c)])) })) };
    const blob = new Blob([JSON.stringify(out, null, 1)], { type: 'application/json' }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'hotgoals_set.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  $('set-open').onchange = async e => {
    const file = e.target.files?.[0]; if (!file) return;
    try {
      const d = JSON.parse(await file.text());
      if (d.format !== 'hotgoals-set/1' || !Array.isArray(d.rows)) throw new Error('not a HotGoals set file');
      saved = d; ids = [...new Set([...ids, ...d.rows.map(x => x.id).filter(x => byId.has(x))])];
      $('set-msg').textContent = `Opened a set of ${d.rows.length} from ${d.release}.`;
    } catch (err) { $('set-msg').textContent = `Could not open the file: ${err.message}.`; }
    render();
  };
  render();
}

// ---------- firmware and GPU power: the same model and task before and after the firmware update
export async function firmwarePage() {
  const v = $('view'), G = (S.all || S.goals || []).filter(g => g.firmware);
  const fws = [...new Set(G.map(g => g.firmware))].sort();
  const lead = 'The characterization ran on two firmware states of the same machine. This page compares them only on matched work: the same model, precision, workflow and task under both states. The states also differ in idle baseline and date, so the comparison describes the data; it does not isolate the firmware as a cause.';
  if (fws.length < 2) {
    // say what the whole file holds, not only the retained population
    const everyG = S.goals || [], cnt = new Map(); everyG.forEach(g => cnt.set(g.firmware || 'no firmware label', (cnt.get(g.firmware || 'no firmware label') || 0) + 1));
    v.innerHTML = head('Engineering', 'Firmware and GPU power', lead) + `<div class="panel"><p>The retained main study (${G.length} goals) covers one firmware state${fws[0] ? ` (${esc(fws[0])})` : ''}. Other studies in the released file include later recordings: ${[...cnt].map(([k, n]) => `${n} ${esc(k)}`).join(', ')}. No eligible matched contrast is shown here, and no firmware effect is claimed.</p><p class="status">Measurement conditions for each state: <a href="#readings">sensors, baselines and machines</a>.</p></div>`;
    return;
  }
  const [A, B] = fws.slice(0, 2), key = g => `${g.model}|${g.precision}|${g.wf}|${g.task}`;
  const inA = new Set(G.filter(g => g.firmware === A).map(key)), inB = new Set(G.filter(g => g.firmware === B).map(key)), both = new Set([...inA].filter(k => inB.has(k)));
  const M = [...new Set(G.filter(g => both.has(key(g))).map(g => `${g.model}|${g.precision}|${g.wf}`))].sort();
  const stat = (gs, k) => med(gs.map(g => g[k]));
  const COLS = [['start', 'Median start °C', 1], ['peak', 'Median peak °C', 1], ['gpu_power_w', 'Median GPU power W', 1], ['teg', 'Median TEG (eq. s)', 1], ['energy_j', 'Median energy kJ', 2, 1000]];
  const rows = M.map(m => {
    const gs = G.filter(g => both.has(key(g)) && `${g.model}|${g.precision}|${g.wf}` === m);
    const a = gs.filter(g => g.firmware === A), b = gs.filter(g => g.firmware === B);
    return { m, tasks: new Set(gs.map(g => g.task)).size, na: a.length, nb: b.length, v: COLS.map(c => [stat(a, c[0]), stat(b, c[0])].map(x => x == null ? null : x / (c[3] || 1))) };
  });
  const base = S.consts?.baselines_c || {};
  v.innerHTML = head('Engineering', 'Firmware and GPU power', lead) +
    `<p class="pg-scope"><b>Scope.</b> Firmware ${esc(A)} against ${esc(B)} · ${both.size} matched model and task pairs · idle baselines ${Object.entries(base).map(([k, x]) => `${esc(k)} ${f(x, 1)} °C`).join(', ') || 'in the manifest'} · TEG is measured above each state's own baseline.</p>
    <div class="scroll"><table><thead><tr><th class="left">Configuration</th><th>Matched tasks</th><th>Goals</th>${COLS.map(c => `<th>${c[1]}<br><small>${esc(A)} → ${esc(B)}</small></th>`).join('')}</tr></thead><tbody>
    ${rows.map(r => `<tr><td class="left">${esc(r.m.split('|').slice(0, 2).join(' '))} <small>${esc(pub(r.m.split('|')[2]))}</small></td><td>${r.tasks}</td><td>${r.na} · ${r.nb}</td>${r.v.map(([a, b], i) => `<td data-v="${b != null && a != null ? b - a : ''}">${cell(a, COLS[i][2])} → ${cell(b, COLS[i][2])}${a != null && b != null ? `<br><small>${b - a >= 0 ? '+' : ''}${f(b - a, COLS[i][2])}</small>` : ''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    <p class="status">Medians over the goals of the matched tasks; goals flagged unreliable carry no TEG. Open any goal from <a href="#goals">the goals page</a>.</p>`;
  sortTable(v);
}

// ---------- cooling schedules from the final export (each schedule's 1 s trace gives its length)
export async function schedulesFinal(view) {
  const B = await getJSON(D + 'boundaries.json'), Sch = (B?.schedules || []).filter(s => Array.isArray(s.temp_c));
  view.innerHTML = head('Schedules', 'What a pause buys, and what it costs', 'The pause study ran the same goals with no scheduled pause (the harness’s default short rests retained) or with a fixed scheduled pause between goals. Waiting time counts in the hour, and session exposure includes goals, pauses and cooling. Per goal values divide by completed goals, as in the paper.') + '<div id="out"></div>';
  if (!Sch.length) { $('out').innerHTML = '<p class="status">This build has no schedule traces (boundaries.json).</p>'; return; }
  const grp = new Map();
  for (const s of Sch) {
    const m = s.model || String(s.name || '').split(',')[0], k = `${m}|${s.workflow || ''}|${s.pause_s}`;
    const g = grp.get(k) || { m, wf: s.workflow || '', p: +s.pause_s || 0, n: 0, h: 0, done: 0, ver: 0, sess: 0, goals: 0, cyc: 0 };
    g.n++; g.h += s.temp_c.length * (s.dt_s || 1) / 3600; g.done += s.completed || 0; g.ver += s.verified || 0; g.sess += s.teg_session || 0; g.goals += s.teg_goal_sum || 0; g.cyc = s.tcg_session == null || g.cyc == null ? null : g.cyc + s.tcg_session; grp.set(k, g);
  }
  const R = [...grp.values()].sort((a, b) => a.m.localeCompare(b.m) || a.wf.localeCompare(b.wf) || a.p - b.p);
  $('out').innerHTML = `<div class="scroll"><table><thead><tr>${['Model', 'Workflow', 'Scheduled pause (s)', 'Schedules', 'Hours', 'Completed / h', 'Session exposure / h', 'Session exposure / completed goal', 'Goal window exposure / completed goal', 'Session cycling / completed goal'].map(h => `<th data-sort>${h}</th>`).join('')}</tr></thead><tbody>
    ${R.map(r => `<tr><td class="left">${esc(r.m)}</td><td class="left">${esc(pub(r.wf))}</td><td>${r.p}</td><td>${r.n}</td><td>${f(r.h, 2)}</td><td>${f(r.done / r.h, 1)}</td><td>${f(r.sess / r.h, 0)}</td><td>${r.done ? f(r.sess / r.done, 0) : '—'}</td><td>${r.done ? f(r.goals / r.done, 0) : '—'}</td><td>${r.done && r.cyc != null ? f(r.cyc / r.done, 2) : '—'}</td></tr>`).join('')}</tbody></table></div>
    <div class="note"><b>Reading the trade-off.</b> In these measurements, scheduled pauses reduced hourly exposure and throughput. Exposure per completed goal depended on the schedule and accounting boundary. Rows pool schedules that may cover different blocks; successful goals are not compared here because not every goal in every schedule has a verdict; <a href="#boundaries/schedules">the paired comparisons</a> show where the preference reverses.</div>`;
  sortTable(view);
}

// ---------- walkthroughs by role
const WALKS = [
  ['Choosing a model for an agent', 'An ML engineer picking a model and precision for an agentic workload.', [['#leaderboard', 'Filter the leaderboard to the agentic suite', 'Success, TESG and TCSG side by side'], ['#decide', 'Set limits for success and peak temperature', 'See which configurations meet them'], ['#pareto', 'Read the frontier for your workflow', 'Throughput against thermal cost'], ['#compare', 'Compare the two finalists on matched tasks', 'Per round values and the median']]],
  ['Setting a cooling policy', 'An operator deciding whether pauses between goals are worth their cost.', [['#schedules', 'Compare pause lengths', 'Exposure per hour and per completed goal'], ['#boundaries/schedules', 'Check the paired comparisons', 'Where counting the pauses changes the preference'], ['#replay', 'Replay a paused session', 'Watch the cooling between goals']]],
  ['Reading thermal cycling as a chip designer', 'A semiconductor or package designer who cares about repeated temperature swings.', [['#signatures', 'Inspect thermal signatures', 'Rise, rate, swing and recovery per goal'], ['#boundaries', 'Open a session account', 'Cycles that cross goal boundaries'], ['#firmware', 'Compare firmware states on matched work', 'Start, peak and GPU power'], ['#science', 'Read how exposure and cycling are defined', 'Stress indicators, not lifetime estimates']]],
  ['Verifying the paper', 'A reviewer checking that the published numbers follow from the files.', [['#verify', 'Run the checks in the browser', 'Recomputes values from the released traces'], ['#reproduce', 'Reproduce a value from scratch', 'A small script and example readings'], ['#data', 'Download the files with checksums', 'Everything the site shows']]],
  ['Reusing the data', 'A researcher building on the traces and replays.', [['#data', 'Download traces and replays', 'One second readings with events'], ['#observe', 'Walk the six observation levels', 'From a session down to one model call'], ['#learn', 'Query the released data with SQL', 'In the browser, nothing to install']]],
  ['Adding your own result', 'Anyone with a machine and a model who wants to contribute.', [['#run', 'Execute the same work', 'The catalog, its rules and downloads, then place your goals against the reference'], ['#contribute', 'Package and validate a submission', 'The strict validator, as used in review'], ['#community', 'See how results are labeled', 'Submitted, recalculated, reproduced']]],
];
export function walkthroughs() {
  $('view').innerHTML = head('Guide', 'Walkthroughs', 'Six paths through the site, one per kind of reader. Each step opens the page that answers it.') +
    `<div class="walks">${WALKS.map(([t, who, steps]) => `<section class="panel walk"><h2>${esc(t)}</h2><p class="status">${esc(who)}</p><ol>${steps.map(([h, a, b]) => `<li><a href="${h}">${esc(a)}</a><span>${esc(b)}</span></li>`).join('')}</ol></section>`).join('')}</div>`;
}
