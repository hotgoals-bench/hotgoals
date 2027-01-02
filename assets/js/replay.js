// Replays: a recorded session plays back as it happened. Temperature, events and power come from the
// per-session replay file; exposure and closed cycles are the thermal library's per-interval output, so the
// browser only accumulates what was recorded. Gaps stay gaps. Counters at the end of a window equal the
// goal's released values (parity test in tests/test_site.py).
import { C, D, loadCampaign, getGz, getJSON, esc, f, tempColor, OUTCOME, reduced, sel } from './kit.js';

const $ = id => document.getElementById(id);
const SPEEDS = [1, 10, 60, 300];
const LANES = [['goal', 'Goals'], ['attempt', 'Attempts'], ['call', 'Model runs and calls'], ['tool', 'Tools, waits, pauses'], ['guard', 'Guard']];
const laneOf = e => ({ goal_start: 'goal', goal_end: 'goal', attempt: 'attempt', retry: 'attempt', prefill: 'call', decode: 'call', run: 'call', tool: 'tool', rest: 'tool', gate_wait: 'tool', guard_stop: 'guard', guard_resume: 'guard' }[e.kind]);
const EVC = { run: '#3d8bd9', prefill: '#8b6cf0', decode: '#3d8bd9', tool: '#33c3d6', rest: '#5b7bb5', gate_wait: '#5b7bb5', retry: '#e0a83a', attempt: '#9db0d6', guard_stop: '#e8423a', guard_resume: '#2fb57c', session_start: '#9db0d6', session_end: '#9db0d6' };

// windows for each level: [t0, t1, label]
// weight of one cycle: the library's own when given, else (range/10)^2 with a half cycle counting 0.5
export const cw = c => c.w != null ? c.w : (c.range_c / 10) ** 2 * (c.half ? 0.5 : 1);
export function windowsOf(rep, level) {
  const ev = rep.events, n = rep.temp_c.length;
  const goalEnds = new Map(ev.filter(e => e.kind === 'goal_end').map(e => [e.goal_id, e]));
  if (level === 'session') return [[0, n, `Session ${rep.session}`]];
  if (level === 'goal') return ev.filter(e => e.kind === 'goal_start').map(e => [e.t, goalEnds.get(e.goal_id)?.t ?? n, `Goal ${e.goal_id}`, e.goal_id]);
  if (level === 'attempt') { const at = ev.filter(e => e.kind === 'attempt'); return at.map((e, i) => { const nx = at[i + 1]; const end = Math.min(nx && nx.goal_id === e.goal_id ? nx.t : Infinity, goalEnds.get(e.goal_id)?.t ?? n); return [e.t, end, `Goal ${e.goal_id} · ${e.label}`, e.goal_id]; }); }
  // model runs and calls carry no goal id in the replay: their goal is the goal window that contains them
  const gw = ev.filter(e => e.kind === 'goal_start').map(e => [e.t, goalEnds.get(e.goal_id)?.t ?? n, e.goal_id]);
  const goalAt = (e) => e.goal_id ?? (gw.find(([a, b]) => e.t >= a - 0.5 && e.t <= b + 0.5) || [])[2];
  if (level === 'run') return ev.filter(e => e.kind === 'run').map((e, i) => { const g = goalAt(e); return [e.t, e.end, `Model run ${i + 1}` + (g != null ? ` (goal ${g})` : ''), g]; });
  if (level === 'call') { const p = ev.filter(e => e.kind === 'prefill'); return p.map((e, i) => { const d = ev.find(x => x.kind === 'decode' && x.t === e.end && x.goal_id === e.goal_id); const g = goalAt(e); return [e.t, d ? d.end : e.end, `Call ${i + 1}` + (g != null ? ` (goal ${g})` : '') + ': prefill and decode', g]; }); }
  return [[0, n, 'all']];
}

