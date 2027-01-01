// The workload's breadth, for the page that explains the benchmark: every kind of task, how many, and one example.
// Read from data/benchmark/categories.json (built from the analysis file); the totals are sums of that file.
const E = v => String(v ?? '—').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export async function categoriesPanel() {
  let d = null;
  try { const r = await fetch('data/benchmark/categories.json'); d = r.ok ? await r.json() : null; } catch (e) { d = null; }
  if (!d || !d.categories?.length) return '';
  const C = d.categories, max = Math.max(...C.map(c => c.n)), col = () => 'var(--accent)';   // one colour: size carries the meaning, gaps separate the kinds
  // one strip of all tasks, split by kind: the breadth at a glance; then one row per kind with its size and an example
  const strip = C.map((c, i) => `<i style="flex:${c.n};background:${col(i)}" title="${E(c.label)}: ${c.n} tasks"></i>`).join('');
  const rows = C.map((c, i) => `<div class="bc-row"><span class="bc-l">${E(c.label)}</span><span class="bc-b"><i style="width:${(100 * c.n / max).toFixed(1)}%;background:${col(i)}"></i><b>${c.n}</b></span><span class="bc-e">${E(c.example)}</span></div>`).join('');
  return `<style>.bc-strip{display:flex;height:14px;border-radius:7px;overflow:hidden;gap:2px;margin:10px 0 16px}.bc-strip i{display:block;min-width:3px}.bc-strip i:nth-child(even){opacity:.6}
.bc-row{display:grid;grid-template-columns:minmax(150px,200px) minmax(120px,1fr) minmax(0,1.6fr);gap:14px;align-items:center;padding:6px 0;border-bottom:1px solid var(--line,rgba(127,127,127,.2))}
.bc-row:last-child{border-bottom:0}.bc-l{font-weight:600}.bc-b{display:flex;align-items:center;gap:8px}.bc-b i{display:block;height:10px;border-radius:5px;min-width:4px}
.bc-b b{font:500 13px "JetBrains Mono",monospace}.bc-e{color:var(--sub);font-size:14px}
@media (max-width:700px){.bc-row{grid-template-columns:1fr 1fr}.bc-e{grid-column:1/-1;margin-top:-4px}}</style>
<section class="panel" id="s-workload"><h2>Workload catalog</h2><p>${C.length} kinds of work, from a single short answer to a long exchange through tools.</p>
<div class="bc-strip" role="img" aria-label="${d.tasks} tasks split into ${C.length} kinds">${strip}</div>${rows}
<p class="status" style="margin-top:12px">All ${d.tasks} tasks were used to study heat. The model comparison uses the ${d.common_suite} tasks of the common suite.</p></section>`;
}
