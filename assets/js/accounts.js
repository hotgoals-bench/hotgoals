// Goal windows against the whole session: both accounts of every released session (data/campaign/accounts.json,
// computed by HeatSpan from the replays and checked against every released goal value at build time),
// with allocation and residual, and the rainflow cycles of the session for inspection.
// URL: #boundaries/<session>/<cycle rank>  (shareable: opens the same session and the same cycle).
import { C, D, loadCampaign, getJSON, getGz, esc, f, median, lineChart, tipAttr, keyNum } from './kit.js';

const $ = id => document.getElementById(id);
const head = (eye, title, lead) => `<div class="eyebrow">${esc(eye)}</div><h1>${title}</h1>${lead ? `<p class="lead">${lead}</p>` : ''}`;
const bar = (v, max, color) => `<span class="acc-bar"><i style="width:${Math.max(0, Math.min(100, 100 * v / (max || 1)))}%;background:${color}"></i></span>`;

export async function accountsPage(arg = '') {
  await loadCampaign();
  if (arg === 'characterisation') return charAccounts();
  const A = await getJSON(D + 'accounts.json'), v = $('view'), hasSched = !!(await getJSON(D + 'boundaries.json'));
  if (!A) { v.innerHTML = head('Methods', 'Goal windows and the whole session', '') + '<p class="status">This build has no session accounts (data/campaign/accounts.json). The build writes them when HeatSpan is installed.</p>'; return; }
  const R = A.rows, [a0, a1] = String(arg).split('/');
  let sid = +a0 && R.find(r => r.session === +a0) ? +a0 : R[0].session, pick = Number.isFinite(+a1) && a1 !== '' ? +a1 : null;
  const sf = R.map(r => r.shortfall_pct).filter(Number.isFinite), maxC = Math.max(...R.map(r => r.cycling_session || 0));
  const exc = new Set((C.lb?.excluded || []).map(x => x.model + '|' + x.precision));
  const name = s => { const g = C.goals.find(x => x.session === s); return g ? `${g.model} ${g.precision} · ${String(g.suite).replace('linear', 'single call')}${exc.has(g.model + '|' + g.precision) ? ' (stopped by the thermal policy; not on the leaderboard)' : ''}` : ''; };
  v.innerHTML = head('Methods', 'Goal windows and the whole session', 'A goal window holds only what happened between its start and end. Heat carried into the next goal, cooling during pauses and temperature cycles that close after the goal ends belong to the session. Every released session is shown here in both accounts, computed by HeatSpan from the released 1 s trace.') +
    `<div class="pop-band"><a class="pop on" href="#boundaries"><small>Population shown below</small><b>Campaign · ${R.length} sessions · ${R.reduce((a, r) => a + r.goals.length, 0)} goals</b><span>median shortfall <b>${f(A.shortfall_median_pct, 1)}%</b>, computed here by HeatSpan from the released replays</span></a>
      ${keyNum('absCycMissMedPct') != null ? `<a class="pop" href="#boundaries/characterisation"><small>The paper's figure · open</small><b>Characterization · ${f(keyNum('absCycSessN'), 0)} sessions · ${f(keyNum('absCycGoalsN'), 0)} goals</b><span>median shortfall <b>${f(keyNum('absCycMissMedPct'), 1)}%</b>${keyNum('absCycMissPooledPct') != null ? `, pooled ${f(keyNum('absCycMissPooledPct'), 1)}%` : ''}; open its ${f(keyNum('absCycSessN'), 0)} session accounts</span></a>` : ''}</div>
    <div class="hg-stats"><div class="hg-stat"><b>${f(A.shortfall_median_pct, 1)}%</b><p>median share of session cycling missed when each goal is counted on its own (${R.length} campaign sessions; range ${f(Math.min(...sf), 1)} to ${f(Math.max(...sf), 1)}%)</p></div>
      ${A.reset_median_pct != null ? `<div class="hg-stat"><b>${f(A.reset_median_pct, 1)}% + ${f(A.omitted_median_pct, 1)}%</b><p>the two causes, as medians of session cycling: restarting the cycle counter at every goal boundary, and the pauses and gaps a goal-only count leaves out. Within each session they add up to the shortfall; their medians need not.</p></div>` : ''}
      <div class="hg-stat"><b>${A.values_checked}</b><p>released goal values (exposure and cycling) reproduced by HeatSpan ${esc(A.heatspan_version || '')} at build time within 1e-9; the build stops if any value falls outside that tolerance</p></div>
      <div class="hg-stat"><b>${R.filter(r => r.laws_hold).length} of ${R.length}</b><p>sessions where allocated cycling plus residual equals the session total</p></div></div>
    <p class="status">This page counts campaign sessions. The headline finding on the home page comes from the paper's own analysis, linked from its value.</p>
    <h2>Every session, both accounts</h2><p class="hg-cap">Cycling, weighted rainflow. <b>Goals on their own</b>: each goal window counted separately. <b>Session</b>: the continuous trace. <b>Allocated</b>: session cycles shared among the windows their legs pass through. <b>Residual</b>: the part held by pauses and time between windows.</p>
    <div class="scroll"><table class="acc"><thead><tr><th>Session</th><th class="left">Setup</th><th>Goals on their own</th><th>Allocated to goals</th><th>Residual</th><th>Session</th><th>Share held by goals on their own</th><th>Exposure, goals / session</th></tr></thead><tbody>
      ${R.map(r => { const res = Object.values(r.residual_by_kind || {}).reduce((a, b) => a + (b || 0), 0); return `<tr data-s="${r.session}" class="${r.session === sid ? 'on' : ''}"><td><a href="#boundaries/${r.session}">s${r.session}</a></td><td class="left">${esc(name(r.session))}</td>
        <td data-v="${r.cycling_goals_isolated}">${f(r.cycling_goals_isolated, 1)} ${bar(r.cycling_goals_isolated, maxC, 'var(--cycling,var(--copper))')}</td><td data-v="${r.cycling_goals_allocated}">${f(r.cycling_goals_allocated, 1)}</td><td data-v="${res}">${f(res, 1)}</td>
        <td data-v="${r.cycling_session}">${f(r.cycling_session, 1)} ${bar(r.cycling_session, maxC, 'var(--cool)')}</td><td data-v="${100 - r.shortfall_pct}">${f(100 - r.shortfall_pct, 1)}%</td><td data-v="${r.exposure_goals / r.exposure_session}">${f(r.exposure_goals, 0)} / ${f(r.exposure_session, 0)} eq. s</td></tr>`; }).join('')}
    </tbody></table></div>
    <h2 id="acc-one">One session: allocation and cycles</h2><div id="acc1"></div>
    ${hasSched ? '<h2>Pause schedules</h2><p><a href="#boundaries/schedules">Cooling schedule comparisons with the model execution and whole schedule boundaries →</a></p>' : ''}`;
  v.querySelectorAll('table.acc tbody tr').forEach(tr => tr.onclick = e => { if (e.target.closest('a')) return; location.hash = '#boundaries/' + tr.dataset.s; });
  // a deep link to one session opens its inspector first; the catalog of every session follows below it
  if (+a0) { const h = $('acc-one'), box = $('acc1'), cat = [...v.querySelectorAll('h2')].find(x => /Every session/.test(x.textContent)); if (h && box && cat) { cat.before(h); cat.before(box); } }
  await one(R.find(r => r.session === sid), pick);
}

async function one(r, pick) {
  const host = $('acc1'), rep = await getGz(`${D}replay/s${r.session}.json.gz`);
  const res = Object.entries(r.residual_by_kind || {}), resSum = res.reduce((a, [, b]) => a + (b || 0), 0), ok = Math.abs(r.cycling_goals_allocated + resSum - r.cycling_session) < 1e-3;
  const shown = r.cycles, crossW = r.cycles_weight - r.cycles_inside_one_goal_weight;
  host.innerHTML = `<div class="grid2"><div class="panel"><b>Conservation, session s${r.session}</b>
      <table><tbody><tr><td class="left">Allocated to ${r.goals.length} goals</td><td>${f(r.cycling_goals_allocated, 3)}</td></tr>${res.map(([k, x]) => `<tr><td class="left">Residual: ${esc(k === 'unlabelled' ? 'between windows' : k)}</td><td>${f(x, 3)}</td></tr>`).join('')}
      <tr><td class="left"><b>Sum</b></td><td><b>${f(r.cycling_goals_allocated + resSum, 3)}</b></td></tr><tr><td class="left">Session cycling (continuous trace)</td><td>${f(r.cycling_session, 3)}</td></tr></tbody></table>
      <p class="status">${ok ? 'Equal: nothing is lost or counted twice.' : 'Not equal within 0.001.'} Counted on its own, each goal holds ${f(r.cycling_goals_isolated, 3)} in total.</p>
      ${r.reset_effect != null ? `<b>Why the goal-only count is lower</b><table><tbody><tr><td class="left">Session cycling, continuous count (C)</td><td>${f(r.cycling_session, 3)}</td></tr><tr><td class="left">Every piece counted on its own, goals and intervals between them (P)</td><td>${f(r.cycling_pieces, 3)}</td></tr><tr><td class="left">Goals counted on their own (G)</td><td>${f(r.cycling_goals_isolated, 3)}</td></tr>
        <tr><td class="left">Restarting the counter at boundaries (C − P)</td><td>${f(r.reset_effect, 3)}</td></tr><tr><td class="left">Intervals a goal-only count leaves out (P − G)</td><td>${f(r.omitted_pieces, 3)}</td></tr></tbody></table>` : ''}</div>
    <div class="panel"><b>Where the session's cycles sit</b><p>${r.cycles_counted} counted cycles. Cycles whose legs stay inside one goal carry ${f(r.cycles_inside_one_goal_weight, 2)} of the weight; cycles that cross a window boundary carry ${f(crossW, 2)} (${f(100 * crossW / (r.cycles_weight || 1), 1)}%).</p>
      <p class="status">A goal counted on its own still finds cycles inside its window, but they are pieces of the larger cycles that cross its edges, so the goal-only total and the session total differ.</p>
      <p><a href="#replay/session/${r.session}">Open the replay of this session →</a></p></div></div>
    <div class="panel chart" id="acc-chart"></div>
    <div class="scroll"><table class="acc-cyc"><thead><tr><th>Rank</th><th>Range (°C)</th><th>Count</th><th>Weight</th><th>From (s)</th><th>To (s)</th><th class="left">Windows touched</th><th class="left">Kind</th></tr></thead><tbody>
      ${shown.map((c, i) => `<tr data-i="${i}" class="${i === pick ? 'on' : ''}"><td>${i + 1}</td><td>${f(c.range_c, 1)}</td><td>${c.n}</td><td>${f(c.weight, 3)}</td><td>${f(c.t0, 0)}</td><td>${f(c.t1, 0)}</td>
        <td class="left">${c.windows.map(w => w.startsWith('goal') ? `<a href="#goal/${w.slice(4)}">${w.slice(4)}</a>` : esc(w === 'between' ? 'between windows' : w)).join(', ')}</td><td class="left">${c.inside_one_goal ? 'inside one goal' : '<b>crosses a boundary</b>'}</td></tr>`).join('')}
    </tbody></table></div>${r.cycles_counted > shown.length ? `<p class="status">The ${shown.length} cycles with the largest weight are listed; all ${r.cycles_counted} are in the totals.</p>` : ''}`;
  // linked inspector: trace, a timeline of goal windows and cycles (click a bar to select), and the details of the selection
  const draw = i => {
    const c = i == null ? null : shown[i], n = rep.temp_c.length;
    const bands = r.goals.map(g => ({ x0: g.t0, x1: g.t1, color: 'var(--good)', op: .08, tip: `goal ${g.id}` }));
    if (c) bands.push({ x0: c.t0, x1: c.t1, color: 'var(--cycling,var(--copper))', op: .28, tip: `cycle ${i + 1}: ${f(c.range_c, 1)} °C` });
    const TW = 1000, X = t => 10 + t / n * (TW - 20), maxR = Math.max(...shown.map(z => z.range_c), 1);
    const timeline = `<svg class="hg-svg acc-tl" viewBox="0 0 ${TW} 106" role="img" aria-label="timeline of goal windows and cycles">
      ${r.goals.map(g => `<a href="#goal/${g.id}"><rect x="${X(g.t0)}" y="6" width="${Math.max(1.5, X(g.t1) - X(g.t0))}" height="14" rx="2" fill="${g.verified ? 'var(--good)' : 'var(--warn)'}" fill-opacity=".7"><title>goal ${g.id}: ${g.verified ? 'verified' : 'not verified'}, peak ${f(g.peak_c, 1)} °C</title></rect></a>`).join('')}
      ${shown.map((z, k) => { const h = 6 + z.range_c / maxR * 56; return `<rect data-cy="${k}" x="${X(z.t0)}" y="${86 - h}" width="${Math.max(2, X(z.t1) - X(z.t0))}" height="${h}" fill="var(--cycling,var(--copper))" fill-opacity="${k === i ? .9 : z.inside_one_goal ? .18 : .4}" stroke="${k === i ? 'var(--ink)' : 'none'}" style="cursor:pointer"><title>cycle ${k + 1}: ${f(z.range_c, 1)} °C, ${z.inside_one_goal ? 'inside one goal' : 'crosses a boundary'}</title></rect>`; }).join('')}
      <text x="10" y="101" style="font-size:11px;fill:var(--sub)">goal windows (green verified, red not)</text><text x="${TW - 10}" y="101" text-anchor="end" style="font-size:11px;fill:var(--sub)">cycles, bar height = range; click to select</text></svg>`;
    const touched = c ? r.goals.filter(g => (c.goals || []).includes(g.id)) : [];
    const det = c ? `<div class="panel acc-det"><b>Cycle ${i + 1} of ${r.cycles_counted}</b>
        <table><tbody><tr><td class="left">Range</td><td>${f(c.range_c, 1)} °C</td></tr><tr><td class="left">Count</td><td>${c.n === 0.5 ? 'half cycle' : 'full cycle'}</td></tr>
        <tr><td class="left">Weight</td><td>${f(c.weight, 3)} (${f(100 * c.weight / r.cycles_weight, 1)}% of the session)</td></tr>
        <tr><td class="left">Span</td><td>${f(c.t0 / 60, 1)} to ${f(c.t1 / 60, 1)} min</td></tr>
        <tr><td class="left">Where</td><td>${c.inside_one_goal ? 'inside one goal' : `crosses ${c.windows.length} windows`}</td></tr></tbody></table>
        ${touched.length ? `<b>Goals it touches</b><table><tbody>${touched.map(g => `<tr><td class="left"><a href="#goal/${g.id}">goal ${g.id}</a></td><td>${g.verified ? 'verified' : 'not verified'}</td><td title="cycling counted alone ${f(g.cycling_isolated, 2)}, allocated ${f(g.cycling_allocated, 2)}">peak ${f(g.peak_c, 1)} °C</td></tr>`).join('')}</tbody></table>` : ''}
        <p class="status">The span is elapsed time from the cycle’s first to its last turning point; the goals listed are the windows its legs pass through, and time between them belongs to pauses and gaps.</p><p><a href="#replay/session/${r.session}/-/session/t=${Math.floor(c.t0)}">Replay this session from ${f(c.t0 / 60, 1)} min →</a></p></div>`
      : `<div class="panel acc-det"><b>No cycle selected</b><p class="status">Click a bar in the timeline or a row in the table. The selection is kept in the address, so the view can be shared.</p></div>`;
    $('acc-chart').innerHTML = `<b>Session s${r.session}: 1 s trace, goal windows${c ? `, cycle ${i + 1}` : ''}</b>
      <div class="acc-ins"><div>${lineChart({ series: [{ x: [...Array(n).keys()], y: rep.temp_c, color: 'var(--exposure,var(--hot))', width: 1.3 }], bands, xlab: 'session time (s)', ylab: '°C', h: 260 })}${timeline}</div>${det}</div>`;
    $('acc-chart').querySelectorAll('[data-cy]').forEach(b => b.onclick = () => select(+b.dataset.cy));
  };
  const select = i => {
    host.querySelectorAll('table.acc-cyc tbody tr').forEach(x => x.classList.toggle('on', +x.dataset.i === i)); draw(i);
    history.replaceState(null, '', `#boundaries/${r.session}/${i}`);   // shareable without reloading the page
  };
  draw(pick);
  host.querySelectorAll('table.acc-cyc tbody tr').forEach(tr => tr.onclick = e => { if (!e.target.closest('a')) select(+tr.dataset.i); });
}

