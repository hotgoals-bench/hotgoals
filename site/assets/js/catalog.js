// Workload Catalog: discover, select, download and reproduce the HotGoals workloads (HGWC).
// Reads only the files built from the released package (data/catalog/): nothing here is typed by hand. Measurements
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
const EXEC = { runnable: ['can be run', 'var(--good)'], historical: ['historical', 'var(--sub)'] };
const VERI = { automatic: ['checked automatically', 'var(--good)'], unavailable: ['no automatic check', 'var(--hot)'] };
const COMPAT = { matched: ['same as the campaign', 'var(--good)'], modified: ['the campaign ran something else', 'var(--bad)'], unestablished: ['link to the campaign not proven', 'var(--sub)'] };
const chip = (map, k) => { const [l, c] = map[k] || [k || 'unknown', 'var(--sub)']; return `<span class="hgc-chip" style="border-color:${c};color:${c}">${E(l)}</span>`; };
const group = t => t.execution === 'historical' ? 'historical' : t.verification === 'automatic' ? 'run and check' : 'run, heat only';
const share = m => m.success_share == null ? '<span class="status">no verdict</span>' : n(100 * m.success_share, 0) + '%';
const CSS = `<style id="hgc-css">.hgc-chip{display:inline-block;border:1px solid;border-radius:999px;padding:1px 8px;margin:2px 4px 2px 0;font-size:12px;white-space:nowrap}
.hgc-note{border-left:3px solid var(--hot);padding:6px 12px;margin:8px 0;background:var(--surface2,rgba(127,127,127,.06));font-size:14px}
.hgc-acts{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}.hgc-acts a,.hgc-acts button{font:inherit;font-size:13.5px;padding:7px 14px;border-radius:999px;border:1px solid var(--line2,#4a6178);background:transparent;color:inherit;text-decoration:none;cursor:pointer}
.hgc-acts .off{opacity:.55;cursor:not-allowed}.hgc-pre{white-space:pre-wrap;word-break:break-word;font-size:13px}
.hgc-turn{border:1px solid var(--line,#30445a);border-radius:8px;padding:8px 12px;margin:6px 0}.hgc-turn small{display:block;opacity:.7}
.hgc-cmd{position:relative}.hgc-cmd button{position:absolute;top:6px;right:6px;font-size:12px}</style>`;