export class Replay {
  constructor(host, rep, win, { onTick } = {}) {
    this.rep = rep; this.host = host; this.onTick = onTick; this.speed = 10; this.playing = false; this.loop = false;
    this.setWindow(win);
    host.innerHTML = `<canvas aria-label="replay of ${esc(win[2])}" role="img" tabindex="0"></canvas><div class="hg-now" aria-live="polite"></div><div class="hg-ctr"></div>`;
    this.cv = host.querySelector('canvas'); this.now = host.querySelector('.hg-now'); this.ctr = host.querySelector('.hg-ctr');
    this.cv.addEventListener('pointerdown', e => this.scrubAt(e)); this.cv.addEventListener('pointermove', e => { if (e.buttons) this.scrubAt(e); });
    new ResizeObserver(() => { this.bg = null; this.draw(); }).observe(this.cv);
    this.vis = true; new IntersectionObserver(es => { this.vis = es[0].isIntersecting; }).observe(this.cv);
  }
  setWindow(win) {
    const [a, b] = win, ctx = Math.round((b - a) * 0.15) + 10;
    this.win = win; this.w0 = a; this.w1 = b;
    this.v0 = Math.max(0, a - (win[3] ? ctx : 0)); this.v1 = Math.min(this.rep.temp_c.length, b + (win[3] ? ctx : 0)); // view with context
    this.t = this.w0; this.bg = null;
    if (reduced()) this.t = this.w1;
  }
  get len() { return this.w1 - this.w0; }
  scrubAt(e) { const r = this.cv.getBoundingClientRect(); const x = (e.clientX - r.left) / r.width; this.seek(this.v0 + x * (this.v1 - this.v0)); }
  seek(t) { this.t = Math.max(this.w0, Math.min(this.w1, t)); this.draw(); this.onTick?.(this); }
  play() { if (this.playing) return; this.playing = true; let last = performance.now();
    const step = now => { if (!this.playing) return; const dt = (now - last) / 1000; last = now;
      if (this.vis) { this.t += dt * this.speed; if (this.t >= this.w1) { if (this.loop) this.t = this.w0; else { this.t = this.w1; this.playing = false; } } this.draw(); this.onTick?.(this); }
      if (this.playing) requestAnimationFrame(step); };
    requestAnimationFrame(step); }
  pause() { this.playing = false; }
  events() { return this.rep.events.filter(e => e.t >= this.w0 && e.t <= this.w1); }
  stepEvent(dir) { const ts = [...new Set(this.events().map(e => e.t))].sort((a, b) => a - b); const cur = this.t; const nx = dir > 0 ? ts.find(x => x > cur + 1e-6) : ts.reverse().find(x => x < cur - 1e-6); if (nx != null) this.seek(nx); }
  // counters over [w0, t]
  counters() {
    // whole cells: a window starting at 702.3 s counts from cell 703, so the counter is 0 at the window start
    // samples k with w0 <= k < t are counted; cumulative arrays are inclusive of their index
    const r = this.rep, i = Math.min(Math.ceil(this.w1) - 1, Math.ceil(this.t) - 1), i0 = Math.ceil(this.w0) - 1, iNow = Math.min(r.temp_c.length - 1, Math.floor(this.t));
    const cum = (arr, j) => j < 0 ? 0 : arr[Math.min(arr.length - 1, j)] ?? 0;
    const ev0 = r.events.filter(e => e.t >= this.w0 && e.t <= this.t);
    const ended = ev0.filter(e => e.kind === 'goal_end');
    // per second exposure from the thermal library; without it the counter steps at each goal's end
    let teg = r.exposure_cum ? cum(r.exposure_cum, i) - cum(r.exposure_cum, i0) : ended.reduce((s, e) => s + (r.goal_values?.[e.goal_id]?.teg ?? 0), 0);
    const en = r.energy_cum_j ? cum(r.energy_cum_j, i) - cum(r.energy_cum_j, i0) : ended.reduce((s, e) => s + (e.energy_j || 0), 0);
    const cyc = r.cycles.filter(c => c.t_open >= this.w0 && c.t_close <= this.w1 && c.t_close <= this.t);
    let tcg = cyc.reduce((s, c) => s + cw(c), 0);
    // at the end of a goal window the counters show the goal's released values exactly (parity with the leaderboard)
    const gv = this.win[3] != null && this.t >= this.w1 - 1e-9 ? r.goal_values?.[this.win[3]] : null;
    if (gv) { if (gv.teg != null) teg = gv.teg; if (gv.tcg != null) tcg = gv.tcg; }
    let above = 0; for (let k = this.w0; k <= i; k++) if (r.temp_c[k] > 85) above++;
    const ev = ev0;
    const tok = ev.filter(e => e.kind === 'decode' && e.end <= this.t + 1e-9).reduce((s, e) => s + (e.tokens || 0), 0);
    const ends = ev.filter(e => e.kind === 'goal_end');
    return { teg, tcg, above, en, tok, done: ends.filter(e => e.completed).length, ver: ends.filter(e => e.verified).length, temp: r.temp_c[iNow], pw: (r.power_w || [])[iNow] };
  }
  background(W, H, dpr) {
    const r = this.rep, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
    const top = 18 * LANES.length * dpr + 6 * dpr, pw = 46 * dpr, plot = [top, H - pw - 18 * dpr];
    const X = t => (t - this.v0) / (this.v1 - this.v0) * W, lo = 38, hi = Math.max(97, ...r.temp_c.slice(this.v0, this.v1).filter(x => x != null)) + 1;
    const Y = c => plot[1] - (c - lo) / (hi - lo) * (plot[1] - plot[0]);
    g.fillStyle = 'rgba(61,139,217,.10)'; g.fillRect(X(this.w0), plot[0], X(this.w1) - X(this.w0), plot[1] - plot[0]);
    for (const [y, c] of [[r.gate_c, '#33c3d6'], [85, '#fdae61'], [r.stop_c, '#e0a83a'], [r.ceiling_c, '#e8423a']]) if (y) { g.strokeStyle = c; g.setLineDash([5 * dpr, 4 * dpr]); g.lineWidth = dpr; g.beginPath(); g.moveTo(0, Y(y)); g.lineTo(W, Y(y)); g.stroke(); g.setLineDash([]); g.fillStyle = c; g.font = `${10 * dpr}px Manrope`; g.fillText(`${y} °C`, W - 40 * dpr, Y(y) - 3 * dpr); }
    g.lineWidth = 2 * dpr; g.lineCap = 'round';
    for (let k = this.v0 + 1; k < this.v1; k++) { const a = r.temp_c[k - 1], b = r.temp_c[k]; if (a == null || b == null) continue; g.strokeStyle = tempColor((a + b) / 2); g.beginPath(); g.moveTo(X(k - 1), Y(a)); g.lineTo(X(k), Y(b)); g.stroke(); }
    for (const [a, d] of r.gaps || []) if (a + d >= this.v0 && a <= this.v1) { g.fillStyle = 'rgba(224,168,58,.28)'; g.fillRect(X(a), plot[0], Math.max(2 * dpr, X(a + d) - X(a)), plot[1] - plot[0]); g.fillStyle = '#e0a83a'; g.font = `${10 * dpr}px Manrope`; g.fillText(`gap ${d} s`, X(a) + 2 * dpr, plot[0] + 12 * dpr); }
    // lanes
    const ev = r.events.filter(e => (e.end ?? e.t) >= this.v0 && e.t <= this.v1);
    LANES.forEach(([k, lab], li) => { const y = li * 18 * dpr + 3 * dpr;
      for (const e of ev.filter(e => laneOf(e) === k)) {
        if (e.kind === 'goal_start') { const end = r.events.find(x => x.kind === 'goal_end' && x.goal_id === e.goal_id); g.fillStyle = end ? OUTCOME[end.verified ? 'verified' : end.completed ? 'completed' : 'failed'] : '#9db0d6'; g.fillRect(X(e.t), y + 2 * dpr, Math.max(2 * dpr, X(end ? end.t : e.t + 1) - X(e.t)), 11 * dpr); continue; }
        if (e.kind === 'goal_end') continue;
        g.fillStyle = EVC[e.kind] || '#9db0d6';
        if (e.end != null) g.fillRect(X(e.t), y + 3 * dpr, Math.max(1.5 * dpr, X(e.end) - X(e.t)), 9 * dpr); else g.fillRect(X(e.t) - dpr, y + 1 * dpr, 2 * dpr, 13 * dpr);
      } });
    // lane labels last, on a backing so bars never hide them
    g.font = `${9.5 * dpr}px Manrope`;
    LANES.forEach(([, lab], li) => { const y = li * 18 * dpr + 3 * dpr, tw = g.measureText(lab).width; g.fillStyle = 'rgba(11,16,32,.78)'; g.fillRect(1 * dpr, y + 1 * dpr, tw + 6 * dpr, 13 * dpr); g.fillStyle = '#c7d4f2'; g.fillText(lab, 4 * dpr, y + 11 * dpr); });
    // power
    const pw_ = (r.power_w || []).slice(this.v0, this.v1).filter(x => x != null), pmax = Math.max(...pw_, 1), py = H - 16 * dpr;
    g.strokeStyle = '#33c3d6'; g.lineWidth = 1.2 * dpr; g.beginPath(); let pen = false;
    for (let k = this.v0; k < this.v1 && pw_.length; k++) { const p = r.power_w[k]; if (p == null) { pen = false; continue; } const x = X(k), y = py - p / pmax * (pw - 6 * dpr); pen ? g.lineTo(x, y) : g.moveTo(x, y); pen = true; } g.stroke();
    g.fillStyle = '#33c3d6'; g.font = `${9.5 * dpr}px Manrope`; g.fillText(pw_.length ? `package power (max ${f(pmax, 0)} W)` : 'package power not in this release', 3 * dpr, H - 3 * dpr);
    return { cv, X, Y, plot };
  }
  draw() {
    const cv = this.cv; if (!cv) return; const dpr = devicePixelRatio || 1, W = Math.round(cv.clientWidth * dpr), H = Math.round(cv.clientHeight * dpr);
    if (!W || !H) return; if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; this.bg = null; }
    this.bg ??= this.background(W, H, dpr);
    const g = cv.getContext('2d'), { X, Y, plot } = this.bg, xt = X(this.t);
    g.clearRect(0, 0, W, H); g.globalAlpha = .28; g.drawImage(this.bg.cv, 0, 0); g.globalAlpha = 1;
    g.save(); g.beginPath(); g.rect(0, 0, xt, H); g.clip(); g.drawImage(this.bg.cv, 0, 0); g.restore();
    // cycles: closed arcs appear when they close; open half cycles dashed until they close
    for (const c of this.rep.cycles) { if (c.t_open < this.v0 || c.t_open > this.t || c.t_close > this.v1) continue;
      const closed = c.t_close <= this.t, x0 = X(c.t_open), x1 = X(closed ? c.t_close : this.t), r = Math.max(1, (x1 - x0) / 2);
      g.strokeStyle = tempColor(60 + c.range_c * 1.5); g.lineWidth = (closed ? 2 : 1.2) * dpr; g.setLineDash(closed && !c.half ? [] : [3 * dpr, 3 * dpr]);
      g.beginPath(); g.ellipse((x0 + x1) / 2, plot[0] + 2 * dpr, r, Math.min(r, 16 * dpr), 0, 0, Math.PI); g.stroke(); g.setLineDash([]); }
    g.strokeStyle = '#f0c14b'; g.lineWidth = 1.5 * dpr; g.beginPath(); g.moveTo(xt, 0); g.lineTo(xt, H); g.stroke();
    const k = this.counters();
    if (k.temp != null) { g.fillStyle = tempColor(k.temp); g.beginPath(); g.arc(xt, Y(k.temp), 4.5 * dpr, 0, 7); g.fill(); }
    const cur = this.rep.events.filter(e => e.t <= this.t && (e.end ?? e.t + 1) > this.t && e.kind !== 'run').map(e => e.label);
    this.now.textContent = `t = ${f(this.t - this.w0, 0)} s of ${f(this.len, 0)} s · ${k.temp == null ? 'no sample (gap)' : f(k.temp, 1) + ' °C'} · ${k.pw == null ? '' : f(k.pw, 0) + ' W'} ${cur.length ? '· ' + cur.join(', ') : ''}`;
    const gv = this.win?.[3] != null ? this.rep.goal_values?.[this.win[3]] : null;
    this.ctr.innerHTML = [['TEG so far', f(k.teg, 1), gv?.teg != null ? `eq. s · ${f(gv.teg, 1)} at the end` : 'eq. s'], ['TCG', f(k.tcg, 2), 'eq. 10 °C cycles'], ['Above 85 °C', f(k.above, 0), 's'], ['Energy', f(k.en / 1000, 2), 'kJ'], ['Tokens', f(k.tok, 0), ''], ['Completed', k.done, 'goals'], ['Verified', k.ver, 'goals']].map(([a, b, c]) => `<div><small>${a}</small><b>${b}</b> <small style="display:inline">${c}</small></div>`).join('');
  }
}

