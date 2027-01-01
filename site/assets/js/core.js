// Data loading, the thermal arithmetic and the comparisons. Every number on the site comes from here.

export const S = { goals: [], all: [], kept: [], byId: new Map(), meta: {}, consts: {}, values: {}, sessions: null, physics: null, tegKey: 'teg', machine: 'all', machines: {} };
// exposure at another activation energy (0.5 or 0.9 eV): the leaderboard's sensitivity selector
export function setEa(k) { S.tegKey = k; }
export function setMachine(m) { S.machine = m; S.kept = S.all.filter(g => m === 'all' || g.machine === m); }

const cache = new Map();
export async function json(path, optional = false) {
  if (cache.has(path)) return cache.get(path);
  const p = fetch(path).then(r => { if (!r.ok) { if (optional) return null; throw new Error('missing ' + path); } return r.json(); })
    .catch(e => { if (optional) return null; throw e; });
  cache.set(path, p);
  return p;
}

export async function loadCore() {
  const d = await json('data/goals.json');
  S.meta = { version: d.version, built: d.built, machine: d.machine };
  S.consts = d.constants;
  S.goals = d.goals.map(r => Object.fromEntries(d.keys.map((k, i) => [k, r[i]])));
  for (const g of S.goals) { g.reason = g.reason || ''; g.teg_cost = g.teg; g.tcg_cost = g.tcg; if (g.reliable === 0) { g.teg = null; g.tcg = null; } }   // costs use the measured value; heat statistics leave unreliable goals out
  S.byId = new Map(S.goals.map(g => [g.id, g]));
  S.all = S.goals.filter(g => !g.reason); S.kept = S.all;
  S.machines = d.machines || {};
  S.values = (await json('data/paper_values.json', true)) || {};
}
export const loadSessions = async () => S.sessions ??= await json('data/sessions.json', true);
export const loadPhysics = async () => S.physics ??= await json('data/physics.json', true);
export const loadTrace = id => json(`data/traces/g${id}.json`, true);
// full-resolution hottest-sensor samples, delta encoded in the trace file (ms and 0.1 C steps)
export function rawOf(tr) {
  const r = tr?.raw; if (!r) return null;
  const ts = [r.t0_ms / 1000], T = [r.T0_dC / 10];
  for (let i = 0; i < r.dt_ms.length; i++) { ts.push(ts[i] + r.dt_ms[i] / 1000); T.push(T[i] + r.dT_dC[i] / 10); }
  return { ts, T };
}

// ---------- helpers
export const sum = a => a.reduce((p, q) => p + (q ?? 0), 0);
export const mean = a => { const v = a.filter(x => x != null && isFinite(x)); return v.length ? sum(v) / v.length : null; };
export function quantile(a, q) { const s = a.filter(v => v != null && isFinite(v)).sort((x, y) => x - y); if (!s.length) return null; const i = (s.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i); return s[lo] + (s[hi] - s[lo]) * (i - lo); }
export const median = a => quantile(a, 0.5);
export function group(rows, f) { const m = new Map(); for (const r of rows) { const k = f(r); if (!m.has(k)) m.set(k, []); m.get(k).push(r); } return m; }
export function intersect(sets) { return sets.length ? new Set([...sets[0]].filter(k => sets.every(s => s.has(k)))) : new Set(); }
export const esc = v => String(v ?? '—').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function fmt(v, d = 0) { if (v == null || !isFinite(v)) return '—'; const s = Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d }); return (v < 0 ? '−' : '') + s; }
export function signed(v, d = 0) { if (v == null || !isFinite(v)) return '—'; return (v > 0 ? '+' : '') + fmt(v, d); }
export const cfgName = g => g.model + ' · ' + g.engine;
export const rowKey = g => g.model + ' · ' + g.engine + ' · ' + g.wf;
export const wfLabel = w => w === 'agentic' ? 'agent' : 'single call';
export const tasksOf = gs => new Set(gs.map(g => g.task));

