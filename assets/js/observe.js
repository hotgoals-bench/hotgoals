// Six levels of observation: one recorded session from the whole session down to the inference phases of a model call.
// Data: the session replay (1 s trace, goal and attempt events), accounts.json (HeatSpan goal and session accounts) and
// levels/s<N>.json (attempts, agent phases, model calls and inference phases exported from the store).
// Every value carries its status: Measured, Derived, Allocated, Insufficient resolution or Unavailable.
// URL: #observe/<session>/<level>/<index>   (shareable: the same session, level and interval)
import { C, D, loadCampaign, getJSON, getGz, esc, f } from './kit.js';

const $ = id => document.getElementById(id);
const LEVELS = [
  ['session', 'Session', 'goals in order with gates, rests and guard stops'],
  ['goal', 'Goal', 'every attempt, call, tool wait and retry for one task'],
  ['attempt', 'Attempt', 'one try at the goal'],
  ['phase', 'Agent phase', 'planning, execution, waiting and synthesis, and tool events'],
  ['call', 'Model call', 'one request to the model: tokens, time to first token, time per output token'],
  ['infer', 'Inference phase', 'until the first token, then decode'],
];
const LV = Object.fromEntries(LEVELS.map((l, i) => [l[0], i]));
const STATUS = {
  M: ['Measured', 'recorded directly'], D: ['Derived', 'computed from measured values'], A: ['Allocated', 'a share of a session total'],
  R: ['Insufficient resolution', 'shorter than the 1 s trace can resolve'], U: ['Unavailable', 'not recorded or not released'],
};
const chip = s => `<span class="ob-st ob-st-${s}" title="${esc(STATUS[s][1])}">${STATUS[s][0]}</span>`;
const MIN_RES_S = 2;   // a 1 s trace gives no temperature trajectory for intervals shorter than two cells
const RECOVERY_S = 60;

const table = t => (t?.rows || []).map(r => Object.fromEntries(t.keys.map((k, i) => [k, r[i]])));

function buildIntervals(rep, acc, lv) {
  const n = rep.temp_c.length, ev = rep.events, out = [];
  const add = (lvl, t0, t1, label, extra = {}) => { if (t0 == null || t1 == null || !(t1 >= t0)) return null; const x = { lvl, t0, t1, label, ...extra }; out.push(x); return x; };
  add('session', 0, n, `Session ${rep.session}`);
  const goalEnds = new Map(ev.filter(e => e.kind === 'goal_end').map(e => [e.goal_id, e]));
  const gacc = new Map((acc?.goals || []).map(g => [g.id, g]));
  ev.filter(e => e.kind === 'goal_start').forEach(e => { const end = goalEnds.get(e.goal_id); add('goal', e.t, end?.t ?? n, `Goal ${e.goal_id}`, { gid: e.goal_id, end, acc: gacc.get(e.goal_id), row: C.byId.get(e.goal_id) }); });
  const AT = table(lv?.attempts), PH = table(lv?.agent_phases), CA = table(lv?.model_calls), IP = table(lv?.inference_phases);
  if (AT.length) AT.forEach(a => add('attempt', a.t0, a.t1, `Attempt ${a.attempt} (goal ${a.goal_id})`, { gid: a.goal_id, a, src: 'store' }));
  else ev.filter(e => e.kind === 'attempt').forEach(e => add('attempt', e.t, e.end, `${e.label} (goal ${e.goal_id})`, { gid: e.goal_id, src: 'replay' }));
  if (PH.length) PH.forEach(p => add('phase', p.t0, p.t1, `${p.tool_name ? 'Tool ' + p.tool_name : (p.phase || p.event_type)} (goal ${p.goal_id})`, { gid: p.goal_id, p, src: 'store' }));
  else ev.filter(e => e.kind === 'run').forEach((e, i) => add('phase', e.t, e.end, `Model run ${i + 1}`, { src: 'replay-run' }));
  CA.forEach(c => add('call', c.t0, c.t1, `Call ${c.call} (goal ${c.goal_id})`, { gid: c.goal_id, c }));
  if (IP.length) IP.forEach(p => add('infer', p.t0, p.t1, `${p.phase} (goal ${p.goal_id}, call ${p.call})`, { gid: p.goal_id, ip: p, src: 'engine' }));
  else CA.forEach(c => { if (c.t_first_token == null) return;
    add('infer', c.t0, c.t_first_token, `Until first token (goal ${c.goal_id}, call ${c.call})`, { gid: c.goal_id, c, ph: 'first', src: 'client' });
    add('infer', c.t_first_token, c.t1, `Decode (goal ${c.goal_id}, call ${c.call})`, { gid: c.goal_id, c, ph: 'decode', src: 'client' }); });
  // parents: the smallest interval one level up that contains the midpoint (a model call may sit directly in an attempt)
  const by = l => out.filter(x => x.lvl === l);
  const idx = {}; LEVELS.forEach(([l]) => { idx[l] = by(l); idx[l].forEach((x, i) => { x.i = i; }); });
  for (const x of out) {
    if (x.lvl === 'session') continue;
    const m = (x.t0 + x.t1) / 2;
    for (let k = LV[x.lvl] - 1; k >= 0; k--) {
      const cand = idx[LEVELS[k][0]].filter(p => p.t0 - 0.5 <= m && m <= p.t1 + 0.5 && (x.gid == null || p.gid == null || p.gid === x.gid));
      if (cand.length) { x.parent = cand.reduce((a, b) => (b.t1 - b.t0 < a.t1 - a.t0 ? b : a)); break; }
    }
  }
  return idx;
}

