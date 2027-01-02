// Workload Catalog: discover, download and execute the HotGoals workloads (HGWC).
// Reads only the files built from the released catalog (data/catalog/): nothing here is typed by hand. Measurements
// belong to one task version; a missing verdict reads "no verdict", never 0; an unknown checker type is shown by name.
const D = 'data/catalog/';
let MAN = null, IDX = null;
const cache = new Map();
async function get(path) {
  if (cache.has(path)) return cache.get(path);
  const r = await fetch(path); const v = r.ok ? await r.json() : null; cache.set(path, v); return v;
}
async function load() {
  MAN ??= await get(D + 'manifest.json'); IDX ??= await get(D + 'index.json');
  return MAN && IDX;
}
const E = v => String(v ?? '—').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = (v, d = 1) => v == null || !isFinite(v) ? '—' : Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const ref = t => `${t.id ?? t.task_id}@${t.v ?? t.task_version}`;
const WF = { single_call: 'single call', agent: 'agent', function_calling: 'function calling' };
const EXEC = { runnable: ['ready to run', 'var(--good)'], historical: ['measurements', 'var(--sub)'] };
const VERI = { automatic: ['answer rule', 'var(--good)'], unavailable: ['heat and energy', 'var(--sub)'] };
const COMPAT = { matched: ['campaign version', 'var(--good)'], modified: ['restored since the campaign', 'var(--sub)'], unestablished: ['from the characterization studies', 'var(--sub)'] };   // version history; the task's note gives the detail
const chip = (map, k) => { const [l, c] = map[k] || [k || 'unknown', 'var(--sub)']; return `<span class="hgc-chip" style="border-color:${c};color:${c}">${E(l)}</span>`; };
const group = t => t.execution === 'historical' ? 'measurements' : 'ready to run';
const share = m => m.success_share == null ? '<span class="status">no verdict</span>' : `${m.successful ?? '—'} of ${m.with_verdict ?? '—'} assessed`;   // never a % against goals run
const CSS = `<style id="hgc-css">.hgc-chip{display:inline-block;border:1px solid;border-radius:999px;padding:1px 8px;margin:2px 4px 2px 0;font-size:12px;white-space:nowrap}
.hgc-note{border-left:3px solid var(--hot);padding:6px 12px;margin:8px 0;background:var(--surface2,rgba(127,127,127,.06));font-size:14px}
.hgc-acts{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}.hgc-acts a,.hgc-acts button{font:inherit;font-size:13.5px;padding:7px 14px;border-radius:999px;border:1px solid var(--line2,#4a6178);background:transparent;color:inherit;text-decoration:none;cursor:pointer}
.hgc-acts .off{opacity:.55;cursor:not-allowed}.hgc-pre{white-space:pre-wrap;word-break:break-word;font-size:13px}
.hgc-turn{border:1px solid var(--line,#30445a);border-radius:8px;padding:8px 12px;margin:6px 0}.hgc-turn small{display:block;opacity:.7}
.hgc-cmd{position:relative}.hgc-cmd button{position:absolute;top:6px;right:6px;font-size:12px}</style>`;

// downloads are served from this site; each names its sha256 from the catalog build
const dfile = name => (MAN.downloads || []).find(d => d.file.endsWith('/' + name) || d.label === name);
function dl(label, name) {
  const d = name ? dfile(name) : (MAN.downloads || [])[0];
  if (!d) return '';
  return `<a href="${D}${E(d.file)}" download title="sha256 ${E(d.sha256)}">${E(label)}</a>`;
}
const dlAll = () => (MAN.downloads || []).map(d => `<a href="${D}${E(d.file)}" download title="sha256 ${E(d.sha256)}">${E(d.label)}</a>`).join('');
function cmd(text) {
  return `<div class="hgc-cmd"><pre class="hgc-pre">${E(text)}</pre><button type="button" data-copy="${E(text)}">copy</button></div>`;
}
function wireCopy(root) {
  root.querySelectorAll('button[data-copy]').forEach(b => b.onclick = () => { try { navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'copied'; } catch (e) { b.textContent = 'select and copy'; } });
}

