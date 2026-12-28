# The data the site uses

All files are in `site/data/`. Temperatures in °C, time in seconds, energy in joules, exposure in equivalent seconds at 50 °C.

1. `goals.json`: `machines` (id → name), `constants` (Ea, T₀, idle baseline, gap rule, thresholds, recovery window, guard level), `keys` and one row per goal: id, machine, task, type, model, engine, wf, plan, gap, completed, correct (1, 0 or null), attempts, seconds, energy_j, start, peak, rise, rate, t80, t85, t90, teg (0.7 eV), teg05 and teg09 (0.5 and 0.9 eV), fall, rexp, coverage, reason (exclusion), trace (1 if a trace file exists).
2. `traces/g<id>.json`: `exec` window, `recovery_s`, 1 s bins `t`, `z1` (hottest sensor), `z6` (GPU zone), `p` (GPU power, W), `attempts` [start, end, outcome], and `raw`: the full-resolution hottest-sensor samples over the execution and recovery windows, delta encoded (`t0_ms`, `dt_ms` in milliseconds; `T0_dC`, `dT_dC` in tenths of a degree).
3. `sessions.json`: pause sessions: sid, model, pause_s, hours, goals, done (completed), succ (successful), assessed, peak, sess_phi (session exposure), teg (exposure inside execution windows).
4. `physics.json`: `rate`: one row per execution with at least 90% coverage: [mean GPU power, mean GPU-zone rise above idle, workflow, GPU-zone start].
5. `paper_values.json`: every value printed in the paper.
6. `tables/*.csv`: the SQL tables goals, attempts, sessions, physics. Empty cells are NULL.
7. `lessons.json`, `manifest.json` (release, build time, SHA-256 of every file).