// ---------- the thermal arithmetic (same rules as the paper; constants come from goals.json)
// AF(T) = exp(Ea/k (1/T0 - 1/T)), T in kelvin, AF(T0) = 1; TEG = integral of AF(T) - AF(Tb) over the window,
// trapezoid between neighboring samples, intervals longer than max_gap_s left out.
// Boltzmann constant in eV/K, the value pinned in HeatSpan (params.KB_EV_PER_K)
export const KB_EV_PER_K = 8.617333262e-5;
export function af(c, ea = S.consts.ea_ev) { const k = KB_EV_PER_K, T0 = S.consts.t0_c + 273.15; return Math.exp(ea / k * (1 / T0 - 1 / (c + 273.15))); }
export function teg(t, T, { ea = S.consts.ea_ev, tb = S.consts.baseline_c, gap = S.consts.max_gap_s, from = -Infinity, to = Infinity } = {}) {
  const base = af(tb, ea); let s = 0, miss = 0;
  for (let i = 1; i < t.length; i++) {
    if (t[i] <= from || t[i - 1] >= to) continue;
    const dt = t[i] - t[i - 1];
    if (dt > gap + GAP_EPS) { miss += dt; continue; }
    s += dt * ((af(T[i], ea) - base) + (af(T[i - 1], ea) - base)) / 2;
  }
  return { teg: s, missing: miss };
}

// Reference goal exposure, the rule the published values use (partition.midpoint.v1): an interval belongs to the goal
// when its midpoint lies in [from, to); intervals longer than the gap limit are excluded and counted as missing.
export const TEG_RULE = 'partition.midpoint.v1';
// gaps up to the limit count; GAP_EPS absorbs float error, so an interval of exactly 2 s is never read as 2.0000000000000036
export const GAP_EPS = 1e-6;
export function tegRef(t, T, { ea = S.consts.ea_ev, tb = S.consts.baseline_c, gap = S.consts.max_gap_s, from = -Infinity, to = Infinity } = {}) {
  const base = af(tb, ea); let s = 0, miss = 0, used = 0, bad = 0;
  for (let i = 1; i < t.length; i++) {
    const dt = t[i] - t[i - 1], mid = (t[i] + t[i - 1]) / 2;
    if (!Number.isFinite(dt) || dt <= 0) { bad++; continue; }
    if (mid < from || mid >= to) continue;
    if (dt > gap + GAP_EPS) { miss += dt; continue; }
    if (!Number.isFinite(T[i]) || !Number.isFinite(T[i - 1])) { miss += dt; continue; }
    s += dt * ((af(T[i - 1], ea) + af(T[i], ea)) / 2 - base); used += dt;
  }
  return { teg: s, missing: miss, covered: used, invalid: bad };
}