// ---------- the list: search, filters, selection for a custom suite
async function list(root, h) {
  const c = MAN.counts, opt = (id, label, vals, fmt = x => x) => `<label>${label}<select id="${id}"><option value="">all</option>${vals.map(v => `<option value="${E(v)}">${E(fmt(v))}</option>`).join('')}</select></label>`;
  const uniq = f => [...new Set(IDX.flatMap(t => [].concat(f(t) ?? 'none')))].sort();
  // the menu: official suites and kinds of work, all read from the catalog build
  const REG = (await get(D + 'suites.json')) || {}, fam = k => k.split(' ')[0];
  const suiteTasks = {}; Object.entries(REG).forEach(([k, v]) => (suiteTasks[fam(k)] ??= new Set()) && v.tasks.forEach(x => suiteTasks[fam(k)].add(x)));
  const inSuite = t => Object.keys(suiteTasks).find(f => suiteTasks[f].has(ref(t)));
  const NAME = f => f.replace(/_/g, ' ').replace(/^./, x => x.toUpperCase());
  const kinds = [...Object.keys(suiteTasks).map(f => [`${NAME(f)} suite`, IDX.filter(t => inSuite(t) === f).length]),
    ['Other questions with an answer rule', IDX.filter(t => !inSuite(t) && t.execution === 'runnable' && t.verification === 'automatic').length],
    ['Open answers (summaries, translations, texts, plans), for heat and energy', IDX.filter(t => !inSuite(t) && t.execution === 'runnable' && t.verification !== 'automatic').length],
    ['Campaign tasks, with measurements', IDX.filter(t => t.execution !== 'runnable').length]].filter(k => k[1]);
  root.innerHTML = CSS + h.head('Workload catalog', 'The same work, on your model and machine',
    `The exact work behind the HotGoals heat results. Each task states what the model is asked, how it is executed and what counts as a correct answer, and comes with our measured heat, energy and time. Download it, execute the same work on your model and machine, and compare. Catalog ${E(MAN.version)}, fingerprint <code>${E(String(MAN.fingerprint).slice(0, 16))}</code>.`) +
    h.cards([['Ready to run', c.runnable_checked + c.runnable_heat_only, `${c.runnable_checked} with an answer rule, ${c.runnable_heat_only} for heat and energy`],
      ['Official suites', Object.keys(suiteTasks).length, Object.keys(suiteTasks).map(f => `${NAME(f)} (${suiteTasks[f].size} tasks)`).join(', ')],
      ['With our measurements', IDX.filter(t => t.setups > 0).length, 'task versions with measured heat, energy and time'],
      ['Every file checked', MAN.files_checked, 'each download carries its sha256']]) +
    `<h3>The menu</h3><table><tbody>${kinds.map(([k, v]) => `<tr><td class="left">${E(k)}</td><td>${v}</td></tr>`).join('')}</tbody></table>` +
    `<div class="hgc-acts">${dlAll()}<a href="#run">Execute it yourself</a><a href="#tasks">The suite as run in the campaign</a></div>` +
    `<p class="status">Every file is served from this site; hover a button for its sha256. <code>RULES.md</code> states how to execute the work and how to check an answer.</p>` +
    `<p class="status">${IDX.length} task versions of ${new Set(IDX.map(t => t.id)).size} tasks (a restored question is a new version of its task). Family is the catalog's grouping (${new Set(IDX.map(t => t.family)).size} values); <a href="#science">How the numbers are made</a> groups the same work into finer kinds.</p>` +
    `<div class="controls"><label>Search<input id="cq" placeholder="task, question, tool…" size="26"></label>${opt('cf', 'Family', uniq(t => t.family))}${opt('cw', 'Workflow', uniq(t => t.workflows), x => WF[x] || x)}
     ${opt('cg', 'Status', ['ready to run', 'measurements'])}${opt('cc', 'Version history', Object.keys(COMPAT), x => COMPAT[x][0])}${opt('ck', 'Checker', uniq(t => t.checker))}
     <label>Tools<select id="ct"><option value="">all</option><option value="with">with tools</option><option value="without">without tools</option></select></label>
     <label class="chk"><input type="checkbox" id="cm"> measured only</label></div><p class="status" id="cn"></p><div id="cout"></div>
     <h2>Choose your own tasks</h2><p>Tick runnable tasks in the table to collect their entries in one file. A set of chosen tasks is never ranked with the official suites.</p><div id="csel"><p class="status">No task ticked.</p></div>`;
  const picked = new Set();
  const render = () => {
    const q = $v('cq').toLowerCase(), f = $v('cf'), w = $v('cw'), g = $v('cg'), cc = $v('cc'), k = $v('ck'), tl = $v('ct'), m = root.querySelector('#cm').checked;
    const rows = IDX.filter(t => (!q || JSON.stringify([t.id, t.title, t.start, t.tools, t.note, t.family]).toLowerCase().includes(q)) && (!f || t.family === f) && (!w || t.workflows.includes(w))
      && (!g || group(t) === g) && (!cc || t.compat === cc) && (!k || (t.checker ?? 'none') === k) && (!tl || (tl === 'with') === (t.tools.length > 0)) && (!m || t.setups > 0));
    root.querySelector('#cn').textContent = `${rows.length} of ${IDX.length} task versions`;
    root.querySelector('#cout').innerHTML = h.table(['', 'Task', 'Family', 'Workflows', 'Status', 'Checker', 'Setups measured', 'Median TEG eq. s', 'Median peak °C', 'Median energy kJ', 'Median s', 'Success'],
      rows.map(t => [{ h: t.execution === 'runnable' ? `<input type="checkbox" data-pick="${E(ref(t))}"${picked.has(ref(t)) ? ' checked' : ''} aria-label="add ${E(ref(t))} to my suite">` : '', v: '' },
        { h: `<a href="#workload/${encodeURIComponent(ref(t))}">${E(t.title || t.id)}</a><br><small class="status">${E(ref(t))}</small>`, v: t.id, left: true },
        E(t.family), E(t.workflows.map(x => WF[x] || x).join(', ')), { h: chip(EXEC, t.execution) + chip(VERI, t.verification), v: group(t), left: true },
        E(t.checker ?? 'none'), t.setups, { h: n(t.teg, 1), v: t.teg }, { h: n(t.peak, 1), v: t.peak }, { h: n(t.energy == null ? null : t.energy / 1000, 2), v: t.energy }, { h: n(t.seconds, 1), v: t.seconds },
        { h: t.share_lo == null ? (t.setups ? '<span class="status">no verdict</span>' : '—') : t.share_lo === t.share_hi ? n(100 * t.share_lo, 0) + '%' : `${n(100 * t.share_lo, 0)} to ${n(100 * t.share_hi, 0)}%`, v: t.share_hi ?? -1 }]));
    h.sortable(root.querySelector('#cout'));
    root.querySelectorAll('input[data-pick]').forEach(x => x.onchange = () => { x.checked ? picked.add(x.dataset.pick) : picked.delete(x.dataset.pick); suite(); });
  };
  const suite = () => {
    const box = root.querySelector('#csel'), P = IDX.filter(t => picked.has(ref(t)));
    if (!P.length) { box.innerHTML = '<p class="status">No task ticked.</p>'; return; }
    const wf = P.map(t => new Set(t.workflows)).reduce((a, b) => new Set([...a].filter(x => b.has(x))));
    box.innerHTML = `<p>${P.length} tasks · shared workflows: ${wf.size ? [...wf].map(x => WF[x] || x).join(', ') : '<b>none</b>: these tasks cannot be executed in one workflow'}</p>` +
      `<div class="hgc-acts"><button type="button" id="cget">Download their entries (JSON lines)</button></div>`;
    box.querySelector('#cget').onclick = async () => {
      const rows = await Promise.all(P.map(t => get(D + 'tasks/' + encodeURIComponent(ref(t)) + '.json')));
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([rows.filter(Boolean).map(r => JSON.stringify(r)).join('\n') + '\n'], { type: 'application/jsonl' }));
      a.download = 'my_tasks.jsonl'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
  };
  const $v = id => root.querySelector('#' + id).value, IDS = ['cq', 'cf', 'cw', 'cg', 'cc', 'ck', 'ct', 'cm'];
  // the filters are kept for this visit (session storage), so coming back from a task shows the same list
  try { const saved = JSON.parse(sessionStorage.getItem('hgc-filters') || '{}'); IDS.forEach(id => { const el = root.querySelector('#' + id); if (id in saved) id === 'cm' ? (el.checked = saved[id]) : (el.value = saved[id]); }); } catch (e) { /* storage unavailable: start unfiltered */ }
  const keep = () => { try { sessionStorage.setItem('hgc-filters', JSON.stringify(Object.fromEntries(IDS.map(id => [id, id === 'cm' ? root.querySelector('#cm').checked : $v(id)])))); } catch (e) { /* not kept */ } };
  IDS.forEach(id => root.querySelector('#' + id)[id === 'cq' ? 'oninput' : 'onchange'] = () => { keep(); render(); });
  render();
}