function traceStats(rep, t0, t1) {
  const T = rep.temp_c, a = Math.max(0, Math.ceil(t0)), b = Math.min(T.length, Math.ceil(t1));
  const cells = [];
  for (let i = a; i < b; i++) cells.push(T[i]);
  const valid = cells.filter(v => v != null);
  let start = null; for (let i = Math.min(T.length - 1, Math.floor(t0)); i >= 0; i--) if (T[i] != null) { start = T[i]; break; }
  const E = rep.exposure_cum || [], ex = (E[Math.min(E.length - 1, b)] ?? null) != null && (E[a] ?? null) != null ? E[Math.min(E.length - 1, b)] - E[a] : null;
  return { cells: cells.length, valid: valid.length, coverage: cells.length ? valid.length / cells.length : null, start, peak: valid.length ? Math.max(...valid) : null, exposure: ex };
}

function measurements(x, rep, acc, idx) {
  const d = x.t1 - x.t0, short = d < MIN_RES_S, s = traceStats(rep, x.t0, x.t1), L = [];
  const row = (q, v, st, note = '') => L.push([q, v, st, note]);
  row('Duration', `${f(d, d < 10 ? 3 : 1)} s`, 'M', x.src === 'client' ? 'from client timestamps' : 'from the event times');
  if (short) {
    row('Temperature trajectory', '—', 'R', `the 1 s trace has ${s.cells} cell${s.cells === 1 ? '' : 's'} in this interval${x.lvl === 'infer' ? '; temperature within prefill is below its resolution' : ''}`);
    row('Exposure', '—', 'R', 'exposure is integrated over 1 s cells');
  } else {
    row('Coverage of the 1 s trace', s.coverage == null ? '—' : f(100 * s.coverage, 1) + '%', 'D', `${s.valid} of ${s.cells} cells hold a valid reading`);
    row('Temperature at start', s.start == null ? '—' : f(s.start, 1) + ' °C', 'M', 'latest trace point at or before the start');
    row('Peak', s.peak == null ? '—' : f(s.peak, 1) + ' °C', 'M', 'highest trace point in the interval');
    row('Rise', s.peak != null && s.start != null ? f(s.peak - s.start, 1) + ' °C' : '—', 'D', 'peak minus start');
  }
  if (x.lvl === 'session') {
    row('Exposure, whole session', f(acc?.exposure_session, 1) + ' eq. s', 'D', `HeatSpan, continuous trace, baseline ${f(acc?.baseline_c, 1)} °C`);
    row('Cycling, whole session', f(acc?.cycling_session, 2) + ' eq. cycles', 'D', 'continuous rainflow count');
    row('Cycling held by goals on their own', f(acc?.cycling_goals_isolated, 2), 'D', `${f(100 - (acc?.shortfall_pct ?? NaN), 1)}% of the session total`);
    row('Cycling allocated to goals', f(acc?.cycling_goals_allocated, 2), 'A', 'continuous cycles shared by the windows they cross');
    const e = idx.goal.map(g => g.end?.energy_j).filter(Number.isFinite);
    row('Energy, sum of goals', e.length ? f(e.reduce((a, b) => a + b, 0) / 1000, 1) + ' kJ' : '—', e.length ? 'D' : 'U', 'package energy over each goal, summed; pauses not included');
    row('Goals', String(idx.goal.length), 'M', `${idx.goal.filter(g => g.end?.verified).length} verified successful`);
  } else if (x.lvl === 'goal') {
    const g = x.acc, end = x.end;
    row('Outcome', end ? (end.verified ? 'verified successful' : end.completed ? 'completed, not verified successful' : 'not completed') : '—', 'M', 'the goal verdict');
    row('Exposure, TEG', g ? f(g.exposure, 2) + ' eq. s' : '—', g ? 'D' : 'U', 'HeatSpan, inside the goal window');
    row('Cycling, TCG (on its own)', g ? f(g.cycling_isolated, 3) : '—', g ? 'D' : 'U', 'rainflow inside the goal window');
    row('Cycling, allocated share', g ? f(g.cycling_allocated, 3) : '—', g ? 'A' : 'U', 'its share of the session’s continuous cycles');
    row('Energy', Number.isFinite(end?.energy_j) ? f(end.energy_j / 1000, 2) + ' kJ' : '—', Number.isFinite(end?.energy_j) ? 'M' : 'U', 'package energy over the goal window');
    const nxt = idx.goal.find(o => o.t0 > x.t0), rec = nxt && nxt.t0 < x.t1 + RECOVERY_S;
    const rs = traceStats(rep, x.t1, x.t1 + RECOVERY_S);
    row('Recovery exposure, next 60 s', rec ? '—' : f(rs.exposure, 1) + ' eq. s', rec ? 'U' : 'D', rec ? `the next goal started ${f(nxt.t0 - x.t1, 0)} s later` : 'from the 1 s cells of the recovery window');
  } else if (x.lvl === 'attempt') {
    row('Outcome', x.a?.outcome ?? '—', x.a ? 'M' : 'U', 'how the attempt ended');
    if (!short) row('Exposure in the interval', f(s.exposure, 1) + ' eq. s', 'D', 'difference of the cumulative 1 s exposure; edges rounded to whole cells');
    row('Cycling', '—', 'U', 'cycles do not add across windows; see the goal and its allocated share');
    row('Energy', '—', 'U', 'not released per attempt');
  } else if (x.lvl === 'phase') {
    if (x.p?.tool_name) row('Tool result', x.p.tool_success == null ? '—' : x.p.tool_success ? 'succeeded' : 'failed', x.p.tool_success == null ? 'U' : 'M', '');
    if (x.src === 'replay-run') row('What this is', 'model run', 'M', 'agent phase spans are not in this release; the model run windows are');
    if (!short) row('Exposure in the interval', f(s.exposure, 1) + ' eq. s', 'D', 'observed during the phase, not caused by it alone');
    row('Cycling', '—', 'U', 'cycles do not add across windows');
  } else if (x.lvl === 'call') {
    const c = x.c;
    row('Prompt tokens', c.prompt_tokens ?? '—', c.prompt_tokens != null ? 'M' : 'U');
    row('Output tokens', c.completion_tokens ?? '—', c.completion_tokens != null ? 'M' : 'U');
    row('Time to first token', c.ttft_ms != null ? f(c.ttft_ms, 0) + ' ms' : '—', c.ttft_ms != null ? 'M' : 'U', c.ttft_null_reason || 'client side, includes queueing');
    row('Time per output token', c.tpot_ms != null ? f(c.tpot_ms, 1) + ' ms' : '—', c.tpot_ms != null ? 'D' : 'U', 'decode time over output tokens');
    row('Energy', '—', 'U', 'not released per call');
    row('Finish', c.finish_reason || c.status || '—', c.finish_reason || c.status ? 'M' : 'U');
  } else if (x.lvl === 'infer') {
    row('Source', x.src === 'engine' ? 'engine timing' : 'client timestamps', x.src === 'engine' ? 'M' : 'D', x.src === 'engine' ? (x.ip?.source || '') : 'until the first token includes queueing and prefill');
    if (x.ip?.active_ms != null) row('Active compute', f(x.ip.active_ms, 1) + ' ms', 'M');
    row('Energy', '—', 'U', 'not released per phase');
  }
  return L;
}

