// Home. First screen: the problem as the headline, three actions, and the measured landscape on about 60% of the width
// (dark in both themes; flat ridges at once, the 3D view when it is ready, a 2D / 3D switch, colour scale, time axis).
// Below: the hottest session as a cross section with three annotations that open their evidence; the paper's three
// findings with their own denominators; the five parts HotGoals contributes, each linked to its tool.
// Every number comes from the released files (landscape, replay, accounts, keys); none is typed here.
import { C, D, loadCampaign, getJSON, getGz, keyNum, esc, f, tempColor } from './kit.js';

const $ = id => document.getElementById(id);
const K = k => keyNum(k);
const FINDINGS = () => [
  K('absCycMissMedPct') != null && { big: `${f(K('absCycMissMedPct'), 1)}%`, title: 'Cycling crosses goal boundaries',
    text: `Counting goals independently missed a median of ${f(K('absCycMissMedPct'), 1)}% of continuous cycling across ${f(K('absCycSessN'), 0)} sessions containing ${f(K('absCycGoalsN'), 0)} goals.`, href: '#boundaries/characterisation', link: 'Explore continuous accounting' },
  K('thrRevN') != null && { big: `${f(K('thrRevN'), 0)} of ${f(K('absPausePairsN'), 0)}`, title: 'The preferred schedule can reverse',
    text: `Measuring the complete schedule changed which cooling policy appeared cheaper by exposure per completed goal in ${f(K('thrRevN'), 0)} of ${f(K('absPausePairsN'), 0)} paired comparisons.`, href: '#boundaries/schedules', link: 'Compare cooling schedules' },
  K('thrSilentAgCycPosN') != null && { big: `${f(K('thrSilentAgCycPosN'), 0)} of ${f(K('thrSilentAgN'), 0)}`, title: 'Below 85 °C, cycling persists',
    text: `Of ${f(K('thrSilentAgN'), 0)} agentic executions that stayed below 85 °C, ${f(K('thrSilentAgCycPosN'), 0)} exhibited measurable thermal cycling.`, href: '#signatures', link: 'Inspect thermal signatures' },
].filter(Boolean);
const PARTS = [
  ['Benchmark', 'Workload catalogue', 'Tasks, workflows and verification rules', '#tasks'],
  ['Measurement', 'Six observation levels', 'From a whole session down to one model call', '#observe'],
  ['Accounting', 'HeatSpan', 'Continuous exposure and cycling, reconciled across goals', '#boundaries'],
  ['Data', 'Traces and replays', 'Downloadable records with checksums', '#data'],
  ['Evaluation', 'Leaderboard', 'Compare configurations and operating policies', '#leaderboard'],
];

function ridges(canvas, L) {
  const dpr = Math.min(2, window.devicePixelRatio || 1), W = canvas.clientWidth, H = canvas.clientHeight;
  if (!W || !H) return;
  canvas.width = W * dpr; canvas.height = H * dpr;
  const g = canvas.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  const rows = L.rows, n = rows.length, x0 = 40, x1 = W - 20, top = H * 0.16, dy = (H * 0.86 - top) / n, amp = dy * 3.2, lo = 38, hi = 96;
  rows.forEach((r, i) => {
    const base = top + (i + 1) * dy, T = r.T, sk = (n - i) * W * 0.004;
    const X = j => x0 + sk + j / (T.length - 1) * (x1 - x0 - W * 0.09), Y = c => base - Math.max(0, (c - lo) / (hi - lo)) * amp;
    g.beginPath(); g.moveTo(X(0), base); T.forEach((c, j) => g.lineTo(X(j), c == null ? base : Y(c))); g.lineTo(X(T.length - 1), base); g.closePath();
    g.fillStyle = '#07111d'; g.fill();
    for (let j = 1; j < T.length; j++) {
      if (T[j] == null || T[j - 1] == null) continue;
      g.strokeStyle = tempColor((T[j] + T[j - 1]) / 2, 40, 95); g.lineWidth = 1.1;
      g.beginPath(); g.moveTo(X(j - 1), Y(T[j - 1])); g.lineTo(X(j), Y(T[j])); g.stroke();
    }
  });
}

