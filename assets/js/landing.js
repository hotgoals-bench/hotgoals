// Home landing: hero with the live particle field and the mark, the project film, three stat callouts,
// the ramp explainer, the six observation levels and the reproduce cards. Every number comes from keys.json.
import { C, D, loadCampaign, getJSON, getGz, key, keyNum, esc, f, tempColor, reveal, reduced, tipAttr } from './kit.js';
import { windowsOf } from './replay.js';

const $ = id => document.getElementById(id);
const LINKS_DEFAULT = { code: '#verify', dataset: '#data', reproduce: '#guide', heatspan: '#science' };

export function markSVG(size = 74) {
  // ring heats from blue to red and cools back in a 4 s loop; static under reduced motion (CSS)
  return `<svg class="hg-mark" width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="25" fill="none" stroke-width="6" stroke="#3d8bd9">
    <animate attributeName="stroke" values="#3d8bd9;#fee090;#e8423a;#fee090;#3d8bd9" dur="4s" repeatCount="indefinite"/></circle>
    <path d="M32 16c5 7 9 11 9 18a9 9 0 0 1-18 0c0-4 2-7 4-9 0 4 2 6 4 6-1-6 1-11 1-15z" fill="#e8423a"/></svg>`;
}

// space background: a deep starfield with slow parallax and twinkle. Under the cursor the stars warm up,
// each taking the colour of one recorded campaign temperature (blue cool to red hot), then cool back as the cursor leaves.
export function particles(canvas, temps) {
  if (canvas.dataset.on) return; canvas.dataset.on = 1;
  const g = canvas.getContext('2d'); let W, H, dpr, raf = null, mouse = { x: -1e4, y: -1e4, px: 0, py: 0 }, vis = true, t0 = performance.now();
  const lo = Math.min(...temps), hi = Math.max(...temps);
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;  // deterministic sky
  const S = Array.from({ length: 1100 }, (_, i) => { const z = .15 + .85 * rnd() ** 2; return { x: rnd(), y: rnd(), z, r: .35 + 1.5 * z, tw: rnd() * 6.28, sp: .6 + 1.8 * rnd(), heat: 0,
    c: tempColor(temps[i % temps.length], lo, hi), base: rnd() < .12 ? '#cfe0ff' : rnd() < .5 ? '#ffffff' : '#e8eefc' }; });
  const size = () => { dpr = devicePixelRatio || 1; W = canvas.width = canvas.clientWidth * dpr; H = canvas.height = canvas.clientHeight * dpr; };
  const sky = () => { const gr = g.createRadialGradient(W * .7, H * .2, 0, W * .6, H * .4, Math.max(W, H)); gr.addColorStop(0, '#16224a'); gr.addColorStop(.35, '#0b1230'); gr.addColorStop(1, '#03050d'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
    const neb = g.createRadialGradient(W * .22, H * .78, 0, W * .22, H * .78, W * .35); neb.addColorStop(0, 'rgba(139,108,240,.10)'); neb.addColorStop(1, 'rgba(139,108,240,0)'); g.fillStyle = neb; g.fillRect(0, 0, W, H); };
  const frame = now => {
    if (canvas.clientWidth && Math.abs(canvas.clientWidth * (devicePixelRatio || 1) - W) > 1) size();
    const t = ((now ?? t0) - t0) / 1000; sky();
    const ox = (mouse.px - .5) * 18 * dpr, oy = (mouse.py - .5) * 12 * dpr, R = 150 * dpr;
    for (const s of S) {
      const x = ((s.x + t * .0025 * s.z) % 1) * W + ox * s.z, y = s.y * H + oy * s.z;
      const d = Math.hypot(x - mouse.x, y - mouse.y), target = d < R ? 1 - d / R : 0;
      s.heat += (target - s.heat) * (target > s.heat ? .18 : .03);
      const a = .35 + .55 * s.z * (.75 + .25 * Math.sin(t * s.sp + s.tw));
      const r = s.r * dpr * (1 + 1.6 * s.heat);
      if (s.heat > .05) { g.globalAlpha = .35 * s.heat; g.fillStyle = s.c; g.beginPath(); g.arc(x, y, r * 3, 0, 7); g.fill(); }
      g.globalAlpha = Math.min(1, a + .4 * s.heat); g.fillStyle = s.heat > .08 ? s.c : s.base; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    }
    g.globalAlpha = 1;
    raf = vis && !reduced() ? requestAnimationFrame(frame) : null;
  };
  size(); addEventListener('resize', () => { size(); if (!raf) frame(); });
  // a canvas sized while hidden (light theme) is 0 px wide: size it again whenever the theme changes, and restart the sky
  new MutationObserver(() => { requestAnimationFrame(() => { size(); if (!raf) frame(); }); }).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  addEventListener('pointermove', e => { const r = canvas.getBoundingClientRect(); mouse = { x: (e.clientX - r.left) * dpr, y: (e.clientY - r.top) * dpr, px: (e.clientX - r.left) / r.width, py: (e.clientY - r.top) / r.height }; if (reduced()) frame(); });
  document.addEventListener('pointerleave', () => { mouse = { ...mouse, x: -1e4, y: -1e4 }; });
  new IntersectionObserver(es => { vis = es[0].isIntersecting; if (vis && !raf) frame(); }).observe(canvas);
  frame(); // under reduced motion this draws one still frame (and redraws on pointer move without animation)
}

// ramp explainer: A and B have the same time above every temperature, the same exposure, the same cycle count and largest swing,
// but a different order, so weighted cycling differs. Stages: 0 traces draw, 1 occupancy builds, 2 cycles light up, 3 counts diverge.
function rampExplainer(host, R) {
  const W = 980, H = 230, n = R.a.temp_c.length, lo = Math.min(...R.a.temp_c) - 2, hi = Math.max(...R.a.temp_c) + 2;
  const X = (i, off) => off + i / (n - 1) * 300, Y = c => 20 + (hi - c) / (hi - lo) * 170;
  const occ = arr => { const lv = []; for (let c = Math.ceil(lo); c <= hi; c++) lv.push([c, arr.filter(v => v >= c).length]); return lv; };
  const oa = occ(R.a.temp_c), ob = occ(R.b.temp_c), om = Math.max(...oa.map(x => x[1]));
  const path = (arr, off) => arr.map((v, i) => (i ? 'L' : 'M') + X(i, off).toFixed(1) + ' ' + Y(v).toFixed(1)).join('');
  const occPath = o => o.map(([c, s], i) => (i ? 'L' : 'M') + (680 + s / om * 280).toFixed(1) + ' ' + Y(c).toFixed(1)).join('');
  const arcs = (cyc, off, col) => cyc.map(c => { const x0 = X(c.t_open, off), x1 = X(c.t_close, off), r = (x1 - x0) / 2; return `<path class="rc" d="M${x0} ${Y(hi) + 4} A ${r} ${Math.min(r, 22)} 0 0 0 ${x1} ${Y(hi) + 4}" fill="none" stroke="${col}" stroke-width="2"${tipAttr(`${c.half ? 'Half' : 'Full'} cycle, range ${f(c.range_c, 1)} °C, weight ${f((c.range_c / 10) ** 2 * (c.half ? .5 : 1), 2)}`)}/>`; }).join('');
  const ex = keyNum('rampExposureEqS') ?? R.exposure_eq_s, wa = keyNum('rampWeightedA') ?? R.weighted.a, wb = keyNum('rampWeightedB') ?? R.weighted.b;
  const swing = cs => Math.max(0, ...cs.map(c => c.range_c));
  host.innerHTML = `<svg class="hg-svg" viewBox="0 0 ${W} ${H + 20}" role="img" aria-label="ramp explainer">
    <text x="10" y="14" style="font-weight:700">A</text><text x="340" y="14" style="font-weight:700">B</text><text x="680" y="14">time above each temperature (both)</text>
    <path id="ra" d="${path(R.a.temp_c, 10)}" fill="none" stroke="#e8423a" stroke-width="2.2"/><path id="rb" d="${path(R.b.temp_c, 340)}" fill="none" stroke="#3d8bd9" stroke-width="2.2"/>
    <g id="roc"><path d="${occPath(oa)}" fill="none" stroke="#e8423a" stroke-width="3" stroke-opacity=".75"/><path d="${occPath(ob)}" fill="none" stroke="#3d8bd9" stroke-width="2" stroke-dasharray="6 4"/></g>
    <g id="rca">${arcs(R.a.cycles, 10, '#e8423a')}</g><g id="rcb">${arcs(R.b.cycles, 340, '#3d8bd9')}</g>
    <text x="10" y="${H + 14}" id="rta"></text><text x="340" y="${H + 14}" id="rtb"></text><text x="680" y="${H + 14}" id="rtc"></text></svg>
    <div class="hg-ramp-ctl"><button id="rplay" aria-label="play or pause">▶</button><button id="rstep" aria-label="next step">Step</button><span id="rstage" class="status"></span></div>`;
  const pa = host.querySelector('#ra'), pb = host.querySelector('#rb'), L1 = pa.getTotalLength(), L2 = pb.getTotalLength();
  const STAGES = ['The traces draw', 'Time above every temperature builds: the curves coincide', 'Cycles light up: same count, same largest swing', 'Weighted cycling diverges'];
  let stage = 0, p = 0, playing = false, raf;
  const set = () => {
    const k0 = stage > 0 ? 1 : p; pa.style.strokeDasharray = L1; pa.style.strokeDashoffset = L1 * (1 - k0); pb.style.strokeDasharray = L2; pb.style.strokeDashoffset = L2 * (1 - k0);
    host.querySelector('#roc').style.opacity = stage > 1 ? 1 : stage === 1 ? p : 0;
    host.querySelectorAll('.rc').forEach(a => a.style.opacity = stage > 2 ? 1 : stage === 2 ? p : 0);
    host.querySelector('#rta').textContent = stage >= 2 ? `exposure ${f(ex, 2)} eq. s · ${R.a.cycles.length} cycles · largest ${f(swing(R.a.cycles), 1)} °C${stage === 3 ? ` · weighted ${f(wa, 0)}` : ''}` : '';
    host.querySelector('#rtb').textContent = stage >= 2 ? `exposure ${f(ex, 2)} eq. s · ${R.b.cycles.length} cycles · largest ${f(swing(R.b.cycles), 1)} °C${stage === 3 ? ` · weighted ${f(wb, 0)}` : ''}` : '';
    host.querySelector('#rtc').textContent = stage >= 1 ? 'identical occupancy, so identical exposure' : '';
    host.querySelector('#rstage').textContent = `${stage + 1} of 4 · ${STAGES[stage]}`;
  };
  const tick = () => { p = Math.min(1, p + 1 / 90); if (p >= 1) { if (stage < 3) { stage++; p = 0; } else { playing = false; host.querySelector('#rplay').textContent = '▶'; } } set(); if (playing) raf = requestAnimationFrame(tick); };
  host.querySelector('#rplay').onclick = () => { if (stage === 3 && p >= 1) { stage = 0; p = 0; } playing = !playing; host.querySelector('#rplay').textContent = playing ? '⏸' : '▶'; if (playing) tick(); else cancelAnimationFrame(raf); };
  host.querySelector('#rstep').onclick = () => { playing = false; cancelAnimationFrame(raf); host.querySelector('#rplay').textContent = '▶'; if (p < 1) p = 1; else if (stage < 3) { stage++; p = 1; } set(); };
  if (reduced()) { stage = 3; p = 1; } set();
  new IntersectionObserver(es => { if (es[0].isIntersecting && !reduced() && stage === 0 && p === 0 && !playing) host.querySelector('#rplay').click(); }, { threshold: .4 }).observe(host);
}

async function levels(host) {
  const s = C.figs.fig2_sessions?.[0] ?? C.sessions[0]?.session, rep = s != null ? await getGz(`${D}replay/s${s}.json.gz`) : null;
  const L = [['call', 'Inference phase', 'prefill, then decode, inside one model call'], ['call', 'Model call', 'one request to the model'], ['attempt', 'Agent phase', 'model calls with the tool calls and waits between them'], ['attempt', 'Attempt', 'one try at the goal; a failed check starts another'], ['goal', 'Goal', 'every attempt, call, tool wait and retry for one task'], ['session', 'Session', 'goals in order with gates, rests and guard stops']];
  if (!rep) { host.innerHTML = ''; return; }
  const g = windowsOf(rep, 'goal')[1] || windowsOf(rep, 'goal')[0];
  const sub = lvl => { if (lvl === 'session') return [0, rep.temp_c.length]; const ws = windowsOf(rep, lvl).filter(w => w[0] >= g[0] && w[1] <= g[1] + 1); return ws[0] ? [ws[0][0], ws[0][1]] : [g[0], g[1]]; };
  const n = rep.temp_c.length, W = 900, H = 120, X = t => t / n * W, lo = 40, hi = 96, Y = c => H - 8 - (c - lo) / (hi - lo) * (H - 16);
  let d = '', pen = false; rep.temp_c.forEach((c, i) => { if (c == null) { pen = false; return; } d += (pen ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(c).toFixed(1); pen = true; });
  host.innerHTML = `<div class="hg-two"><div class="hg-levels">${L.map(([k, a, b], i) => `<div class="hg-level hg-reveal" data-l="${k}" data-i="${i}" tabindex="0" style="margin-left:${(5 - i) * 14}px"><span>${i + 1}</span><div><b>${a}</b><br><small>${b}</small></div></div>`).join('')}</div>
    <div class="panel chart"><svg class="hg-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="observation window on a trace"><rect id="lvw" x="0" y="0" width="0" height="${H}" fill="#3d8bd9" fill-opacity=".22"/><path d="${d}" fill="none" stroke="#e8423a" stroke-width="1.4"/></svg><p class="status" id="lvt">Hover a level to see its window on a recorded session.</p></div></div>`;
  const rect = host.querySelector('#lvw');
  host.querySelectorAll('.hg-level').forEach(el => { const on = () => { host.querySelectorAll('.hg-level').forEach(x => x.classList.toggle('sel', x === el)); /* 'on' belongs to the reveal animation */ const [a, b] = sub(el.dataset.l); rect.setAttribute('x', X(a)); rect.setAttribute('width', Math.max(2, X(b) - X(a))); host.querySelector('#lvt').textContent = `${L[+el.dataset.i][1]}: ${f(b - a, 0)} s of session ${s}`; }; el.onpointerenter = on; el.onfocus = on; });
}

export async function landing(view, existingFindings) {
  await loadCampaign();
  const links = { ...LINKS_DEFAULT, ...((await getJSON(D + 'links.json')) || {}) }, temps = (await getJSON(D + 'particles.json')) || [];
  const film = (await getJSON(D + 'film.json')) || null, ramp = await getJSON(D + 'ramp.json');
  const st = (k, dec, suf, cap, href, label) => `<div class="hg-stat"><b data-count="${keyNum(k) ?? ''}" data-dec="${dec}" data-suf="${suf}">${keyNum(k) == null ? '—' : '0'}</b><p>${cap}</p><a href="${href}">${label} →</a></div>`;
  const CAP = (await getJSON(D + 'callouts.json')) || {};
  const MS = ((await getJSON(D + 'readings.json')) || {}).machines || [];
  view.innerHTML = `<section class="hg-hero" aria-label="HotGoals"><div class="in">${markSVG()}
      <div class="hg-word"><span class="h">Hot</span><span class="g">Goals</span></div>
      <div class="hg-tag">Thermal sustainability · per successful goal · continuous accounting</div>
      <h1>${esc(CAP.title || 'Can the machine sustain the work, and at what thermal cost?')}</h1>
      <p class="sub">${esc(CAP.subtitle || 'HotGoals measures how much useful work an AI system sustains and how much thermal stress accompanies it, per successful goal, with the thermal history of the whole session kept continuous.')}</p>
      <p class="anon">Anonymous authors</p>
      <div class="hg-btns"><a class="primary" href="#leaderboard"><img src="assets/logo.svg" alt="" width="20" height="20" style="filter:brightness(0) invert(1)">Leaderboard</a><a href="#replay">Replays</a><a href="${esc(links.dataset)}">Dataset</a><a href="${esc(links.code)}">Code</a><a href="${esc(links.reproduce)}">Run it on your machine</a></div></div></section>
    <section class="hg-sec hg-reveal" aria-label="thermal landscape"><h2>Every session, one landscape</h2><p class="hg-cap"><i>The whole campaign at once.</i> Each ridge is one recorded session; height and colour are the measured temperature, the hottest 1 s cell per column. Drag to turn, double click a ridge to open its replay. Sensor: hottest package zone; this is not a map of the die.</p>
      <div class="scape" id="scape" role="img" aria-label="thermal landscape of every campaign session"></div>
      <div class="legend scapeleg"><span>cooler</span><span class="ramp"></span><span>hotter</span></div></section>
    ${film ? `<section class="hg-sec hg-reveal"><h2>The project film</h2><p class="hg-cap"><i>Ninety seconds, no voice.</i> Recorded traces, the Figure 1 pair, the broken cycles, the three schedules and the leaderboard, drawn from the released data.</p>
      <video class="hg-film" id="hgf" muted playsinline preload="none" poster="${esc(film.poster)}" controls>${film.webm ? `<source src="${esc(film.webm)}" type="video/webm">` : ''}<source src="${esc(film.mp4)}" type="video/mp4"><track kind="captions" src="${esc(film.vtt)}" srclang="en" label="English" default></video>
      <p class="status">Download: ${film.mp4_2k ? `<a href="${esc(film.mp4_2k)}" download>2K</a>` : ''} ${film.mp4_4k ? `· <a href="${esc(film.mp4_4k)}" download>4K</a>` : ''}</p></section>` : ''}
    ${MS.length ? `<section class="hg-sec hg-reveal"><h2>${MS.length === 1 ? 'One machine' : MS.length + ' machines'}, one method</h2><div class="hg-cards4">
      ${MS.map(m => `<a class="hg-card" href="#machines/${esc(m.key)}"><h3>${esc(m.name)}</h3><small>${esc(m.summary || '')}</small></a>`).join('')}
      <a class="hg-card" href="#leaderboard"><h3>Leaderboard</h3><small>Thermal cost per successful goal</small></a></div></section>` : ''}
    <section class="hg-sec"><h2 class="hg-reveal">Three numbers</h2><div class="hg-stats hg-reveal">
      ${st('absCycMissMedPct', 1, '%', esc(CAP.absCycMissMedPct || 'median share of continuously measured cycling missed when cycles are counted inside each goal on its own'), '#boundaries', 'See the boundaries')}
      <div class="hg-stat"><b><span data-count="${keyNum('thrRevN') ?? ''}">${keyNum('thrRevN') == null ? '—' : '0'}</span><small style="font-size:.4em;color:var(--hg-sub)"> of ${esc(key('absPausePairsN') ?? '—')}</small></b><p>${esc(CAP.thrRevN || 'cooling schedule comparisons whose preferred schedule reversed when the whole schedule was measured')}</p><a href="#boundaries">See the reversal →</a></div>
      ${st('thrSilentAgPct', 1, '%', esc(CAP.thrSilentAgPct || 'of agentic executions that never went above 85 °C still showed measurable thermal cycling'), '#trace', 'Open the trace explorer')}</div></section>
    ${ramp ? `<section class="hg-sec"><h2 class="hg-reveal">Why cycling needs order</h2><p class="hg-cap hg-reveal"><i>Same heat, different stress.</i> A and B spend the same time above every temperature, so their exposure is the same; they also have the same number of cycles and the same largest swing. Only the order differs, and the weighted cycling counts it.</p><div class="panel hg-reveal" id="ramp"></div></section>` : ''}
    <section class="hg-sec"><h2 class="hg-reveal">Six levels of observation</h2><p class="hg-cap hg-reveal"><i>One trace, six windows.</i> Every number on this site states which window it counts.</p><div id="lv"></div></section>
    <section class="hg-sec hg-reveal"><h2>Watch it happen</h2><div class="hg-cards4">${(C.figs.fig1_pair || []).every(g => C.byId.has(g)) ? `<a class="hg-card" href="#replay/fig1"><h3>Figure 1 replay</h3><small>Two goals at similar energy: exposure and cycling diverge as they play.</small></a>` : `<a class="hg-card" href="#signatures/${(C.figs.fig1_pair || []).join(',')}"><h3>Figure 1 pair</h3><small>Two goals at similar energy with different thermal signatures, from the characterisation dataset.</small></a>`}<a class="hg-card" href="#replay/fig2"><h3>Figure 2 replay</h3><small>Three cooling schedules on one clock; the ranking flips when the pauses are counted.</small></a><a class="hg-card" href="#leaderboard"><h3>Leaderboard</h3><small>Verified campaign, four models, three rounds.</small></a><a class="hg-card" href="#compare/Qwen3%204B%7CFP8%7Ccommon%20agentic,Qwen3%204B%7Cbf16%7Ccommon%20agentic"><h3>FP8 against BF16</h3><small>Same model, two precisions, per successful goal.</small></a></div></section>
    <section class="hg-sec hg-reveal"><h2>Reproduce</h2><div class="hg-cards4"><a class="hg-card" href="#verify"><h3>Verify</h3><small>Check every file and every number in your browser</small></a><a class="hg-card" href="${esc(links.heatspan)}"><h3>HeatSpan</h3><small>The thermal library every number comes from</small></a><a class="hg-card" href="${esc(links.dataset)}"><h3>Dataset</h3><small>Goals, sessions, traces and replays with sha256</small></a><a class="hg-card" href="${esc(links.reproduce)}"><h3>Reproduce</h3><small>Recompute every number; run the benchmark on your machine</small></a></div></section>
    <section class="hg-sec"><h2 class="hg-reveal">From the characterisation dataset</h2><div id="earlier"></div></section>`;
  // the atlas look: grid and equations only, no starfield (the old sky is retired)
  if (ramp) rampExplainer($('ramp'), ramp);
  levels($('lv')).then(() => reveal(view));
  scape($('scape'));
  const vid = $('hgf'); if (vid && !reduced()) new IntersectionObserver(es => es[0].isIntersecting ? vid.play().catch(() => {}) : vid.pause(), { threshold: .5 }).observe(vid);
  reveal(view);
  if (existingFindings) await existingFindings($('earlier'));
}

// The thermal landscape (home): released replays only; WebGL is loaded when the section is near the screen.
async function scape(host) {
  if (!host) return;
  const go = async () => {
    const meta = new Map();
    for (const g of C.goals) if (!meta.has(g.session)) meta.set(g.session, g);
    const ids = [...meta.keys()].sort((a, b) => a - b), sessions = [];
    await Promise.all(ids.map(async sid => { try { const r = await getGz(`${D}replay/s${sid}.json.gz`); const g = meta.get(sid); if (r?.temp_c?.length) sessions.push({ id: sid, label: `session ${sid} · ${g.model} ${g.precision} · ${PUB(g.suite)} · round ${g.round ?? ''}`, temp: r.temp_c, k: `${g.model}|${g.precision}|${sid}` }); } catch (e) { /* not released: left out */ } }));
    if (!sessions.length) { host.innerHTML = '<p class="status">No replays in this release.</p>'; return; }
    sessions.sort((a, b) => a.k.localeCompare(b.k, undefined, { numeric: true }));
    try {
      const { landscape } = await import('./landscape.js');
      landscape(host, sessions, { onPick: s => (location.hash = '#replay/session/' + s.id), light: document.documentElement.dataset.theme === 'light', reduced: reduced() });
    } catch (e) { host.innerHTML = '<p class="status">This browser cannot draw the 3D landscape (WebGL). The same data is in the Replay pages.</p>'; }
  };
  new IntersectionObserver((es, o) => { if (es[0].isIntersecting) { o.disconnect(); go(); } }, { rootMargin: '300px' }).observe(host);
}
const PUB = s => String(s || '').replace('linear', 'single call');