// where the package can be downloaded: only when its repository is public (the release config sets the address)
function dl(label, path, raw) {
  if (!MAN.url) return `<span class="off" title="available when the package repository is public">${E(label)}</span>`;
  const href = path ? `${MAN.url}/${raw ? 'raw' : 'blob'}/${MAN.ref}/${path}` : MAN.url;
  return `<a href="${E(href)}" rel="noopener">${E(label)}</a>`;
}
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
  root.innerHTML = CSS + h.head('Workload catalog', 'The same work, on your model and machine',
    `HotGoals Workload Catalog ${E(MAN.version)}, fingerprint <code>${E(String(MAN.fingerprint).slice(0, 16))}</code>: ${c.entries} task versions. Each states separately whether it can be run from public files, whether an answer is checked automatically, and whether it is the same work the campaign measured. Measurements come from the released data and belong to one task version.`) +
    h.cards([['Run and check', c.runnable_checked, 'runnable, checked automatically'], ['Run, heat only', c.runnable_heat_only, 'runnable, no automatic check'], ['Historical', c.historical, 'measured, cannot be run from public files'],
      ['Same as the campaign', c.matched, `${c.modified} modified, ${c.unestablished} not proven`]]) +
    `<div class="hgc-acts">${dl('Download the package')}${dl('catalog.jsonl', MAN.catalog_path)}${dl('Common suite file', 'hotgoals_workloads/data/suites/common.yaml')}<a href="#run">Run it on your machine</a><a href="#tasks">The suite as run in the campaign</a></div>` +
    (MAN.url ? '' : `<p class="status">Download buttons open when the package repository is public. Until then every definition, rule and measurement is on these pages.</p>`) +
    `<div class="controls"><label>Search<input id="cq" placeholder="task, question, tool…" size="26"></label>${opt('cf', 'Family', uniq(t => t.family))}${opt('cw', 'Workflow', uniq(t => t.workflows), x => WF[x] || x)}
     ${opt('cg', 'Status', ['run and check', 'run, heat only', 'historical'])}${opt('cc', 'Campaign', Object.keys(COMPAT), x => COMPAT[x][0])}${opt('ck', 'Checker', uniq(t => t.checker))}
     <label>Tools<select id="ct"><option value="">all</option><option value="with">with tools</option><option value="without">without tools</option></select></label>
     <label class="chk"><input type="checkbox" id="cm"> measured only</label></div><p class="status" id="cn"></p><div id="cout"></div>
     <h2>Build your own suite</h2><p>Tick runnable tasks in the table. The command writes the suite file with its own fingerprint. Custom suites are never ranked with the official ones.</p><div id="csel"><p class="status">No task ticked.</p></div>`;
  const picked = new Set();
  const render = () => {
    const q = $v('cq').toLowerCase(), f = $v('cf'), w = $v('cw'), g = $v('cg'), cc = $v('cc'), k = $v('ck'), tl = $v('ct'), m = root.querySelector('#cm').checked;
    const rows = IDX.filter(t => (!q || JSON.stringify([t.id, t.title, t.start, t.tools, t.note, t.family]).toLowerCase().includes(q)) && (!f || t.family === f) && (!w || t.workflows.includes(w))
      && (!g || group(t) === g) && (!cc || t.compat === cc) && (!k || (t.checker ?? 'none') === k) && (!tl || (tl === 'with') === (t.tools.length > 0)) && (!m || t.setups > 0));
    root.querySelector('#cn').textContent = `${rows.length} of ${IDX.length} task versions`;
    root.querySelector('#cout').innerHTML = h.table(['', 'Task', 'Family', 'Workflows', 'Status', 'Checker', 'Setups measured', 'Median TEG eq. s', 'Median peak °C', 'Median energy kJ', 'Median s', 'Success'],
      rows.map(t => [{ h: t.execution === 'runnable' ? `<input type="checkbox" data-pick="${E(ref(t))}"${picked.has(ref(t)) ? ' checked' : ''} aria-label="add ${E(ref(t))} to my suite">` : '', v: '' },
        { h: `<a href="#workload/${encodeURIComponent(ref(t))}">${E(t.title || t.id)}</a><br><small class="status">${E(ref(t))}</small>${t.note ? `<br><small>${E(t.note)}</small>` : ''}`, v: t.id, left: true },
        E(t.family), E(t.workflows.map(x => WF[x] || x).join(', ')), { h: chip(EXEC, t.execution) + chip(VERI, t.verification) + chip(COMPAT, t.compat), v: group(t), left: true },
        E(t.checker ?? 'none'), t.setups, { h: n(t.teg, 1), v: t.teg }, { h: n(t.peak, 1), v: t.peak }, { h: n(t.energy == null ? null : t.energy / 1000, 2), v: t.energy }, { h: n(t.seconds, 1), v: t.seconds },
        { h: t.share_lo == null ? (t.setups ? '<span class="status">no verdict</span>' : '—') : t.share_lo === t.share_hi ? n(100 * t.share_lo, 0) + '%' : `${n(100 * t.share_lo, 0)} to ${n(100 * t.share_hi, 0)}%`, v: t.share_hi ?? -1 }]));
    h.sortable(root.querySelector('#cout'));
    root.querySelectorAll('input[data-pick]').forEach(x => x.onchange = () => { x.checked ? picked.add(x.dataset.pick) : picked.delete(x.dataset.pick); suite(); });
  };
  const suite = () => {
    const box = root.querySelector('#csel'), P = IDX.filter(t => picked.has(ref(t)));
    if (!P.length) { box.innerHTML = '<p class="status">No task ticked.</p>'; return; }
    const wf = P.map(t => new Set(t.workflows)).reduce((a, b) => new Set([...a].filter(x => b.has(x))));
    box.innerHTML = `<p>${P.length} tasks · shared workflows: ${wf.size ? [...wf].map(x => WF[x] || x).join(', ') : '<b>none</b>: these tasks cannot form one suite'}</p>` +
      (wf.size ? cmd(`hotgoals suite ${P.map(ref).join(' ')} --out my_suite.yaml`) : '');
    wireCopy(box);
  };
  const $v = id => root.querySelector('#' + id).value;
  ['cq', 'cf', 'cw', 'cg', 'cc', 'ck', 'ct', 'cm'].forEach(id => root.querySelector('#' + id)[id === 'cq' ? 'oninput' : 'onchange'] = render);
  render();
}