function scale() {
  const stops = [40, 50, 60, 70, 80, 90, 95];
  return `<span class="h5-scale" aria-label="colour scale from 40 to 95 °C"><i style="background:linear-gradient(90deg,${stops.map(c => tempColor(c, 40, 95)).join(',')})"></i><span>40 °C</span><span>95 °C</span></span>`;
}

// the hottest session as a 2D cross section, with peak, exposure and largest cycle, each opening its evidence
async function crossSection(host, L) {
  const A = await getJSON(D + 'accounts.json');
  const hot = [...L.rows].map(r => ({ r, max: Math.max(...r.T.filter(Number.isFinite)) })).sort((a, b) => b.max - a.max)[0];
  if (!hot) return;
  const sid = hot.r.s, rep = await getGz(`${D}replay/s${sid}.json.gz`), acc = (A?.rows || []).find(x => x.session === sid);
  if (!rep) return;
  const T = rep.temp_c, n = T.length, W = 1000, H = 230, l = 46, r = 16, t = 16, b = 34;
  const vals = T.filter(v => v != null), lo = Math.floor(Math.min(...vals) - 2), hi = Math.ceil(Math.max(...vals) + 2);
  const X = s => l + s / n * (W - l - r), Y = c => H - b - (c - lo) / (hi - lo) * (H - t - b);
  let pk = 0; T.forEach((v, i) => { if (v != null && v > (T[pk] ?? -1e9)) pk = i; });
  const ci = acc?.cycles?.length ? acc.cycles.reduce((b, c, i, a) => c.range_c > a[b].range_c ? i : b, 0) : -1, cyc = ci >= 0 ? acc.cycles[ci] : null;
  let d = '', pen = false; T.forEach((v, i) => { if (v == null) { pen = false; return; } d += (pen ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1); pen = true; });
  const goals = rep.events.filter(e => e.kind === 'goal_start').map(e => { const end = rep.events.find(x => x.kind === 'goal_end' && x.goal_id === e.goal_id); return [e.t, end?.t ?? n]; });
  host.innerHTML = `<div class="h5-cross-h"><b>${esc(hot.r.label)}</b><span>the hottest of the ${L.rows.length} sessions, as a 1 s trace · goal windows shaded</span></div>
    <svg class="hg-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="temperature of session ${sid}">
      ${goals.map(([a, z]) => `<rect x="${X(a)}" y="${t}" width="${Math.max(1, X(z) - X(a))}" height="${H - t - b}" fill="var(--accent)" fill-opacity=".07"/>`).join('')}
      ${cyc ? `<rect x="${X(cyc.t0)}" y="${t}" width="${Math.max(2, X(cyc.t1) - X(cyc.t0))}" height="${H - t - b}" fill="var(--cycling)" fill-opacity=".12"/>` : ''}
      <path d="${d}" fill="none" stroke="var(--exposure)" stroke-width="1.5"/>
      <circle cx="${X(pk)}" cy="${Y(T[pk])}" r="4" fill="var(--exposure)"/>
      <text x="${l - 6}" y="${Y(hi - 2) + 4}" text-anchor="end">${hi - 2} °C</text><text x="${l - 6}" y="${Y(lo + 2) + 4}" text-anchor="end">${lo + 2} °C</text>
      <text x="${l}" y="${H - 10}">0 min</text><text x="${W - r}" y="${H - 10}" text-anchor="end">${f(n / 60, 0)} min</text></svg>
    <div class="h5-notes">
      <a href="#replay/session/${sid}"><small>Peak temperature</small><b>${f(T[pk], 1)} °C</b><span>at ${f(pk / 60, 1)} min in session ${sid} · open the replay →</span></a>
      ${acc ? `<a href="#boundaries/${sid}"><small>Thermal exposure, whole session</small><b>${f(acc.exposure_session, 0)} eq. s</b><span>${f(acc.exposure_goals, 0)} inside goal windows · both accounts →</span></a>` : ''}
      ${cyc ? `<a href="#boundaries/${sid}/${ci}"><small>Largest thermal cycle</small><b>${f(cyc.range_c, 1)} °C swing</b><span>over ${f((cyc.t1 - cyc.t0) / 60, 1)} min, ${cyc.inside_one_goal ? 'inside one goal' : `across ${cyc.windows.length} windows`} · inspect it →</span></a>` : ''}
    </div>`;
}