// ---------- scoring a set of goals: each task counts once (mean over its repeated goals)
export function score(gs) {
  const ts = [...group(gs, g => g.task).values()];
  const avg = (a, k) => mean(a.map(g => g[k === 'teg' ? S.tegKey : k]));
  const judged = ts.map(t => t.filter(g => g.correct != null)).filter(t => t.length);
  const tegSum = sum(ts.map(t => avg(t, 'teg')));
  const tegJudged = sum(judged.map(t => avg(t, 'teg')));
  const ok = sum(judged.map(t => avg(t, 'correct')));
  const comp = sum(ts.map(t => avg(t, 'completed')));
  const eSum = sum(ts.map(t => avg(t, 'energy_j'))), eJudged = sum(judged.map(t => avg(t, 'energy_j')));
  return {
    n: gs.length, tasks: ts.length, completed: sum(gs.map(g => g.completed)), judged: gs.filter(g => g.correct != null).length,
    correct: sum(gs.map(g => g.correct === 1 ? 1 : 0)),
    tegPerGoal: ts.length ? tegSum / ts.length : null, tegJudged, judgedTasks: judged.length,
    tegPerCompleted: comp ? tegSum / comp : null,
    ...(gs.some(g => g.in_cost_scope != null) ? (() => { const E = gs.filter(g => g.in_cost_scope === 1), n = E.filter(g => g.correct === 1).length;
      return { tesg: n ? sum(E.map(g => g.teg_cost ?? 0)) / n : null, tcsg: n ? sum(E.map(g => g.tcg_cost ?? 0)) / n : null, epsg: n ? sum(E.map(g => g.energy_j ?? 0)) / n : null, costN: E.length, costS: n }; })() : { tesg: ok ? tegJudged / ok : null, epsg: ok ? eJudged / ok : null }),
    tesg_old: ok ? tegJudged / ok : null,
    epsg_old: ok ? eJudged / ok : null, epcg: comp ? eSum / comp : null,
    success: judged.length ? 100 * ok / judged.length : null,
    peak: median(gs.map(g => g.peak)), start: median(gs.map(g => g.start)), rise: median(gs.map(g => g.rise)),
    rate: median(gs.map(g => g.rate)), attempts: mean(gs.map(g => g.attempts)), t85: mean(gs.map(g => g.t85)), energy: mean(gs.map(g => g.energy_j)),
    hotShare: gs.length ? 100 * gs.filter(g => g.t85 > 0).length / gs.length : null,
    seconds: mean(gs.map(g => g.seconds))
  };
}
export function lever(fa, fb, pool = S.kept) {
  const A = pool.filter(fa), B = pool.filter(fb), T = intersect([tasksOf(A), tasksOf(B)]);
  const a = score(A.filter(g => T.has(g.task))), b = score(B.filter(g => T.has(g.task)));
  const pct = (x, y) => x && y ? 100 * (y / x - 1) : null;
  return { a, b, tasks: T.size, tegChange: pct(a.tegPerGoal, b.tegPerGoal), tesgChange: pct(a.tesg, b.tesg), energyChange: pct(a.energy, b.energy) };
}
export function leaderboardRows({ matched = true, filter = () => true, pool = S.kept } = {}) {
  const P = pool.filter(filter);
  const rows = [...group(P, rowKey)].map(([name, gs]) => ({ name, gs, wf: gs[0].wf, model: gs[0].model, engine: gs[0].engine }));
  const common = new Map(['linear', 'agentic'].map(w => [w, intersect(rows.filter(r => r.wf === w).map(r => tasksOf(r.gs)))]));
  return rows.map(r => { const sub = matched ? r.gs.filter(g => common.get(r.wf).has(g.task)) : r.gs; return { ...r, ...score(sub), common: common.get(r.wf).size }; });
}

// least squares line
export function fit(xs, ys) {
  const P = xs.map((x, i) => [x, ys[i]]).filter(([x, y]) => isFinite(x) && isFinite(y));
  const n = P.length, mx = mean(P.map(p => p[0])), my = mean(P.map(p => p[1]));
  let sxy = 0, sxx = 0, syy = 0;
  for (const [x, y] of P) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; syy += (y - my) ** 2; }
  const k = sxy / sxx; return { k, c: my - k * mx, r2: (sxy * sxy) / (sxx * syy), n };
}

// signature entries (order of the radar chart and Table I of the paper)
export const SIG = [
  ['start', 'Start', '°C'], ['peak', 'Peak', '°C'], ['rise', 'Rise', '°C'], ['rate', 'Heating rate', '°C/s'],
  ['t85', 'Time at or above 85 °C', 's'], ['t92', 'Time at or above 92 °C', 's'], ['teg', 'TEG', 'eq. s'], ['tcg', 'TCG', 'eq. cycles'],
  ['swing', 'Largest swing', '°C'], ['attempts', 'Attempts', ''], ['fall', 'Recovery fall', '°C'], ['rexp', 'Recovery exposure', 'eq. s']].filter(([k]) => !S.goals.length || S.goals.some(g => g[k] != null));