// controller: one or two replays on a shared clock (relative to each window's start)
export function controls(host, players, { title = '' } = {}) {
  const bar = document.createElement('div'); bar.className = 'bar';
  bar.innerHTML = `<button data-a="prev" aria-label="previous event">⏮</button><button data-a="play" aria-label="play or pause">▶</button><button data-a="next" aria-label="next event">⏭</button>
    <input type="range" min="0" max="1000" value="0" aria-label="scrub">
    <span class="speeds">${SPEEDS.map((s, i) => `<button data-s="${s}" class="${s === 10 ? 'on' : ''}" aria-label="speed ${s} times (key ${i + 1})">${s}×</button>`).join('')}</span>
    <label><input type="checkbox" data-a="loop"> loop window</label>`;
  host.prepend(bar);
  const L = Math.max(...players.map(p => p.len)), rng = bar.querySelector('input[type=range]'), pb = bar.querySelector('[data-a=play]');
  const sync = src => { const rel = src.t - src.w0; players.forEach(p => { if (p !== src) { p.t = Math.min(p.w1, p.w0 + rel); p.draw(); } }); rng.value = Math.round(1000 * rel / L); if (!src.playing) pb.textContent = '▶'; };
  players.forEach(p => p.onTick = sync);
  pb.onclick = () => { const on = !players[0].playing; players.forEach(p => on ? p.play() : p.pause()); pb.textContent = on ? '⏸' : '▶'; };
  bar.querySelector('[data-a=prev]').onclick = () => { players[0].stepEvent(-1); };
  bar.querySelector('[data-a=next]').onclick = () => { players[0].stepEvent(1); };
  rng.oninput = () => { const rel = rng.value / 1000 * L; players.forEach(p => p.seek(p.w0 + rel)); };
  bar.querySelectorAll('[data-s]').forEach(b => b.onclick = () => { players.forEach(p => p.speed = +b.dataset.s); bar.querySelectorAll('[data-s]').forEach(x => x.classList.toggle('on', x === b)); });
  bar.querySelector('[data-a=loop]').onchange = e => players.forEach(p => p.loop = e.target.checked);
  host.addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    if (e.key === ' ') { e.preventDefault(); pb.click(); } else if (e.key === 'ArrowRight') { e.preventDefault(); players[0].stepEvent(1); } else if (e.key === 'ArrowLeft') { e.preventDefault(); players[0].stepEvent(-1); }
    else if (/^[1-4]$/.test(e.key)) bar.querySelectorAll('[data-s]')[+e.key - 1].click();
  });
  players.forEach(p => p.draw());
}