// ---------- one task version, five tabs
const TABS = [['definition', 'Definition'], ['execution', 'Execution'], ['verification', 'Verification'], ['measurements', 'Measurements'], ['execute', 'Execute it yourself']];
async function task(root, h, id, tab) {
  const t = await get(D + 'tasks/' + encodeURIComponent(id) + '.json');
  if (!t) { root.innerHTML = h.head('Workload catalog', 'Task not found', `No entry ${E(id)} in catalog ${E(MAN.version)}. <a href="#catalog">Back to the catalog</a>.`); return; }
  tab = tab === 'reproduce' ? 'execute' : TABS.some(x => x[0] === tab) ? tab : 'definition';   // old links keep working
  const r = ref(t), other = IDX.filter(x => x.id === t.task_id && x.v !== t.task_version);
  const top = CSS + h.head('Workload catalog · ' + E(t.family), E(t.title || t.task_id), `<code>${E(r)}</code> · ${E((t.workflows || []).map(x => WF[x] || x).join(', '))}`) +
    `<p class="status"><a href="#catalog" id="hgc-back">← Workload catalog</a></p>` +
    `<p>${chip(EXEC, t.execution)}${chip(VERI, t.verification)}${chip(COMPAT, t.campaign_compatibility)}</p>` +
    (t.note ? `<p class="status">${E(t.note)}</p>` : '') +
    (t.supersedes ? `<p class="status">Replaces <a href="#workload/${encodeURIComponent(t.supersedes)}">${E(t.supersedes)}</a>; measurements stay with the version they were made on.</p>` : '') +
    (other.length ? `<p class="status">Other versions: ${other.map(x => `<a href="#workload/${encodeURIComponent(ref(x))}">${E(ref(x))}</a>`).join(', ')}</p>` : '') +
    `<div class="hg-tabs" role="tablist">${TABS.map(([k, l]) => `<a href="#workload/${encodeURIComponent(r)}/${k}" role="tab" class="${k === tab ? 'on' : ''}">${l}</a>`).join('')}</div>`;
  root.innerHTML = top + `<div class="panel">${({ definition, execution, verification, measurements, execute })[tab](t, h)}</div><p class="status"><a href="#catalog">All task versions</a> · catalog ${E(MAN.version)}</p>`;
  h.sortable(root); wireCopy(root);
  // moving between the tabs of one task replaces the history entry, so the browser's Back returns to the catalog in one step
  root.querySelectorAll(`a[href^="#workload/${encodeURIComponent(r)}/"]`).forEach(a => a.onclick = e => { e.preventDefault(); location.replace(a.getAttribute('href')); });
}
function definition(t) {
  const I = t.input || {}, S = t.source || {}, turns = I.turns || [];
  return `<h3>What the model is asked</h3>${turns.length ? turns.map((q, i) => `<div class="hgc-turn">${turns.length > 1 ? `<small>turn ${i + 1} of ${turns.length}</small>` : ''}<div class="hgc-pre">${E(q)}</div></div>`).join('') : '<p class="status">The question is not in the public files (see the note above).</p>'}
    ${(I.files || []).length ? `<h3>Input files</h3><p>${I.files.map(E).join('<br>')}</p>` : ''}${I.state ? `<h3>Starting state</h3><p><code>${E(I.state)}</code></p>` : ''}
    ${I.fetch ? `<h3>Retrieved from the source</h3><pre class="hgc-pre">${E(JSON.stringify(I.fetch, null, 1))}</pre>` : ''}
    <h3>Tools</h3><p>${(t.tools || []).length ? t.tools.map(E).join(', ') : 'none'}</p>
    <h3>Source</h3><p>${E(S.name)} · item <code>${E(S.item)}</code> · license ${E(S.license)}${S.redistributed != null ? ` · ${S.redistributed ? 'redistributed in the catalog' : 'fetched from the source, not redistributed'}` : ''}${S.url ? ` · <a href="${E(S.url)}" rel="noopener">source</a>` : ''}</p>`;
}
function execution(t) {
  const B = t.budget || {};
  return `<h3>Workflows</h3><p>${(t.workflows || []).map(x => WF[x] || x).join(', ')}</p><h3>Budget</h3>` +
    `<table><tbody>${[['Output tokens per model call, at most', B.max_output_tokens], ['Attempts', B.attempts], ['Agent steps, at most', B.max_steps], ['Timeout, s', B.timeout_s]]
      .map(([k, v]) => `<tr><td class="left">${k}</td><td>${v == null ? 'not limited' : E(v)}</td></tr>`).join('')}</tbody></table>` +
    `<p class="status">Message templates and generation settings of each workflow are in <code>methods.json</code>, the same for every task of a workflow; <code>RULES.md</code> states the execution.</p>`;
}
const KNOWN = { number: 'a stated number equals the expected one', all_numbers: 'every expected number appears', text: 'the expected text appears', words: 'the required words appear',
  code_cases: 'the submitted function must pass the test cases listed below, run in an isolated environment', unit_tests: 'the submitted code must pass the unit tests, run in an isolated environment', tool_state: 'the final state of the tools equals the reference', grounded_file: 'the answer is grounded in the given file' };