// ---------- one task version, five tabs
const TABS = [['definition', 'Definition'], ['execution', 'Execution'], ['verification', 'Verification'], ['measurements', 'Measurements'], ['reproduce', 'Reproduce']];
async function task(root, h, id, tab) {
  const t = await get(D + 'tasks/' + encodeURIComponent(id) + '.json');
  if (!t) { root.innerHTML = h.head('Workload catalog', 'Task not found', `No entry ${E(id)} in catalog ${E(MAN.version)}. <a href="#catalog">Back to the catalog</a>.`); return; }
  tab = TABS.some(x => x[0] === tab) ? tab : 'definition';
  const r = ref(t), other = IDX.filter(x => x.id === t.task_id && x.v !== t.task_version);
  const top = CSS + h.head('Workload catalog · ' + E(t.family), E(t.title || t.task_id), `<code>${E(r)}</code> · ${E((t.workflows || []).map(x => WF[x] || x).join(', '))}`) +
    `<p>${chip(EXEC, t.execution)}${chip(VERI, t.verification)}${chip(COMPAT, t.campaign_compatibility)}</p>` +
    (t.note ? `<div class="hgc-note">${E(t.note)}</div>` : '') +
    (t.supersedes ? `<p class="status">Replaces <a href="#workload/${encodeURIComponent(t.supersedes)}">${E(t.supersedes)}</a>; measurements stay with the version they were made on.</p>` : '') +
    (other.length ? `<p class="status">Other versions: ${other.map(x => `<a href="#workload/${encodeURIComponent(ref(x))}">${E(ref(x))}</a>`).join(', ')}</p>` : '') +
    `<div class="hg-tabs" role="tablist">${TABS.map(([k, l]) => `<a href="#workload/${encodeURIComponent(r)}/${k}" role="tab" class="${k === tab ? 'on' : ''}">${l}</a>`).join('')}</div>`;
  root.innerHTML = top + `<div class="panel">${({ definition, execution, verification, measurements, reproduce })[tab](t, h)}</div><p class="status"><a href="#catalog">All task versions</a> · catalog ${E(MAN.version)}</p>`;
  h.sortable(root); wireCopy(root);
}
function definition(t) {
  const I = t.input || {}, S = t.source || {}, turns = I.turns || [];
  return `<h3>What the model is asked</h3>${turns.length ? turns.map((q, i) => `<div class="hgc-turn">${turns.length > 1 ? `<small>turn ${i + 1} of ${turns.length}</small>` : ''}<div class="hgc-pre">${E(q)}</div></div>`).join('') : '<p class="status">The question is not in the public files (see the note above).</p>'}
    ${(I.files || []).length ? `<h3>Input files</h3><p>${I.files.map(E).join('<br>')}</p>` : ''}${I.state ? `<h3>Starting state</h3><p><code>${E(I.state)}</code></p>` : ''}
    ${I.fetch ? `<h3>Retrieved from the source</h3><pre class="hgc-pre">${E(JSON.stringify(I.fetch, null, 1))}</pre>` : ''}
    <h3>Tools</h3><p>${(t.tools || []).length ? t.tools.map(E).join(', ') : 'none'}</p>
    <h3>Source</h3><p>${E(S.name)} · item <code>${E(S.item)}</code> · license ${E(S.license)}${S.redistributed != null ? ` · ${S.redistributed ? 'redistributed in the package' : 'fetched from the source, not redistributed'}` : ''}${S.url ? ` · <a href="${E(S.url)}" rel="noopener">source</a>` : ''}</p>`;
}
function execution(t) {
  const B = t.budget || {};
  return `<h3>Workflows</h3><p>${(t.workflows || []).map(x => WF[x] || x).join(', ')}</p><h3>Budget</h3>` +
    `<table><tbody>${[['Output tokens per model call, at most', B.max_output_tokens], ['Attempts', B.attempts], ['Agent steps, at most', B.max_steps], ['Timeout, s', B.timeout_s]]
      .map(([k, v]) => `<tr><td class="left">${k}</td><td>${v == null ? 'not limited' : E(v)}</td></tr>`).join('')}</tbody></table>` +
    `<p class="status">Generation settings and the agent's loop are those of the package's runner, the same for every task of a workflow.</p>`;
}
const KNOWN = { number: 'a stated number equals the expected one', all_numbers: 'every expected number appears', text: 'the expected text appears', words: 'the required words appear',
  code_cases: 'the code passes hidden test cases in a sandbox', unit_tests: 'the code passes unit tests in a sandbox', tool_state: 'the final state of the tools equals the reference', grounded_file: 'the answer is grounded in the given file' };