// ---------- the Replay tab: #replay/<level>/<session>[/<goal>] or #replay/pair/<s1>:<g1>,<s2>:<g2>
export async function replayView(arg) {
  await loadCampaign();
  const v = $('view'), parts = (arg || '').split('/');
  // with no address the replay opens on the hottest session, whole session, so the first view is a full recording
  let level = parts[0] || 'session';
  if (level === 'pair' || level === 'fig1' || level === 'fig2' || level === 'rounds') return sideBySide(level, parts.slice(1).join('/'));
  const hottest = [...C.sessions].sort((a, b) => (b.peak ?? -1) - (a.peak ?? -1))[0]?.session, sid = +parts[1] || hottest || C.sessions[0]?.session, gid = +parts[2] || null, bmode = parts[3] === 'session' ? 'session' : 'goal';
  // an optional t=<seconds> segment opens the player at that session time (used by the cycle inspector)
  let tSeek = (parts.find(x => /^t=\d/.test(x)) || '').slice(2); tSeek = tSeek === '' ? null : +tSeek;
  v.innerHTML = `<div class="eyebrow">Replay</div><h1>Play a recording back</h1><p class="lead">The hottest-sensor trace advances with the cursor; goals, attempts, model calls (prefill and decode), tools, rests and guard stops run above it; package power below. Counters accumulate as it plays and rainflow cycles appear the moment they close. Keyboard: space, arrows, 1 to 4 for speed.</p>
    <div class="controls">${sel('rl', 'Level', { session: 'Session', goal: 'Goal', attempt: 'Attempt', run: 'Model run', call: 'Model call' }, level)}${sel('rs', 'Session', Object.fromEntries(C.sessions.map(s => [s.session, `${s.session} · r${s.round} · ${s.model} ${s.precision} · ${s.suite}`])), sid)}<label>Window<select id="rw"></select></label></div>
    <div class="chips">${(C.figs.fig1_pair || []).every(g => C.byId.has(g)) ? '<a href="#replay/fig1"><button>Same energy, different heat</button></a> ' : ''}<a href="#replay/fig2"><button>Three pause schedules</button></a> <a href="#replay/rounds/${gid || ''}"><button>Same goal in three rounds</button></a></div>
    <div class="hg-rp" id="rp"><p class="status" role="status">Loading the recording. A long session takes a few seconds…</p></div>
    <section class="panel rpacc" id="rpacc" aria-label="accounting boundary"></section>
    <section class="tg3d" aria-label="the session in 3D"><h2>The same session in 3D</h2><p class="status" id="tg3dcap"></p><div id="tg3d"></div></section>`;
  if ($('rpacc')) $('rpacc').dataset.mode = bmode;
  let player, pickGid = gid;
  // the 3D view of the session: one ridge per goal; selecting a goal there plays that goal below (level Goal)
  // the 3D view follows the Level, Session and Window menus: one ridge per window of the chosen level (goals at Session level);
  // selecting a ridge selects the same entry in the Window menu and plays it above
  const mount3d = (rep, ws) => {
    const lv = $('rl').value, wins = lv === 'session' ? windowsOf(rep, 'goal') : ws, lvn = lv === 'session' ? 'goal' : lv;
    $('tg3dcap').textContent = `One ridge per ${{ goal: 'goal', attempt: 'attempt', run: 'model run', call: 'model call' }[lvn] || 'goal'} of session ${$('rs').value} (${wins.length}), each aligned at its own start, following the Level and Session menus above. Click a ridge to play it above.`;
    return when3d(() => import('./terrain.js').then(m => m.mount($('tg3d'), { mode: 'replay', base: D, link: '#', sid: +$('rs').value, sessionMenu: false, session: false, level: lvn, windows: wins, rep, goals: C.goals, manifest: C.man,
    onPick: row => { if (lv === 'session') { $('rl').value = 'goal'; pickGid = row.goalOf?.id ?? null; load().then(() => $('rp').scrollIntoView({ behavior: 'smooth', block: 'start' })); return; }
      $('rw').value = String(row.idx); $('rw').onchange(); $('rp').scrollIntoView({ behavior: 'smooth', block: 'start' }); } })).catch(() => { $('tg3d').innerHTML = '<p class="status">This browser cannot draw the 3D view; the player above has the same readings.</p>'; }));
  };
  // the player comes first; the 3D view is drawn only when its section is about to scroll into view
  let io = null;
  const when3d = f => new Promise(res => { io?.disconnect(); io = new IntersectionObserver((es, o) => { if (es.some(e => e.isIntersecting)) { o.disconnect(); res(f()); } }, { rootMargin: '200px' }); io.observe($('tg3d')); });
  const load = async () => {
    const rep = await getGz(`${D}replay/s${$('rs').value}.json.gz`);
    if (!rep) { $('rp').innerHTML = '<p class="status">No replay file for this session.</p>'; return; }
    const ws = windowsOf(rep, $('rl').value);
    $('rw').innerHTML = ws.map((w, i) => `<option value="${i}"${w[3] === pickGid ? ' selected' : ''}>${esc(w[2])}</option>`).join('');
    const start = () => { player?.pause(); $('rp').innerHTML = ''; const box = document.createElement('div'); $('rp').appendChild(box); const w = ws[+$('rw').value || 0]; player = new Replay(box, rep, w); controls($('rp'), [player]); if (tSeek != null) { player.seek(tSeek); tSeek = null; }
      accPanel(+$('rs').value, $('rl').value, w);
      // shareable: the address always names the level, session and goal on screen
      history.replaceState(null, '', `#replay/${$('rl').value}/${$('rs').value}${w && w[3] != null ? '/' + w[3] : '/-'}${$('rpacc')?.dataset.mode === 'session' ? '/session' : ''}`); };
    $('rw').onchange = start; start(); mount3d(rep, ws);
  };
  $('rl').onchange = load; $('rs').onchange = () => { pickGid = null; load(); }; load();
}