export async function observe(arg = '') {
  await loadCampaign();
  const [a0, a1, a2] = String(arg).split('/');
  const sessions = C.sessions.map(s => s.session);
  const sid = sessions.includes(+a0) ? +a0 : (C.figs.fig2_sessions?.[0] && sessions.includes(C.figs.fig2_sessions[0]) ? C.figs.fig2_sessions[0] : sessions[0]);
  const v = $('view');
  v.innerHTML = `<div class="eyebrow">Explore</div><h1>Six levels of observation</h1>
    <p class="lead">One recorded session, from the whole session down to the inference phases of a single model call, on one clock. Select an interval at any level: it is marked on the session trace, the view zooms to it with its surroundings, and every value says how it was obtained.</p>
    <div class="controls"><label>Session <select id="obs">${C.sessions.map(s => `<option value="${s.session}"${s.session === sid ? ' selected' : ''}>s${s.session} · ${esc(s.model)} ${esc(s.precision)} · ${esc(String(s.suite).replace('linear', 'single call'))}</option>`).join('')}</select></label>
    <span class="ob-legend">${Object.keys(STATUS).map(chip).join(' ')}</span></div>
    <div id="ob"><p class="status">Loading the session…</p></div>`;
  $('obs').onchange = () => { location.hash = '#observe/' + $('obs').value; };
  const [rep, A, lv] = await Promise.all([getGz(`${D}replay/s${sid}.json.gz`), getJSON(D + 'accounts.json'), getJSON(`${D}levels/s${sid}.json`)]);
  if (!rep) { $('ob').innerHTML = '<p class="status">No replay for this session in this build.</p>'; return; }
  const acc = A?.rows?.find(r => r.session === sid) || null, idx = buildIntervals(rep, acc, lv);
  const lvlArg = LV[a1] != null ? a1 : 'goal', list = idx[lvlArg];
  let sel = list[Math.min(list.length - 1, Math.max(0, +a2 || 0))] || idx.session[0];
  const n = rep.temp_c.length;
  const status = l => (l === 'phase' && !lv?.agent_phases ? 'model runs only' : l === 'call' && !lv?.model_calls ? 'not in this release' : l === 'infer' ? (lv?.inference_phases?.rows?.length ? 'engine timing' : lv?.model_calls ? 'derived from client timestamps' : 'not in this release') : '');
  $('ob').innerHTML = `<div class="ob-grid"><aside class="ob-levels">${LEVELS.map(([k, name, what], i) => `<button class="ob-lv" data-l="${k}"><span>${i + 1}</span><b>${name}</b><small>${idx[k].length} in this session${status(k) ? ' · ' + status(k) : ''}</small><small class="w">${what}</small></button>`).join('')}</aside>
    <div class="ob-main"><div class="panel chart" id="ob-over"></div><div class="panel chart" id="ob-zoom"></div><div class="panel" id="ob-detail"></div></div></div>`;
  const pick = x => { sel = x; history.replaceState(null, '', `#observe/${sid}/${x.lvl}/${x.i}`); draw(); };
  $('ob').querySelectorAll('.ob-lv').forEach(b => b.onclick = () => { const l = b.dataset.l; const m = (sel.t0 + sel.t1) / 2;
    const c = idx[l].find(x => x.t0 <= m && m <= x.t1) || idx[l].find(x => x.t0 >= sel.t0) || idx[l][0]; if (c) pick(c); });
  const draw = () => {
    $('ob').querySelectorAll('.ob-lv').forEach(b => b.classList.toggle('on', b.dataset.l === sel.lvl));
    $('ob-over').innerHTML = overview(rep, idx, sel, n);
    $('ob-over').querySelector('svg').onclick = e => { const r = e.currentTarget.getBoundingClientRect(), t = (e.clientX - r.left - 46 * r.width / 900) / ((900 - 60) * r.width / 900) * n; const g = idx.goal.find(x => x.t0 <= t && t <= x.t1); if (g) pick(g); };
    $('ob-zoom').innerHTML = zoom(rep, idx, sel);
    $('ob-zoom').querySelectorAll('[data-k]').forEach(el => el.onclick = () => { const [l, i] = el.dataset.k.split(':'); pick(idx[l][+i]); });
    const kids = LEVELS.slice(LV[sel.lvl] + 1).map(([l, name]) => [l, name, idx[l].filter(x => x.t0 >= sel.t0 - 0.01 && x.t1 <= sel.t1 + 0.01)]).filter(k => k[2].length);
    const chain = []; for (let p = sel.parent; p; p = p.parent) chain.unshift(p);
    const M = measurements(sel, rep, acc, idx);
    const gid = sel.gid ?? sel.parent?.gid;
    $('ob-detail').innerHTML = `<div class="ob-path">${[...chain, sel].map(x => x === sel ? `<b>${esc(x.label)}</b>` : `<a href="#observe/${sid}/${x.lvl}/${x.i}" data-k="${x.lvl}:${x.i}">${esc(x.label)}</a>`).join(' › ')}</div>
      <div class="ob-h"><span class="ob-lvname">${LEVELS[LV[sel.lvl]][1]}</span> ${f(sel.t0, 2)} to ${f(sel.t1, 2)} s on the session clock</div>
      <table class="ob-m"><thead><tr><th class="left">Quantity</th><th>Value</th><th class="left">Status</th><th class="left">How</th></tr></thead><tbody>${M.map(([q, val, st, note]) => `<tr><td class="left">${esc(q)}</td><td>${esc(String(val))}</td><td class="left">${chip(st)}</td><td class="left">${esc(note)}</td></tr>`).join('')}</tbody></table>
      ${kids.length ? `<div class="ob-kids"><b>Inside it</b>${kids.map(([l, name, xs]) => `<div><span>${esc(name)}: ${xs.length}</span> ${xs.slice(0, 12).map(x => `<a href="#observe/${sid}/${l}/${x.i}" data-k="${l}:${x.i}">${esc(x.label.replace(/ \(goal \d+(, call \d+)?\)/, ''))}</a>`).join(' · ')}${xs.length > 12 ? ` · and ${xs.length - 12} more` : ''}</div>`).join('')}</div>` : ''}
      <div class="ob-act">${gid != null ? `<a class="btn" href="#replay/goal/${sid}/${gid}">Open the replay at goal ${gid}</a>` : `<a class="btn" href="#replay/session/${sid}">Open the replay</a>`}<a class="btn" href="#boundaries/${sid}">Both accounts of this session</a><button class="btn" id="ob-copy" type="button">Copy the link to this view</button></div>`;
    $('ob-detail').querySelectorAll('[data-k]').forEach(el => el.onclick = e => { e.preventDefault(); const [l, i] = el.dataset.k.split(':'); pick(idx[l][+i]); });
    $('ob-copy').onclick = () => { navigator.clipboard?.writeText(location.href).then(() => { $('ob-copy').textContent = 'Link copied'; }, () => { $('ob-copy').textContent = location.href; }); };
  };
  draw();
}

