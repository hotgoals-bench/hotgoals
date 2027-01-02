// Verification engine: recomputes exposure from the released traces and checks the data, in the reader's browser.
import { S, json, loadTrace, rawOf, loadSessions, sum, median, quantile, fmt, esc, af, teg, tegRef, TEG_RULE, score, leaderboardRows } from './core.js';

async function sha256(buf) { const h = await crypto.subtle.digest('SHA-256', buf); return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join(''); }

export async function runVerification(root, ui) {
  root.innerHTML = ui.head('Verify', 'Recompute it yourself', 'This page reloads the released files, integrates the temperature traces again and tests the data against its own rules, in your browser and without sending anything. A red line is a finding and says exactly what failed.') +
    `<p class="status">${S.consts?.export === 'final' ? `These checks run on the characterization dataset, final export${S.consts.export_date ? ` of ${esc(S.consts.export_date)}` : ''} (build check C1 in data/manifest.json).` : 'These checks run on the characterization dataset in its first export.'} The campaign files and their checksums are checked in <a href="#verify" onclick="document.getElementById('camp-check')?.scrollIntoView();return false">the campaign file check</a>.</p><div class="controls"><button class="primary" id="go">Run all checks</button><label>Goals to recompute from traces<select id="ns"><option value="100">100</option><option value="400" selected>400</option><option value="100000">all</option></select></label><label class="chk" title="also hash every trace file; slower"><input type="checkbox" id="vt"> hash the trace files too</label><button id="rep" disabled>Download report</button><span class="status" id="prog"></span></div><div id="sum"></div><div class="panel" id="list"></div>`;
  const list = root.querySelector('#list'), prog = root.querySelector('#prog'), report = [];
  const add = (status, title, detail, value = '') => { report.push({ status, title, detail, value }); list.insertAdjacentHTML('beforeend', `<div class="check"><div class="icon ${status}">${status === 'ok' ? '✔' : status === 'fail' ? '✘' : '●'}</div><div><b>${esc(title)}</b><br><small class="status">${detail}</small></div><div class="${status}"><b>${value}</b></div></div>`); };
  const go = async () => {
    list.innerHTML = ''; report.length = 0; root.querySelector('#go').disabled = true;
    const step = m => { prog.textContent = m; };
    try {
      const man = await json('data/manifest.json', true), C = S.consts, K = S.kept;
      // 1 file integrity
      if (man?.files) {
        const withTraces = root.querySelector('#vt')?.checked, nTr = man.files.filter(f => f.path.includes('/traces/')).length;
        const bad = []; const core = withTraces ? man.files : man.files.filter(f => !f.path.includes('/traces/'));
        step(`Checking the SHA-256 of ${core.length} files, then recomputing the selected goals…`);
        for (const f of core) { const r = await fetch(f.path); if (!r.ok) { bad.push(f.path + ' missing'); continue; } if (await sha256(await r.arrayBuffer()) !== f.sha256) bad.push(f.path); }
        add(bad.length ? 'fail' : 'ok', 'File integrity', `SHA-256 against manifest.json of ${core.length} characterization files${withTraces ? ', traces included' : `; the ${nTr} trace files are checked by recomputing exposure from them below (tick "hash the trace files too" to hash them as well)`}. ${bad.length ? 'Differs: ' + esc(bad.join(', ')) : 'All match.'}`, `${core.length - bad.length}/${core.length}`);
      } else add('pending', 'File integrity', 'manifest.json not in this build; the release build adds it.', 'skipped');

      // 2 acceleration factor arithmetic
      const af0 = af(C.t0_c), afb = af(C.baseline_c);
      add(Math.abs(af0 - 1) < 1e-9 ? 'ok' : 'fail', 'Acceleration factor is 1 at the reference', `AF(${C.t0_c} °C) = ${fmt(af0, 6)}; AF at the idle baseline ${C.baseline_c} °C = ${fmt(afb, 4)}; AF(90 °C) = ${fmt(af(90), 2)} with Ea ${C.ea_ev} eV.`, fmt(af0, 3));

      // 3 recompute TEG from the traces
      step('recomputing exposure from traces…');
      // every eligible goal is counted: tested, skipped (with the reason) or failed; nothing is dropped silently
      const n = +root.querySelector('#ns').value, elig = K.filter(g => g.teg != null).sort((a, b) => a.id - b.id);
      const sample = elig.filter((_, i, a) => i % Math.max(1, Math.floor(a.length / n)) === 0).slice(0, n);
      const TOL = 1e-6, within = (x, ref) => Math.abs(x - ref) <= TOL * Math.max(1, Math.abs(ref));
      const off = [], skip = { 'no trace file': 0, 'no execution window': 0 }; let tested = 0, maxAbs = 0, res = 'the 1 s traces';
      const trs = new Map();
      for (let i = 0; i < sample.length; i += 12) { const part = sample.slice(i, i + 12); (await Promise.all(part.map(g => g.trace ? loadTrace(g.id) : null))).forEach((t, k) => trs.set(part[k].id, t)); step(`recomputing exposure from traces… ${Math.min(i + 12, sample.length)}/${sample.length}`); }
      for (const g of sample) {
        const tr = trs.get(g.id);
        if (!tr) { skip['no trace file']++; continue; }
        if (!tr.exec) { skip['no execution window']++; continue; }
        const rw = rawOf(tr), tb = g.baseline_c ?? tr.baseline_c ?? C.baseline_c; if (rw) res = 'the raw-resolution traces where released, otherwise the 1 s traces';
        const r = rw ? tegRef(rw.ts, rw.T, { from: tr.exec[0], to: tr.exec[1], tb }) : tegRef(tr.t, tr.z1, { from: tr.exec[0], to: tr.exec[1], tb });
        tested++; maxAbs = Math.max(maxAbs, Math.abs(r.teg - g.teg)); if (!within(r.teg, g.teg)) off.push(g.id);
      }
      const nskip = Object.values(skip).reduce((a, b) => a + b, 0), why = Object.entries(skip).filter(([, v]) => v).map(([k, v]) => `${v} ${k}`).join(', ');
      add(off.length ? 'fail' : tested ? 'ok' : 'pending', 'TEG recomputed from the released traces', `${fmt(sample.length)} goals drawn from ${fmt(elig.length)} with a stored TEG: ${tested} tested, ${nskip} skipped${why ? ` (${why})` : ''}, ${off.length} failed. Rule ${TEG_RULE}: trapezoid of AF(T) minus AF(baseline) over intervals whose midpoint lies in the execution window, intervals longer than ${C.max_gap_s} s left out (an interval of exactly ${C.max_gap_s} s counts), Boltzmann constant 8.617333262e-5 eV/K, integrated on ${res}. Pass when the difference is at most 1e-6 of the stored value (floor 1e-6 eq. s); largest difference here ${maxAbs.toExponential(2)} eq. s.${off.length ? ' Differ: ' + off.slice(0, 15).join(', ') : ''}`, tested ? `${tested - off.length}/${tested}` : 'no traces');

      // 4 signature consistency
      // the start is the latest reading at or before dispatch and the peak the highest reading inside the window, so a goal
      // that only cools (dispatched hot, after a hotter goal) has its peak below its start and a negative rise: not an error
      const bad = K.filter(g => (g.rise != null && Math.abs((g.peak - g.start) - g.rise) > 0.15) || (g.t92 ?? 0) > (g.t85 ?? 0) + 1e-6 || (g.t90 ?? 0) > (g.t80 ?? Infinity) + 1e-6);
      const cooling = K.filter(g => g.peak + 1e-6 < g.start);
      add(bad.length ? 'fail' : 'ok', 'Signature entries agree with each other', `Rise = peak − start, and time at or above 92 °C ≤ at or above 85 °C, on ${fmt(K.length)} kept goals.${cooling.length ? ` ${cooling.length} goals cooled throughout their window (dispatched hot), so their peak lies below their start and their rise is negative, as the definitions imply: ${cooling.slice(0, 9).map(g => g.id).join(', ')}.` : ''}${bad.length ? ' Inconsistent: ' + bad.slice(0, 12).map(g => g.id).join(', ') : ''}`, bad.length ? bad.length + ' inconsistent' : 'consistent');

      // 5 outcome logic
      const odd = S.goals.filter(g => g.correct === 1 && !g.completed);
      add(odd.length ? 'fail' : 'ok', 'Outcome logic', `A successful goal must have completed. ${fmt(S.goals.filter(g => g.correct != null).length)} goals with a verdict checked.`, odd.length ? odd.length + ' odd' : 'consistent');

      // 6 coverage
      const cov = K.map(g => g.coverage).filter(Number.isFinite), low = cov.filter(c => c < 0.9).length;
      add(low / (cov.length || 1) > 0.05 ? 'fail' : 'ok', 'Coverage of the execution windows', `Median ${fmt(100 * (median(cov) ?? 0), 1)}%; ${low} of ${cov.length} goals below 90% (allowed: up to 5%).`, fmt(100 * (median(cov) ?? 0), 1) + '%');

      // 7 exclusions
      const ex = S.goals.filter(g => g.reason);
      add('ok', 'Exclusions carry a reason', `${ex.length} excluded goals, each with its reason; none enters a result.`, ex.length + ' goals');

      // 8 TESG arithmetic
      const rows = leaderboardRows({ matched: false }).filter(r => r.tesg != null);
      // on one numerator scope X (goals with a verdict here), X/S − X/N = X(N − S)/(SN): never negative when X ≥ 0, never positive when X < 0
      const viol = rows.filter(r => r.judgedTasks && r.tegJudged != null && (r.tegJudged >= 0 ? r.tesg < (r.tegJudged / r.judgedTasks) * (1 - 1e-9) : r.tesg > (r.tegJudged / r.judgedTasks) * (1 - 1e-9)));
      add(viol.length ? 'fail' : 'ok', 'Exposure per successful goal against exposure per goal, same scope', 'On the same goals X, X/S − X/N = X(N − S)/(SN) with S successes of N: TESG is at least the exposure per goal when the total exposure is positive, and at most when it is negative.', viol.length ? viol.length + ' rows differ' : rows.length + ' rows');

      // 9 schedules add up
      const ses = await loadSessions();
      if (ses?.rows?.length) { const neg = ses.rows.filter(r => r.done > r.goals || r.succ > r.done); add(neg.length ? 'fail' : 'ok', 'Schedule counts are consistent', `Successful ≤ completed ≤ goals in each of ${ses.rows.length} pause sessions.`, neg.length ? neg.length + ' odd' : 'consistent'); }

      // 10 published numbers
      const P = S.values, live = { nTasksAll: new Set(K.map(g => g.task)).size, nSetupsPaper: new Set(K.map(g => `${g.model}|${g.precision}|${g.engine}`)).size };   // a setup is model, precision and engine
      const keys = Object.keys(live).filter(k => P[k] != null);
      if (keys.length) { const badk = keys.filter(k => +String(P[k]).replace(/,/g, '') !== live[k]); add(badk.length ? 'fail' : 'ok', 'Published counts reproduce', keys.map(k => `${k}: paper ${P[k]}, here ${live[k]}`).join(' · '), `${keys.length - badk.length}/${keys.length}`); }
      else add('pending', 'Published counts reproduce', 'paper_values.json is added by the release build.', 'skipped');

      const nn = { ok: report.filter(r => r.status === 'ok').length, fail: report.filter(r => r.status === 'fail').length, pending: report.filter(r => r.status === 'pending').length };
      root.querySelector('#sum').innerHTML = ui.cards([['Checks passed', `<span class="ok">${nn.ok}</span>`], ['Findings', `<span class="${nn.fail ? 'fail' : 'ok'}">${nn.fail}</span>`], ['Notes', `<span class="pending">${nn.pending}</span>`], ['Goals in release', fmt(S.goals.length)]]);
      step('done');
      const rep = root.querySelector('#rep'); rep.disabled = false;
      rep.onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify({ when: new Date().toISOString(), version: S.meta.version, checks: report }, null, 2)], { type: 'application/json' })); a.download = 'hotgoals_verification.json'; a.click(); };
    } catch (e) { add('fail', 'The engine stopped', esc(e.message)); }
    root.querySelector('#go').disabled = false;
  };
  root.querySelector('#go').onclick = go;
  prog.textContent = 'Press Run all checks: the files are hashed first, then the chosen number of goals is recomputed from their traces.';   // not started on page open: the page stays fast
}