// The accounting boundary switch: the same window in the goal account (inside its own start and end) and in the
// session account (continuous trace, cycles shared by the windows their legs pass through), from accounts.json.
let ACC = null;
async function accPanel(sid, level, w) {
  const host = $('rpacc'); if (!host) return;
  ACC ??= (await getJSON(D + 'accounts.json')) || { rows: [] };
  const r = ACC.rows.find(x => x.session === sid);
  if (!r) { host.innerHTML = '<p class="status">No session account for this session in this build.</p>'; return; }
  const g = w && w[3] != null ? r.goals.find(x => x.id === w[3]) : null, mode = host.dataset.mode || 'goal';
  const res = Object.values(r.residual_by_kind || {}).reduce((a, b) => a + (b || 0), 0);
  const cyc = g ? r.cycles.map((c, i) => ({ ...c, rank: i })).filter(c => c.goals.includes(g.id)) : [];
  const body = g ? (mode === 'goal'
      ? `<p>Goal ${g.id} counted inside its own window: exposure <b>${f(g.exposure, 2)} eq. s</b>, cycling <b>${f(g.cycling_isolated, 3)}</b>. Heat and cycles that continue after the goal ends are not in these numbers.</p>`
      : `<p>Goal ${g.id} in the session account: allocated cycling <b>${f(g.cycling_allocated, 3)}</b> (on its own: ${f(g.cycling_isolated, 3)}), its share of the session's continuous cycles. ${cyc.length} listed cycles pass through this goal; ${cyc.filter(c => !c.inside_one_goal).length} of them cross a window boundary.</p>
         ${cyc.length ? `<p class="status">Largest: ${cyc.slice(0, 5).map(c => `<a href="#boundaries/${sid}/${c.rank}">${f(c.range_c, 1)} °C, ${f(c.t0, 0)} to ${f(c.t1, 0)} s</a>`).join(' · ')}</p>` : ''}`)
    : (mode === 'goal'
      ? `<p>The ${r.goals.length} goals of session s${sid}, each counted on its own: exposure <b>${f(r.exposure_goals, 0)} eq. s</b>, cycling <b>${f(r.cycling_goals_isolated, 2)}</b>.</p>`
      : `<p>The whole session s${sid} on the continuous trace: exposure <b>${f(r.exposure_session, 0)} eq. s</b>, cycling <b>${f(r.cycling_session, 2)}</b>, of which ${f(r.cycling_goals_allocated, 2)} is allocated to goals and ${f(res, 2)} stays with pauses and time between windows. The goals counted on their own miss ${f(r.shortfall_pct, 1)}% of it.</p>`);
  host.innerHTML = `<div class="rpacc-h"><b>Accounting boundary</b><div class="hg-tabs"><a href="#" data-m="goal" class="${mode === 'goal' ? 'on' : ''}">Goal windows only</a><a href="#" data-m="session" class="${mode === 'session' ? 'on' : ''}">Whole session</a></div><a href="#boundaries/${sid}">Both accounts in full →</a></div>${body}`;
  host.querySelectorAll('[data-m]').forEach(a => a.onclick = e => { e.preventDefault(); host.dataset.mode = a.dataset.m; accPanel(sid, level, w);
    const h = location.hash.replace(/\/session$/, ''); history.replaceState(null, '', h + (a.dataset.m === 'session' ? '/session' : '')); });
}