function path(T, X, Y, a = 0, b = T.length) { let d = '', pen = false; for (let i = Math.max(0, Math.floor(a)); i < Math.min(T.length, Math.ceil(b) + 1); i++) { const c = T[i]; if (c == null) { pen = false; continue; } d += (pen ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(c).toFixed(1); pen = true; } return d; }

function overview(rep, idx, sel, n) {
  const W = 900, H = 120, l = 46, r = 14, lo = 35, hi = 100, X = t => l + t / n * (W - l - r), Y = c => H - 18 - (c - lo) / (hi - lo) * (H - 28);
  const g = idx.goal.map(x => `<rect x="${X(x.t0)}" y="6" width="${Math.max(1, X(x.t1) - X(x.t0))}" height="${H - 24}" fill="var(--good)" fill-opacity=".09"/>`).join('');
  const pad = Math.max(15, (sel.t1 - sel.t0) * 0.6), z0 = Math.max(0, sel.t0 - pad), z1 = Math.min(n, sel.t1 + pad);
  return `<b>Session s${rep.session}: the whole recording</b> <small class="status">click a goal to select it; the box marks the zoomed view below</small>
    <svg class="hg-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="session trace">${g}
    <path d="${path(rep.temp_c, X, Y)}" fill="none" stroke="var(--exposure,var(--hot))" stroke-width="1.1"/>
    <rect x="${X(z0)}" y="4" width="${Math.max(2, X(z1) - X(z0))}" height="${H - 20}" fill="none" stroke="var(--cool)" stroke-width="1.6"/>
    <rect x="${X(sel.t0)}" y="4" width="${Math.max(1.5, X(sel.t1) - X(sel.t0))}" height="${H - 20}" fill="var(--cool)" fill-opacity=".25"/>
    ${[0, .25, .5, .75, 1].map(p => `<text x="${X(p * n)}" y="${H - 3}" text-anchor="${p === 0 ? "start" : p === 1 ? "end" : "middle"}" style="font-size:10.5px;fill:var(--sub)">${f(p * n / 60, 0)} min</text>`).join('')}</svg>`;
}

function zoom(rep, idx, sel) {
  const n = rep.temp_c.length, pad = Math.max(15, (sel.t1 - sel.t0) * 0.6), z0 = Math.max(0, sel.t0 - pad), z1 = Math.min(n, sel.t1 + pad);
  const W = 900, top = 150, lane = 22, H = top + LEVELS.length * lane + 26, l = 120, r = 14;
  const X = t => l + (t - z0) / ((z1 - z0) || 1) * (W - l - r);
  const vis = [...rep.temp_c.slice(Math.floor(z0), Math.ceil(z1) + 1)].filter(v => v != null);
  const lo = Math.floor((vis.length ? Math.min(...vis) : 40) - 2), hi = Math.ceil((vis.length ? Math.max(...vis) : 90) + 2), Y = c => top - 14 - (c - lo) / ((hi - lo) || 1) * (top - 30);
  const lanes = LEVELS.map(([k, name], i) => {
    const y = top + i * lane, xs = idx[k].filter(x => x.t1 >= z0 && x.t0 <= z1);
    const col = { session: 'var(--sub)', goal: 'var(--good)', attempt: 'var(--energy)', phase: 'var(--agent)', call: 'var(--cool)', infer: 'var(--cycling,var(--copper))' }[k];
    return `<text x="${l - 8}" y="${y + 15}" text-anchor="end" style="font-size:11.5px;fill:var(--sub)">${i + 1} ${name}</text>` +
      xs.map(x => { const a = Math.max(l, X(x.t0)), b = Math.min(W - r, X(x.t1)), on = x === sel, fill = x.ph === 'decode' ? 'var(--energy)' : col;
        return `<rect data-k="${k}:${x.i}" x="${a}" y="${y + 3}" width="${Math.max(1.5, b - a)}" height="${lane - 6}" rx="2" fill="${fill}" fill-opacity="${on ? .95 : .45}" stroke="${on ? 'var(--ink)' : 'none'}" stroke-width="1.5" style="cursor:pointer"><title>${esc(x.label)}: ${f(x.t0, 2)} to ${f(x.t1, 2)} s (${f(x.t1 - x.t0, x.t1 - x.t0 < 10 ? 2 : 0)} s)</title></rect>`; }).join('');
  }).join('');
  const short = sel.t1 - sel.t0 < MIN_RES_S;
  return `<b>Zoomed: ${f(z0, 0)} to ${f(z1, 0)} s</b> <small class="status">the selected interval with its surroundings; click any bar to select it${short ? '; this interval is shorter than the 1 s trace can resolve, so the trace above it shows the surrounding cells only' : ''}</small>
    <svg class="hg-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="zoomed trace and levels">
    <rect x="${X(sel.t0)}" y="8" width="${Math.max(1.5, X(sel.t1) - X(sel.t0))}" height="${top - 22 + LEVELS.length * lane}" fill="var(--cool)" fill-opacity=".12"/>
    <path d="${path(rep.temp_c, X, Y, z0, z1)}" fill="none" stroke="var(--exposure,var(--hot))" stroke-width="1.6"/>
    ${rep.temp_c.slice(Math.floor(z0), Math.ceil(z1) + 1).map((c, j) => c == null || (z1 - z0) > 240 ? '' : `<circle cx="${X(Math.floor(z0) + j)}" cy="${Y(c)}" r="1.8" fill="var(--exposure,var(--hot))"/>`).join('')}
    <text x="${l - 8}" y="${Y(hi - 2) + 4}" text-anchor="end" style="font-size:10.5px;fill:var(--sub)">${hi - 2} °C</text><text x="${l - 8}" y="${Y(lo + 2) + 4}" text-anchor="end" style="font-size:10.5px;fill:var(--sub)">${lo + 2} °C</text>
    ${lanes}
    <text x="${l}" y="${H - 6}" style="font-size:10.5px;fill:var(--sub)">${f(z0, 0)} s</text><text x="${W - r}" y="${H - 6}" text-anchor="end" style="font-size:10.5px;fill:var(--sub)">${f(z1, 0)} s</text></svg>`;
}
