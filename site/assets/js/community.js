// Taking part: how to submit (Contribute) and the outside results (Community), from data/community/index.json,
// which the publishing job builds after re-validating every submission. Outside results are never mixed into the
// campaign ranking. Labels: submitted, recalculated (our tool reproduces the numbers from the submitter's own readings),
// within tolerance (another submission with the same comparable method and different recordings agrees within the tolerance).
import { D, getJSON, esc, f } from './kit.js';

const $ = id => document.getElementById(id);
const head = (eye, title, lead) => `<div class="eyebrow">${esc(eye)}</div><h1>${title}</h1>${lead ? `<p class="lead">${lead}</p>` : ''}`;
const pre = s => `<pre class="cmd">${esc(s)}</pre>`;
const LABELS = [
  ['submitted', 'U', 'the pull request exists; nothing is confirmed yet', 'opening the pull request'],
  ['recalculated', 'D', 'every check passed: our tool reproduces the numbers from the submitter’s own readings', 'the validator, automatically'],
  ['within tolerance', 'M', 'another recalculated submission with the same comparable method and different recordings lies within the tolerance; agreement, not proof of independence', 'the community build, automatically'],
];
const REQUIRED = { machine: ['name', 'accelerator', 'cpu', 'memory_gb', 'cooling', 'os'], software: ['engine', 'engine_version', 'model', 'precision', 'runner'], suite: ['name', 'version', 'workflow'],
  measurement: ['sensor', 'sampling_s', 'heatspan_version', 'params_hash', 'baseline_c', 'baseline_rule'], results: ['goals', 'with_verdict', 'successes', 'success_rate', 'tesg', 'tcsg', 'successful_goals_per_hour', 'peak_p50'] };

export function previewSubmission(S) {
  const e = [];
  if (!S || typeof S !== 'object') return ['not a JSON object'];
  if (S.schema !== 'hotgoals-submission/1') e.push("schema must be 'hotgoals-submission/1'");
  for (const [sec, keys] of Object.entries(REQUIRED)) {
    if (!S[sec] || typeof S[sec] !== 'object') { e.push(`section ${sec} is missing`); continue; }
    for (const k of keys) if (S[sec][k] == null || S[sec][k] === '') e.push(`${sec}.${k} is missing or empty`);
  }
  if (!Array.isArray(S.sessions) || !S.sessions.length) e.push('sessions: at least one session is required');
  if (S.measurement && S.measurement.heatspan_version && S.measurement.heatspan_version !== '1.2.1') e.push('measurement.heatspan_version must be 1.2.1');
  return e;
}

export async function contributeV2() {
  $('view').innerHTML = head('Resources', 'Contribute a result', 'Run the benchmark on your own machine and add your result. A submission is one folder of plain files: your raw temperature readings, the goal windows, the verdicts and the claimed results. A program recalculates every number from your readings before anything is published; nothing depends on trust or on talking to us.') +
    `<section class="panel"><h2>Four steps</h2><ol class="steps">
      <li><b>Record.</b> With your own tool, record die temperature once a second, with the machine idle and your model loaded for ten minutes first, then execute the tasks, marking each goal. <a href="#run">Execute the work yourself</a> gives the file formats and the rules.</li>
      <li><b>Assemble.</b> One command computes the baseline by the published rule, the HeatSpan report of every session and your results, and writes the folder:${pre('python3 scripts/hotgoals_bundle.py --out submissions/my-gpu-qwen3-4b-fp8-quick-1 --info info.json \\\n    --session s1 temps.csv windows.csv --verdicts verdicts.csv')}</li>
      <li><b>Check.</b> The same strict check the maintainers run; it lists every reason if it refuses:${pre('python3 scripts/hotgoals_validate.py submissions/my-gpu-qwen3-4b-fp8-quick-1')}</li>
      <li><b>Submit.</b> Open a pull request on the public repository that adds your folder under <code>submissions/</code>. The check runs on it automatically; after the merge your result appears under <a href="#community">Community results</a> with its label, without anyone touching it by hand.</li></ol>
      <p class="status">The format, field by field, is in <code>docs/SUBMISSION.md</code> in the repository. You need Python 3.9 or newer and HeatSpan 1.2.1.</p></section>
    <section class="panel"><h2>What the check refuses</h2><ul>
      <li>a missing field or file, readings that go back in time or are sampled more slowly than every 2 s, fewer than 60 idle readings before the first goal;</li>
      <li>a goal without a verdict, a pass or fail without its verifier and evidence, a success column that disagrees with the verdict;</li>
      <li>a baseline that is not the 25th percentile of your idle readings, a parameter hash that is not the published one;</li>
      <li>any goal whose exposure or cycling HeatSpan cannot reproduce from your readings, a session where the conservation laws fail, more than 5% of goals below 90% coverage;</li>
      <li>any claimed result (successes, success rate, TESG, TCSG, successful goals per hour, median peak) that differs from the recalculation.</li></ul></section>
    <section class="panel"><h2>Three labels</h2><div class="scroll"><table><thead><tr><th class="left">Label</th><th class="left">Meaning</th><th class="left">Set by</th></tr></thead><tbody>${LABELS.map(([n, s, m, b]) => `<tr><td class="left"><span class="ob-st ob-st-${s}">${n}</span></td><td class="left">${esc(m)}</td><td class="left">${esc(b)}</td></tr>`).join('')}</tbody></table></div>
      <p class="status">The validator recomputes reported metrics from supplied recordings. Hardware identity, workload execution and verdict provenance require separate evidence. A sensor polled once a second is not necessarily equivalent to the maximum of many readings per second, so source, update rate, reducer and baseline are recorded with every result. Outside results are shown in their own section and never mixed into the campaign ranking.</p></section>
    <section class="panel"><h2>Preview a submission.json</h2><p class="status">A quick look at the fields only, in your browser. It does not recalculate anything; the check above decides.</p>
      <textarea id="vb" rows="8" spellcheck="false" placeholder="paste submission.json"></textarea><p><button id="vgo">Preview</button> <span id="vout" class="status"></span></p></section>`;
  $('vgo').onclick = () => { let S; try { S = JSON.parse($('vb').value); } catch (e) { $('vout').textContent = 'not valid JSON: ' + e.message; return; }
    const e = previewSubmission(S); $('vout').innerHTML = e.length ? e.map(esc).join('<br>') : 'the fields are complete; now run the check, which recalculates every number'; };
}