export async function homePage(view) {
  await loadCampaign();
  const par = await getJSON(D + 'parity.json').catch(() => null), L = await getJSON(D + 'landscape.json');
  const m = C.man || {}, sessions = new Set(C.goals.map(g => g.session)).size, models = new Set((C.lb?.rows || []).map(r => r.model)).size;
  const nums = FINDINGS();
  view.innerHTML = `<section class="h5-hero">
    <div class="h5-copy">
      <div class="h5-eyebrow">Open AI systems benchmark</div>
      <h1>How much useful work can an AI system sustain?</h1>
      <p>HotGoals measures thermal exposure and cycling per successful AI goal, accounting for failed attempts, retries and the thermal history that continues between goals.</p>
      <div class="h5-btns"><a class="h5-b primary" href="#leaderboard">Explore the leaderboard</a><a class="h5-b" href="#replay">Replay a session</a><a class="h5-b" href="#verify">Verify the results</a></div>
    </div>
    <figure class="h5-fig">
      <div class="h5-stage" id="h5stage"><canvas id="h5c" class="h5-flat" aria-hidden="true"></canvas><div class="h5-3d"><div id="terrain"></div></div>
        <div class="h5-switch" role="group" aria-label="view"><button type="button" data-v="2d">2D</button><button type="button" data-v="3d" class="on">3D</button></div>
        <span class="h5-hint" id="h5hint">drawing the 3D view…</span></div>
      <figcaption>${L ? `${L.rows.length} measured campaign sessions · one ridge per session · one-second temperature readings · desktop NVIDIA GB10 · 0 to ${f(L.tmax / 60, 0)} min` : ''} ${scale()}</figcaption>
    </figure>
  </section>
  <section class="h5-cross panel" id="h5cross" aria-label="the hottest session as a cross section"></section>
  ${nums.length ? `<section class="h5-finds">${nums.map(x => `<a class="h5-find" href="${x.href}"><b>${esc(x.big)}</b><strong>${esc(x.title)}</strong><span>${esc(x.text)}</span><em>${esc(x.link)} →</em></a>`).join('')}</section>` : ''}
  <section class="h5-parts"><h2>An open benchmark for thermal sustainability</h2><div>${PARTS.map(([k, t, d, h]) => `<a href="${h}"><small>${k}</small><b>${t}</b><span>${d}</span></a>`).join('')}</div></section>
  <p class="h5-status">${[m.release ? `Release ${esc(m.release)}` : null, `${C.goals.length} campaign goals · ${sessions} sessions · ${models} models`, m.heatspan_version ? `HeatSpan ${esc(m.heatspan_version)}` : null, par?.pass ? 'paper parity passed' : null].filter(Boolean).join(' · ')} · <a href="#verify">verify the files</a> · <a href="#run">run it on your machine</a> · <a href="#contribute">contribute a result</a></p>`;
  const stage = $('h5stage'), c = $('h5c');
  if (L && c) { const draw = () => { if (c.isConnected) ridges(c, L); }; draw(); new ResizeObserver(draw).observe(c); crossSection($('h5cross'), L).catch(e => console.error(e)); }
  stage.querySelectorAll('[data-v]').forEach(b => b.onclick = () => { stage.classList.toggle('flat', b.dataset.v === '2d'); stage.querySelectorAll('[data-v]').forEach(x => x.classList.toggle('on', x === b)); });
  import('./terrain.js').then(mod => mod.mount($('terrain'), {
    mode: 'campaign', base: D, link: '#', hero: true, trace: false,
    onReady: () => { stage.classList.add('ready'); const h = $('h5hint'); if (h) h.textContent = 'drag to turn · double click a ridge to open its replay'; },
  })).catch(() => { stage.classList.add('flat'); const h = $('h5hint'); if (h) h.textContent = 'this browser cannot draw 3D; the flat view shows the same readings'; });
}