function verification(t) {
  const C = t.checker;
  if (!C) return `<p>No automatic check: ${t.verification === 'unavailable' ? 'no rule can decide whether the answer of this task is correct, so its goals count for heat and never for success.' : 'not stated.'}</p>`;
  const ex = C.examples || {};
  return `<h3>Checker</h3><p><code>${E(C.type)}</code>: ${E(KNOWN[C.type] || 'a checker type this page does not describe yet; RULES.md defines it')}</p>` +
    `<h3>Parameters</h3><pre class="hgc-pre">${E(JSON.stringify(C.params ?? {}, null, 1))}</pre>` +
    (ex.pass != null || ex.fail != null ? `<h3>Examples</h3><p><b>passes:</b></p><pre class="hgc-pre">${E(typeof ex.pass === 'string' ? ex.pass : JSON.stringify(ex.pass, null, 1))}</pre><p><b>fails:</b></p><pre class="hgc-pre">${E(typeof ex.fail === 'string' ? ex.fail : JSON.stringify(ex.fail, null, 1))}</pre>` : '');
}
function measurements(t, h) {
  const M = t.measured || [];
  if (!M.length) return '<p>No measurements of this version in the released data.</p>';
  return `<p class="status">Measured on this version only (${E(ref(t))}). TEG is the median per goal with its 25th to 75th percentile. Assessed counts the goals that received a verdict; a goal without one counts for heat, never for success.</p>` +
    h.table(['Population', 'Machine', 'Setup', 'Engine', 'Workflow', 'Goals run', 'Assessed', 'Successful', 'TEG eq. s', 'TCG', 'Peak °C', 'Energy kJ', 's', 'Boundary', 'Goals on this site'],
      M.map(m => [E(m.population), E(m.machine), { h: E(m.setup), v: m.setup, left: true }, E(m.engine), E(WF[m.workflow] || m.workflow), m.goals, m.with_verdict ?? '—', { h: m.success_share == null ? '<span class="status">no verdict</span>' : String(m.successful ?? '—'), v: m.successful ?? -1 },
        { h: `${n(m.teg, 1)}<br><small class="status">${n(m.teg_p25, 1)} to ${n(m.teg_p75, 1)}</small>`, v: m.teg }, { h: n(m.tcg, 2), v: m.tcg }, { h: n(m.peak_c, 1), v: m.peak_c },
        { h: n(m.energy_j == null ? null : m.energy_j / 1000, 2), v: m.energy_j }, { h: n(m.seconds, 1), v: m.seconds }, { h: `<small>${E(m.boundary)}</small>`, v: m.boundary, left: true },
        { h: (m.site_goals || []).map(g => `<a href="#goal/${g}">${g}</a>`).join(' ') || '—', v: (m.site_goals || []).length, left: true }]));
}
function execute(t) {
  const r = ref(t);
  if (t.execution !== 'runnable') return `<p>This version comes with its measurements; its note says how it was run.${t.note ? ' ' + E(t.note) : ''}</p>`;
  const wf = t.workflows || [], suites = Object.entries(MAN.suites || {});
  return `<h3>Execute it with your own tools</h3><ol>
    <li>Send the question${(t.input?.turns || []).length > 1 ? 's, turn by turn,' : ''} under <a href="#workload/${encodeURIComponent(r)}/definition">Definition</a> with the message template of the workflow (${E(wf.map(x => WF[x] || x).join(', '))}) in <code>methods.json</code>.</li>
    <li>Stay within the budget under <a href="#workload/${encodeURIComponent(r)}/execution">Execution</a>; in a suite, rest before every goal as its suite file states.</li>
    <li>${t.verification === 'automatic' ? `Check the answer with the rule under <a href="#workload/${encodeURIComponent(r)}/verification">Verification</a>, as <code>RULES.md</code> states.` : 'No rule can decide whether the answer is correct: the goal counts for heat and energy.'}</li></ol>` +
    `<p class="status">A set of chosen tasks is never ranked with the official suites${suites.length ? ` (official: ${suites.map(([k]) => E(k)).join(', ')})` : ''}.</p>` +
    `<div class="hgc-acts">${dl('RULES.md', 'RULES.md')}${dl('methods.json', 'methods.json')}<a href="${D}tasks/${encodeURIComponent(r)}.json" download>This entry as JSON</a></div>`;
}