// the characterization population: the paper's 81 sessions and 784 goals (data/characterisation/session_accounts.json)
async function charAccounts() {
  const v = $('view'), X = await getJSON('data/characterisation/session_accounts.json');
  if (!X) { v.innerHTML = head('Methods', 'Characterization sessions', '') + '<p class="status">Not in this build.</p>'; return; }
  const R = X.rows, med = a => median(a.filter(Number.isFinite)), pctOf = (n, d) => d ? 100 * n / d : null;
  const sf = med(R.map(r => r.shortfall_pct)), reset = med(R.map(r => pctOf(r.session_cycling_C - r.all_pieces_P, r.session_cycling_C))), omit = med(R.map(r => pctOf(r.all_pieces_P - r.goals_alone_G, r.session_cycling_C)));
  const resid = r => (r.residual_before_first_goal || 0) + (r.residual_between_goals || 0) + (r.residual_after_last_goal || 0) + (r.residual_unlabelled || 0);
  const outside = med(R.map(r => pctOf(resid(r), r.session_cycling_C)));
  v.innerHTML = head('Methods', 'Goal windows and the whole session: the characterization sessions', `The population behind the paper's figure: ${R.length} sessions containing ${R.reduce((a, r) => a + (r.goals || 0), 0)} goals, each counted continuously and goal by goal by HeatSpan 1.2.1.`) +
    `<div class="pop-band"><a class="pop" href="#boundaries"><small>Campaign · open</small><b>Comparison campaign sessions</b><span>computed here from the released replays</span></a><a class="pop on" href="#boundaries/characterisation"><small>Population shown below</small><b>Characterization · ${R.length} sessions</b><span>median shortfall <b>${f(sf, 1)}%</b>${keyNum('absCycMissMedPct') != null ? ` (paper: ${f(keyNum('absCycMissMedPct'), 1)}%)` : ''}</span></a></div>
    <div class="hg-stats"><div class="hg-stat"><b>${f(sf, 1)}%</b><p>median share of continuous cycling missed when each goal is counted on its own</p></div>
      <div class="hg-stat"><b>${f(reset, 1)}% + ${f(omit, 1)}%</b><p>restarting the counter at goal boundaries, and the intervals a goal-only count leaves out (medians; they add within each session)</p></div>
      <div class="hg-stat"><b>${f(outside, 1)}%</b><p>median share of continuous cycling allocated outside goals (before, between and after them)</p></div></div>
    <div class="scroll"><table><thead><tr><th>Session</th><th>Goals</th><th>Continuous C</th><th>All pieces P</th><th>Goals alone G</th><th>Allocated to goals</th><th>Outside goals</th><th>Shortfall</th><th>Exposure (eq. s)</th><th>Baseline</th></tr></thead><tbody>
    ${R.map(r => `<tr><td>${r.session}</td><td>${r.goals}</td><td>${f(r.session_cycling_C, 2)}</td><td>${f(r.all_pieces_P, 2)}</td><td>${f(r.goals_alone_G, 2)}</td><td>${f(r.allocated_to_goals_A, 2)}</td><td>${f(resid(r), 2)}</td><td>${f(r.shortfall_pct, 1)}%</td><td>${f(r.exposure, 0)}</td><td>${f(r.baseline_c, 1)} °C</td></tr>`).join('')}
    </tbody></table></div><p class="status">Medians are taken over sessions; the two causes add within each session but their medians need not add. Allocated plus outside equals C in every session.</p>`;
}
