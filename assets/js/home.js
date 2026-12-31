// Home: the measured landscape is the first thing a reader sees, full screen and turning slowly, with the title on it.
// While WebGL starts, the same sessions are drawn at once as flat ridges in the same frame and fade into the 3D view
// when its first frame is ready (no blank stage, no button). Below: three headline numbers read from the released
// values, what HotGoals contributes, and four ways in. Every number comes from the released files; none is typed here.
import { C, D, loadCampaign, getJSON, keyNum, esc, f, tempColor } from './kit.js';

const $ = id => document.getElementById(id);

// headline numbers: configured in the build (callouts.home_numbers); each names a released value key
const K = k => keyNum(k);
// the paper's three findings, each from the frozen values file (keys), with the paper's own denominators
const FINDINGS = () => [
  K('absCycMissMedPct') != null && { big: `${f(K('absCycMissMedPct'), 1)}%`, title: 'Cycling crosses goal boundaries',
    text: `Counting goals independently missed a median of ${f(K('absCycMissMedPct'), 1)}% of continuous cycling across ${f(K('absCycSessN'), 0)} sessions containing ${f(K('absCycGoalsN'), 0)} goals.`, href: '#boundaries', link: 'Explore continuous accounting' },
  K('thrRevN') != null && { big: `${f(K('thrRevN'), 0)} of ${f(K('absPausePairsN'), 0)}`, title: 'The preferred schedule can reverse',
    text: `Measuring the complete schedule changed which cooling policy appeared cheaper by exposure per completed goal in ${f(K('thrRevN'), 0)} of ${f(K('absPausePairsN'), 0)} paired comparisons.`, href: '#boundaries/schedules', link: 'Compare cooling schedules' },
  K('thrSilentAgCycPosN') != null && { big: `${f(K('thrSilentAgCycPosN'), 0)} of ${f(K('thrSilentAgN'), 0)}`, title: 'Below 85 °C, cycling persists',
    text: `Of ${f(K('thrSilentAgN'), 0)} agentic executions that stayed below 85 °C, ${f(K('thrSilentAgCycPosN'), 0)} exhibited measurable thermal cycling.`, href: '#signatures', link: 'Inspect thermal signatures' },
].filter(Boolean);

function ridges(canvas, L) {
  const dpr = Math.min(2, window.devicePixelRatio || 1), W = canvas.clientWidth, H = canvas.clientHeight;
  if (!W || !H) return;
  canvas.width = W * dpr; canvas.height = H * dpr;
  const g = canvas.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  const rows = L.rows, n = rows.length, x0 = W * 0.34, x1 = W - 40, top = H * 0.22, dy = (H * 0.70 - top) / n, amp = dy * 4.2, lo = 38, hi = 96;
  rows.forEach((r, i) => {
    const base = top + (i + 1) * dy, T = r.T, sk = (n - i) * W * 0.006;          // a slight oblique, like the 3D stage
    const X = j => x0 - sk + j / (T.length - 1) * (x1 - x0), Y = c => base - Math.max(0, (c - lo) / (hi - lo)) * amp;
    g.beginPath(); g.moveTo(X(0), base); T.forEach((c, j) => g.lineTo(X(j), c == null ? base : Y(c))); g.lineTo(X(T.length - 1), base); g.closePath();
    g.fillStyle = '#030c16'; g.fill();
    for (let j = 1; j < T.length; j++) {
      if (T[j] == null || T[j - 1] == null) continue;
      g.strokeStyle = tempColor((T[j] + T[j - 1]) / 2, 40, 95); g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(X(j - 1), Y(T[j - 1])); g.lineTo(X(j), Y(T[j])); g.stroke();
    }
  });
}

export async function homePage(view, N = () => null) {
  await loadCampaign();
  const CAP = (await getJSON(D + 'callouts.json')) || {}, par = await getJSON(D + 'parity.json').catch(() => null), L = await getJSON(D + 'landscape.json');
  const m = C.man || {}, sessions = new Set(C.goals.map(g => g.session)).size, models = new Set((C.lb?.rows || []).map(r => r.model)).size;
  const nums = FINDINGS();
  view.innerHTML = `<section class="h4-stage" aria-label="HotGoals: the measured thermal landscape">
    <canvas id="h4c" class="h4-flat" aria-hidden="true"></canvas>
    <div id="h4-3d" class="h4-3d"><div id="terrain"></div></div>
    <div class="h4-scrim"></div>
    <div class="h4-copy">
      <div class="h4-eyebrow"><img src="assets/logo.svg" alt="" width="26" height="26">HotGoals · a benchmark for AI workloads</div>
      <h1>Thermal cost per<br>successful goal</h1>
      <p>How much useful work an AI system can sustain, and how much heat stress each successful goal costs, counted continuously across goals.</p>
      <div class="h4-btns"><a class="h4-b primary" href="#leaderboard">Leaderboard</a><a class="h4-b" href="#observe">Explore a session</a><a class="h4-b" href="#reproduce">Reproduce</a></div>
    </div>
    <div class="h4-legend"><span>${sessions} campaign sessions, measured</span><span>one ridge per session · height and colour: hottest 1 s reading</span><span class="h4-hint" id="h4-hint">drawing the 3D view…</span></div>
  </section>
  ${nums.length ? `<section class="h4-nums">${nums.map(x => `<a class="h4-num" href="${x.href}"><b>${esc(x.big)}</b><strong>${esc(x.title)}</strong><span>${esc(x.text)}</span><em>${esc(x.link)} →</em></a>`).join('')}</section>` : ''}
  <section class="h4-what">
    <div><b>Per successful goal</b><span>A thermal signature for every goal, and its exposure and cycling charged to verified successes, failures included in the cost.</span></div>
    <div><b>Counted continuously</b><span>Heat carried from one goal into the next stays in the account. HeatSpan, the open library behind every number, reconciles goals with the session.</span></div>
    <div><b>Open and reproducible</b><span>Workloads, a six level protocol, 1 s traces and replays with checksums, a leaderboard, and a way to run it on your own machine.</span></div>
  </section>
  <section class="h4-doors">
    <a href="#leaderboard"><b>Leaderboard</b><span>Configurations ranked by thermal cost per successful goal</span></a>
    <a href="#decide"><b>Decide</b><span>Set limits; see which configurations meet them</span></a>
    <a href="#observe"><b>Six levels</b><span>From a session down to one model call</span></a>
    <a href="#run"><b>Run it on your machine</b><span>Record your own workload with HeatSpan</span></a>
  </section>
  <p class="h4-status">${[m.release ? `Release ${esc(m.release)}` : null, `${C.goals.length} goals · ${sessions} sessions · ${models} models`, m.heatspan_version ? `HeatSpan ${esc(m.heatspan_version)}` : null, par?.pass ? 'paper parity passed' : null].filter(Boolean).join(' · ')} · <a href="#verify">verify the files</a> · <a href="#contribute">contribute a machine</a></p>`;
  const c = $('h4c'), stage = view.querySelector('.h4-stage');
  if (L && c) { const draw = () => { if (c.isConnected && !stage.classList.contains('ready')) ridges(c, L); }; draw(); new ResizeObserver(draw).observe(c); }
  import('./terrain.js').then(mod => mod.mount($('terrain'), {
    mode: 'campaign', base: D, link: '#', hero: true, trace: false,
    onReady: () => { stage.classList.add('ready'); const h = $('h4-hint'); if (h) h.textContent = 'drag to turn · click a ridge · double click to open its replay'; },
  })).catch(() => { const h = $('h4-hint'); if (h) h.textContent = 'this browser cannot draw the 3D view; the flat ridges show the same readings'; });
}
