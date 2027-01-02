// How HotGoals scales: the whole study first (values from the paper's keys), then what is measured, ready and next, the
// instruments, how to extend, and last what one comparison costs, with an estimator built on the campaign's own sessions.
// Capabilities come from data/scale/scale.json (tool names set there once). Study numbers come from data/campaign/keys.json,
// the paper's values: recSampleRowsM nExecTotal studyMachineHours nSessionsTotal nTasksTotal nSetupsPaper storeGB
// campSessionsN campMachineHours campSessionMinLow campSessionMinHigh. Nothing here is typed by hand.
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const j = async p => { try { const r = await fetch(p); return r.ok ? await r.json() : null; } catch (e) { return null; } };
const med = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null; };
const num = (v, d = 0) => v == null || v === '' || !isFinite(+String(v).replace(/,/g, '')) ? '·' : Number(String(v).replace(/,/g, '')).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const raw = v => v == null ? null : +String(v).replace(/,/g, '');

export async function scaleView(root, h) {
  const [S, sessions, cat, K] = await Promise.all([j('data/scale/scale.json'), j('data/campaign/sessions.json'), j('data/catalog/manifest.json'), j('data/campaign/keys.json')]);
  if (!S) { root.innerHTML = h.head('Resources', 'How HotGoals scales', 'This build has no scale file.'); return; }
  const k = K || {}, c = cat?.counts || {}, tool = t => (S.tools.find(x => x.key === t) || {}).name || t;
  // the campaign sessions grouped by suite family: a common session holds both workflows of the common suite
  const ss = (sessions || []).filter(x => x.seconds > 0), fam = x => String(x.suite).split(' ')[0];
  const groups = [...new Set(ss.map(fam))].sort().map(f => { const m = ss.filter(x => fam(x) === f).map(x => x.seconds / 60); return { f, n: m.length, med: med(m) }; });
  const setupsCamp = new Set(ss.map(x => `${x.model} ${x.precision}`)).size;
  const fill = v => ({ '@study_setups': k.nSetupsPaper ? `${k.nSetupsPaper} model and serving setups` : '', '@study_tasks': k.nTasksTotal ? `${k.nTasksTotal} tasks` : (c.entries ? `${c.entries} task versions` : ''),
    '@catalog_ready': c.entries ? `${(c.runnable_checked || 0) + (c.runnable_heat_only || 0)} catalog tasks ready to run` : '' })[v] ?? v;
  const recM = raw(k.recSampleRowsM), hrs = raw(k.studyMachineHours);
  const feel = recM ? `To feel it: reading one record every second without a break, ${num(recM)} million records would take about ${num(recM * 1e6 / (365.25 * 86400))} years.${hrs ? ` ${num(hrs)} hours is ${num(hrs / 24)} full days of nonstop running.` : ''}` : '';
  const card = (label, value) => `<div class="card"><small>${label}</small><b>${value}</b></div>`;
  root.innerHTML = `<style>.hgs-page td{white-space:normal!important;vertical-align:top}.hgs-big{text-align:center;margin:18px 0 8px}.hgs-big b{display:block;font:600 clamp(56px,10vw,120px)/1 var(--serif,serif);letter-spacing:-.02em}
    .hgs-big small{display:block;color:var(--sub);font-size:15px;margin-top:8px}.hgs-page .cards .card b{font-size:26px}.hgs-est{display:flex;flex-wrap:wrap;gap:14px;align-items:end;margin:8px 0;font-size:13px}
    .hgs-est label{display:flex;flex-direction:column;gap:4px}.hgs-small{font-size:13.5px;opacity:.9}</style><div class="hgs-page">` +
    h.head('Resources', 'How HotGoals scales', 'The instruments are built and proven; scale is now a matter of machine time. The accounting method, the instruments and the workload catalog stay fixed: once a platform exposes the required readings, a new configuration is a benchmark plan to execute, not a new method.') +
    (recM ? `<div class="hgs-big"><b>${num(recM)} million</b><small>the experiment store holds ${num(recM)} million sensor records</small></div>` : '') +
    `<div class="cards">${[k.storeGB && card('Data recorded', `${num(k.storeGB, 1)} GB`), hrs && card('Machine time', `more than ${num(hrs)} hours`), k.nExecTotal && card('Goal executions', num(k.nExecTotal)),
      k.nSessionsTotal && card('Recording sessions', num(k.nSessionsTotal)), k.nTasksTotal && card('Tasks', num(k.nTasksTotal)), k.nSetupsPaper && card('Model and serving setups', num(k.nSetupsPaper))].filter(Boolean).join('')}</div>` +
    (feel ? `<p class="status">${esc(feel)}</p>` : '') +
    ((S.axes || []).length ? `<h2>Every way to extend</h2><p class="status">Each axis changes one thing and keeps the rest fixed, so a new result lands beside the published ones.</p>` +
      h.table(['Axis', 'What changes', 'What stays fixed', 'Where it stands'], S.axes.map(a => [{ h: `<b>${esc(a.axis)}</b>`, v: a.axis, left: true }, { h: esc(a.change), v: a.change, left: true }, { h: esc(a.fixed), v: a.fixed, left: true }, { h: esc(a.status), v: a.status, left: true }])) : '') +
    `<h2>Measured now, ready, next</h2><p class="status">Measured now: published on this site with every reading behind it. Ready: run end to end with the same instruments, not yet measured at scale, so no numbers appear for it. Next: designed and planned.</p>` +
    h.table(['Dimension', 'Measured now', 'Ready', 'Next'], S.dimensions.map(d => [{ h: `<b>${esc(d.name)}</b>`, v: d.name, left: true }, ...['measured', 'runs', 'next'].map(x => ({ h: esc(fill(d[x])) || '<span class="status">·</span>', v: fill(d[x]), left: true }))])) +
    S.dimensions.filter(d => d.support).map(d => `<p class="status">${esc(d.support)}</p>`).join('') +
    `<h2>The instruments</h2>` + h.table(['Tool', 'What it does', 'Status'], S.tools.map(t => [{ h: `<b>${esc(t.name)}</b>`, v: t.name, left: true }, { h: esc(t.does), v: t.does, left: true },
      { h: t.link ? `<a href="${esc(t.link)}" rel="noopener">${esc(t.status)}</a>` : esc(t.status), v: t.status, left: true }])) +
    `<h2>How to extend HotGoals</h2>` + h.table(['To add', 'How'], (S.extend || []).map(x => [{ h: `<b>${esc(x.what)}</b>`, v: x.what, left: true }, { h: esc(x.how), v: x.how, left: true }])) +
    `<p>Start from the <a href="#catalog">workload catalog</a> and its <code>RULES.md</code>, <a href="#run">execute it yourself</a>, then <a href="#contribute">contribute the result</a>; every submission is recalculated from its raw readings. ${esc(tool('recorder'))} and ${esc(tool('guard'))} are released after review; until then any recorder that writes the published formats works.</p>` +
    `<h3>What one comparison costs</h3><div class="hgs-small"><p>The comparison campaign: ${num(k.campSessionsN ?? ss.length)} sessions, ${num(k.campMachineHours, 1)} hours of machine time; one session runs ${k.campSessionMinLow != null ? `${num(k.campSessionMinLow)} to ${num(k.campSessionMinHigh)}` : '·'} minutes, by suite.</p>
    <p class="status">Estimate a campaign from the same sessions: the median session per suite times setups times rounds. Setups beyond the ${setupsCamp} measured are an extrapolation; another machine or model can run faster or slower.</p>
    <div class="hgs-est">${groups.map((g, i) => `<label><span><input type="checkbox" data-s="${i}" checked> ${esc(g.f)} suite</span><small class="status">median ${num(g.med)} min, ${g.n} sessions</small></label>`).join('')}
      <label>Setups<input type="number" id="es" min="1" max="200" value="${setupsCamp}" style="width:6em"></label><label>Rounds<input type="number" id="er" min="1" max="20" value="3" style="width:6em"></label>
      <div><small class="status">machine time</small><div><b id="eo"></b></div></div></div><p class="status" id="en"></p></div></div>`;
  const est = () => {
    const on = groups.filter((g, i) => root.querySelector(`[data-s="${i}"]`).checked), n = Math.max(1, +root.querySelector('#es').value || 1), r = Math.max(1, +root.querySelector('#er').value || 1);
    const min = on.reduce((a, g) => a + g.med, 0) * n * r;
    root.querySelector('#eo').textContent = on.length ? `${num(min / 60, 1)} h` : '·';
    root.querySelector('#en').textContent = on.length ? `${num(min / 60 / 24, 1)} days of unattended running.${n > setupsCamp ? ` ${n - setupsCamp} setup${n - setupsCamp > 1 ? 's are' : ' is'} beyond those measured: extrapolated.` : ''}` : 'Choose at least one suite.';
  };
  root.querySelectorAll('.hgs-est input').forEach(x => x.oninput = est); est();
  h.sortable(root);
}