function verification(t) {
  const C = t.checker;
  if (!C) return `<p>No automatic check: ${t.verification === 'unavailable' ? 'no rule can judge the answer of this task, so its goals count for heat and never for success.' : 'not stated.'}</p>`;
  const ex = C.examples || {};
  return `<h3>Checker</h3><p><code>${E(C.type)}</code>: ${E(KNOWN[C.type] || 'a checker type this page does not describe yet; the package defines it')}</p>` +
    `<h3>Parameters</h3><pre class="hgc-pre">${E(JSON.stringify(C.params ?? {}, null, 1))}</pre>` +
    (ex.pass != null || ex.fail != null ? `<h3>Examples</h3><p><b>passes:</b></p><pre class="hgc-pre">${E(typeof ex.pass === 'string' ? ex.pass : JSON.stringify(ex.pass, null, 1))}</pre><p><b>fails:</b></p><pre class="hgc-pre">${E(typeof ex.fail === 'string' ? ex.fail : JSON.stringify(ex.fail, null, 1))}</pre>` : '');
}
function measurements(t, h) {
  const M = t.measured || [];
  if (!M.length) return '<p>No measurements of this version in the released data.</p>';
  return `<p class="status">Measured on this version only (${E(ref(t))}). TEG is the median per goal with its 25th to 75th percentile; success is the share of goals with a verdict that passed.</p>` +
    h.table(['Population', 'Machine', 'Setup', 'Engine', 'Workflow', 'Goals', 'With verdict', 'Success', 'TEG eq. s', 'TCG', 'Peak °C', 'Energy kJ', 's', 'Boundary', 'Goals on this site'],
      M.map(m => [E(m.population), E(m.machine), { h: E(m.setup), v: m.setup, left: true }, E(m.engine), E(WF[m.workflow] || m.workflow), m.goals, m.with_verdict ?? '—', { h: share(m), v: m.success_share ?? -1 },
        { h: `${n(m.teg, 1)}<br><small class="status">${n(m.teg_p25, 1)} to ${n(m.teg_p75, 1)}</small>`, v: m.teg }, { h: n(m.tcg, 2), v: m.tcg }, { h: n(m.peak_c, 1), v: m.peak_c },
        { h: n(m.energy_j == null ? null : m.energy_j / 1000, 2), v: m.energy_j }, { h: n(m.seconds, 1), v: m.seconds }, { h: `<small>${E(m.boundary)}</small>`, v: m.boundary, left: true },
        { h: (m.site_goals || []).map(g => `<a href="#goal/${g}">${g}</a>`).join(' ') || '—', v: (m.site_goals || []).length, left: true }]));
}
function reproduce(t) {
  const r = ref(t);
  if (t.execution !== 'runnable') return `<p>This version cannot be run from public files. It stays in the catalog for its measurements.${t.note ? ' Reason: ' + E(t.note) : ''}</p>`;
  const wf = t.workflows || [], suites = Object.entries(MAN.suites || {});
  return `<h3>See it and check an answer</h3>${cmd(`hotgoals show ${r}\nhotgoals show ${r} --measured` + (t.verification === 'automatic' ? `\nhotgoals check ${r} answer.txt` : ''))}` +
    `<h3>Run it</h3><p>On your own server and machine (see <a href="#run">Run it on your machine</a> for the configuration):</p>` +
    cmd(`hotgoals suite ${r} --out my_suite.yaml\nhotgoals run --config my_machine.yaml --suite my_suite.yaml --workflow ${wf[0] || 'agent'} --out my_result`) +
    `<p class="status">A suite made of chosen tasks is never ranked with the official ones${suites.length ? ` (official: ${suites.map(([k]) => E(k)).join(', ')})` : ''}.</p>` +
    `<div class="hgc-acts">${dl('This entry in the package', MAN.catalog_path)}<a href="${D}tasks/${encodeURIComponent(r)}.json" download>This entry as JSON</a></div>`;
}