// ---------- execute one leaderboard row yourself: the tasks it ran, their catalog status, the published numbers to compare with
async function reproduceRow(root, h, id) {
  const [model, precision, suite] = decodeURIComponent(id).split('|'), setup = `${model} ${precision}`.toLowerCase(), wf = /agentic|agent/.test(suite) ? 'agent' : 'single_call';
  const [reg, camp, lb] = await Promise.all([get(D + 'suites.json'), get('data/campaign/suites.json'), get('data/campaign/leaderboard.json')]);
  const row = ((lb || {}).rows || []).find(r => r.model === model && String(r.precision) === precision && r.suite === suite) || {};
  const fam = String(suite).split(' ')[0], official = Object.entries(reg || {}).find(([k, s]) => k.split(' ')[0] === fam && s.workflow === wf);
  const mine = t => t.m.find(m => m.population === 'campaign' && String(m.setup).toLowerCase() === setup && m.workflow === wf);
  // the tasks: the official catalog suite where one exists, else the campaign's own list for this suite (never inferred from measurements)
  const pick = tid => { const vs = IDX.filter(t => t.id === tid); return vs.find(mine) || vs.sort((x, y) => y.v - x.v)[0]; };
  const listed = official ? [] : (((camp || {})[suite] || {}).tasks || []);
  const T = official ? IDX.filter(t => official[1].tasks.includes(ref(t))) : listed.map(pick).filter(Boolean);
  const absent = listed.filter(tid => !IDX.some(t => t.id === tid));   // campaign tasks without a catalog entry: named, never dropped silently
  const heat = !!row.heat_only || row.heat_goals_n != null && row.verified_n == null;
  const counts = heat ? `Goals run ${row.goals_run ?? '—'} · in the heat analysis ${row.heat_goals_n ?? '—'} · success not measured: the harness kept the agent from using the tools of this suite, so it is reported for heat only.`
    : `Goals run ${row.goals_run ?? '—'} · in the ranking ${row.in_scope_n ?? '—'} · with a verdict ${row.with_verdict_n ?? '—'} · successful ${row.verified_n ?? '—'}.`;
  const lead = official ? `This comparison uses the ${official[1].tasks.length} eligible campaign tasks of this suite. The public suite <b>${E(official[0])}</b> (fingerprint <code>${E(official[1].fingerprint)}</code>) recreates those task definitions; its execution boundary differs from the historical campaign (below).`
    : `This row ran the campaign's ${E(suite)} suite (${T.length} tasks, listed from the campaign's own suite file). It is not an official suite of the catalog; each task's status says what can be run today.`;
  const warn = `<p class="hgc-note">Boundary: the campaign numbers count the whole goal, harness waiting included. Your own execution counts what your tools count. Compare model time and tokens directly and heat with care. <code>RULES.md</code> states how to execute the work.</p>`;
  root.innerHTML = CSS + h.head('Execute this row yourself', `${E(model)} ${E(precision)} · ${E(String(suite).replace('linear', 'single call'))}`, lead) + `<p><b>${counts}</b></p>` + warn +
    (official ? `<div class="hgc-acts">${dl('Suite file ' + fam + '.yaml', fam + '.yaml')}${dl('RULES.md', 'RULES.md')}${dl('methods.json', 'methods.json')}</div>` : '') +
    h.table(['Task', 'Status', 'Goals run', 'Assessed', 'Successful', 'TEG eq. s', 'Peak °C', 'Energy kJ', 's'], T.map(t => { const m = mine(t) || {};
      return [{ h: `<a href="#workload/${encodeURIComponent(ref(t))}">${E(t.title || t.id)}</a><br><small class="status">${E(ref(t))}</small>`, v: t.id, left: true }, { h: chip(EXEC, t.execution) + chip(VERI, t.verification), v: group(t), left: true },
        m.goals ?? '—', m.goals ? (m.with_verdict ?? '—') : '—', { h: !m.goals ? '—' : m.success_share == null ? '<span class="status">no verdict</span>' : String(m.successful ?? '—'), v: m.successful ?? -1 },
        { h: n(m.teg, 1), v: m.teg }, { h: n(m.peak_c, 1), v: m.peak_c }, { h: n(m.energy_j == null ? null : m.energy_j / 1000, 2), v: m.energy_j }, { h: n(m.seconds, 1), v: m.seconds }]; })) +
    (absent.length ? `<p class="hgc-note">${absent.length} of the ${listed.length} tasks of this suite have no entry in catalog ${E(MAN.version)}: ${absent.map(E).join(', ')}.</p>` : '') +
    `<p class="status">Per task numbers are the medians per goal for this setup on the GB10. <a href="#leaderboard">Back to the leaderboard</a>.</p>`;
  h.sortable(root); wireCopy(root);
}

export async function catalogView(root, arg, h) {
  if (!(await load())) { root.innerHTML = h.head('Workload catalog', 'The catalog is not in this build', 'The release builds it from the released workload catalog (scripts/build_catalog.py). <a href="#tasks">The suite as run in the campaign</a> is available.'); return; }
  const [a, ...rest] = String(arg || '').split('/');
  if (a === 'reproduce') return reproduceRow(root, h, rest.join('/'));
  return list(root, h);
}
export async function workloadView(root, arg, h) {
  if (!(await load())) return catalogView(root, '', h);
  const parts = String(arg || '').split('/'), id = decodeURIComponent(parts[0] || ''), tab = parts[1];
  return task(root, h, id.includes('@') ? id : (IDX.filter(t => t.id === id).sort((x, y) => y.v - x.v)[0] ? ref(IDX.filter(t => t.id === id).sort((x, y) => y.v - x.v)[0]) : id), tab);
}