export async function community() {
  const I = await getJSON('data/community/index.json').catch(() => null), S = I?.submissions || [];
  const st = { recalculated: 'D', 'within tolerance': 'M' };
  $('view').innerHTML = head('Results', 'Community results', 'Results that other people measured on their own machines, each recalculated from their raw readings by the published check. They are kept apart from the campaign leaderboard: different machines, rooms and baselines change every thermal number.') +
    (S.length ? `<div class="scroll"><table><thead><tr><th class="left">Label</th><th class="left">Accelerator</th><th class="left">Model and precision</th><th class="left">Suite</th><th>Goals</th><th>Success rate</th><th>TESG</th><th>TCSG</th><th>Successful goals/h</th><th>Median peak</th><th>Baseline</th><th class="left">Contributor</th><th class="left">Files</th></tr></thead><tbody>
      ${S.map(x => { const r = x.results || {}; return `<tr><td class="left"><span class="ob-st ob-st-${st[x.label] || 'U'}">${esc(x.label)}</span></td><td class="left">${esc(x.machine.accelerator)}<br><small class="status">${esc(x.machine.cooling || '')}</small></td><td class="left">${esc(x.software.model)} ${esc(x.software.precision)}<br><small class="status">${esc(x.software.engine)} ${esc(x.software.engine_version || '')}</small></td><td class="left">${esc(x.suite.name)} · ${esc(x.suite.workflow)}</td>
        <td>${r.goals ?? '—'}</td><td>${r.success_rate == null ? '—' : f(100 * r.success_rate, 1) + '%'}</td><td>${f(r.tesg, 1)}</td><td>${f(r.tcsg, 2)}</td><td>${f(r.successful_goals_per_hour, 1)}</td><td>${f(r.peak_p50, 1)} °C</td><td>${f(x.measurement?.baseline_c, 1)} °C</td><td class="left">${esc(x.contributor)}</td>
        <td class="left"><a href="data/community/${encodeURIComponent(x.id)}/submission.json">submission</a> · <a href="data/community/${encodeURIComponent(x.id)}/SHA256SUMS.json">checksums</a></td></tr>`; }).join('')}
      </tbody></table></div><p class="status">Built ${esc(I.built)}. Within tolerance means another submission with the same accelerator, model revision, precision, engine, suite version, workflow, sensor and sampling, and different recordings, lies within ${f(100 * I.tolerance.tesg, 0)}% on TESG and TCSG and ${f(I.tolerance.success_rate_points, 0)} points on success rate.</p>`
      : `<div class="panel"><p>No outside results yet.</p><p>Measure your own machine and add yours: <a href="#run">Execute the work yourself</a>, then <a href="#contribute">Contribute a result</a>. Every submission is recalculated from its raw readings before it appears here.</p></div>`);
}