async function sideBySide(kind, arg) {
  const v = $('view');
  let pairs = [];  // [session, goal or null, label]
  if (kind === 'fig1') pairs = (C.figs.fig1_pair || []).map(g => [C.byId.get(g)?.session ?? C.figs.fig1_sessions?.[g], g, `Goal ${g}`]);
  else if (kind === 'fig2') pairs = (C.figs.fig2_sessions || []).map(s => [s, null, `Session ${s}`]);
  else if (kind === 'rounds') { const g = C.byId.get(+arg) || C.goals[0]; pairs = C.goals.filter(x => x.task === g.task && x.model === g.model && x.precision === g.precision && x.suite === g.suite).sort((a, b) => a.round - b.round).slice(0, 3).map(x => [x.session, x.id, `Round ${x.round} · goal ${x.id}`]); }
  else pairs = arg.split(',').map(p => p.split(':').map(Number)).map(([s, g]) => [s, g || null, g ? `Goal ${g}` : `Session ${s}`]);
  v.innerHTML = `<div class="eyebrow">Replay · side by side</div><h1>${{ fig1: 'Same energy, different heat', fig2: 'Three pause schedules on one clock', rounds: 'The same goal in three rounds' }[kind] || 'Side by side'}</h1>
    <p class="lead">The replays share one clock from the start of each window. Watch the counters diverge.</p><div class="hg-rp" id="rp2"></div>`;
  const reps = await Promise.all(pairs.map(([s]) => getGz(`${D}replay/s${s}.json.gz`)));
  const host = $('rp2'), players = [];
  pairs.forEach(([s, g, lab], i) => { const rep = reps[i]; if (!rep) return; const w = g ? windowsOf(rep, 'goal').find(x => x[3] === g) : windowsOf(rep, 'session')[0]; if (!w) return;
    const h = document.createElement('div'); h.innerHTML = `<h3>${esc(lab)}</h3>`; const box = document.createElement('div'); h.appendChild(box); host.appendChild(h); players.push(new Replay(box, rep, w)); });
  if (!players.length) { host.innerHTML = '<p class="status">These recordings are not in this build.</p>'; return; }
  controls(host, players);
}