// ---------- reproduce one leaderboard row: the tasks it ran, their catalog status, the published numbers to compare with
async function reproduceRow(root, h, id) {
  const [model, precision, suite] = decodeURIComponent(id).split('|'), setup = `${model} ${precision}`.toLowerCase(), wf = /agentic|agent/.test(suite) ? 'agent' : 'single_call';
  const reg = (await get(D + 'suites.json')) || {}, fam = String(suite).split(' ')[0], official = Object.entries(reg).find(([k, s]) => k.split(' ')[0] === fam && s.workflow === wf);
  const mine = t => t.m.find(m => m.population === 'campaign' && String(m.setup).toLowerCase() === setup && m.workflow === wf);
  const common = new Set(Object.entries(reg).filter(([k, s]) => k.startsWith('common') && s.workflow === wf).flatMap(([, s]) => s.tasks));
  const T = official ? IDX.filter(t => official[1].tasks.includes(ref(t))) : IDX.filter(t => mine(t) && !common.has(ref(t)));
  root.innerHTML = CSS + h.head('Reproduce this row', `${E(model)} ${E(precision)} · ${E(String(suite).replace('linear', 'single call'))}`,
    official ? `The row ran the official suite <b>${E(official[0])}</b> (${official[1].tasks.length} tasks, fingerprint <code>${E(official[1].fingerprint)}</code>). Run the same suite on your server and compare task by task with the numbers measured for this row.`
      : `This row's suite is not an official suite of the package. The table lists the catalog entries this setup was measured on in it; their status says what can be run today.`) +
    (official ? cmd(`hotgoals run --config my_machine.yaml --suite ${fam} --workflow ${wf} --out my_result\nhotgoals submission my_result --out my-machine-${fam}-1`) : '') +
    h.table(['Task', 'Status', 'Goals', 'Success', 'TEG eq. s', 'Peak °C', 'Energy kJ', 's'], T.map(t => { const m = mine(t) || {};
      return [{ h: `<a href="#workload/${encodeURIComponent(ref(t))}">${E(t.title || t.id)}</a><br><small class="status">${E(ref(t))}</small>`, v: t.id, left: true }, { h: chip(EXEC, t.execution) + chip(VERI, t.verification) + chip(COMPAT, t.compat), v: group(t), left: true },
        m.goals ?? '—', { h: m.goals ? share(m) : '—', v: m.success_share ?? -1 }, { h: n(m.teg, 1), v: m.teg }, { h: n(m.peak_c, 1), v: m.peak_c }, { h: n(m.energy_j == null ? null : m.energy_j / 1000, 2), v: m.energy_j }, { h: n(m.seconds, 1), v: m.seconds }]; })) +
    `<p class="status">Numbers are the medians per goal for this setup on the GB10, boundary "whole goal, harness waiting included"; a run with the package measures model time without that waiting, so compare model time and tokens directly and heat with care. <a href="#leaderboard">Back to the leaderboard</a>.</p>`;
  h.sortable(root); wireCopy(root);
}

export async function catalogView(root, arg, h) {
  if (!(await load())) { root.innerHTML = h.head('Workload catalog', 'The catalog is not in this build', 'The release builds it from the hotgoals-workloads package (scripts/build_catalog.py). <a href="#tasks">The suite as run in the campaign</a> is available.'); return; }
  const [a, ...rest] = String(arg || '').split('/');
  if (a === 'reproduce') return reproduceRow(root, h, rest.join('/'));
  return list(root, h);
}
export async function workloadView(root, arg, h) {
  if (!(await load())) return catalogView(root, '', h);
  const parts = String(arg || '').split('/'), id = decodeURIComponent(parts[0] || ''), tab = parts[1];
  return task(root, h, id.includes('@') ? id : (IDX.filter(t => t.id === id).sort((x, y) => y.v - x.v)[0] ? ref(IDX.filter(t => t.id === id).sort((x, y) => y.v - x.v)[0]) : id), tab);
}
