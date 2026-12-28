<p align="center">
  <img src="site/assets/logo.svg" width="150" alt="HotGoals logo">
</p>
<p align="center"><b>How hot does an AI goal run the chip?</b><br>
The temperature curve of every goal · a ten-entry thermal signature · thermal exposure per goal and per successful goal</p>
<p align="center">
  <a href="https://hotgoals-bench.github.io/hotgoals/"><img alt="Leaderboard" src="https://img.shields.io/badge/leaderboard-live-ff8a3d"></a>
  <a href="https://hotgoals-bench.github.io/hotgoals/#verify"><img alt="Verify" src="https://img.shields.io/badge/verify-in%20your%20browser-5ef0b0"></a>
  <a href="TUTORIAL.md"><img alt="SQL lessons" src="https://img.shields.io/badge/SQL%20lessons-30-ff3d7f"></a>
  <a href="LICENSE"><img alt="Code: MIT" src="https://img.shields.io/badge/code-MIT-4dd6ff"></a>
  <a href="LICENSE-DATA"><img alt="Data: CC BY 4.0" src="https://img.shields.io/badge/data-CC%20BY%204.0-ffb02e"></a>
</p>

# HotGoals: thermal signatures of AI goals

**Leaderboard:** https://hotgoals-bench.github.io/hotgoals/

HotGoals is an open benchmark of how AI goals heat a chip. For every goal an AI system was given, it records the temperature curve of the hottest reported sensor, reduces the curve to a thermal signature of ten entries, and computes the thermal exposure of the goal: the extra temperature-accelerated wear it adds above the idle machine, in equivalent seconds at 50 °C. The exposure of failed attempts and failed goals is charged to the goals that succeeded. The first machine is a desktop NVIDIA GB10; the method also runs on an Intel x86 laptop and an Apple M4.

## What you can do here

1. **Compare setups.** The leaderboard has one row per model, serving engine and workflow, with exposure per goal, per completed goal and per successful goal (TESG), median start and peak, heating rate and time above 85 °C, at an activation energy of 0.5, 0.7 or 0.9 eV.
2. **Open any goal.** Every goal shows its temperature curve, coloured by temperature, with the execution and recovery windows, the GPU zone and GPU power, its attempts and its signature.
3. **Compare signatures.** Overlay up to three goals as fingerprints, and browse the median signature of every goal type.
4. **See what retries cost.** Exposure against attempts, and the same task at two, three and four attempts.
5. **Choose a schedule.** The Schedules page shows what each pause policy buys in exposure and costs in completed goals per hour.
6. **Check the physics.** See how the temperature rise follows GPU power across thousands of executions, and where it does not.
7. **Check every number.** The Verify page recomputes exposure from the released traces in your browser.
8. **Learn with SQL.** Lessons run in the browser on the same tables as the site ([TUTORIAL.md](TUTORIAL.md)).

## Units

| Unit | Meaning |
| --- | --- |
| TEG | Thermal exposure of a goal: ∫ over its execution window of [AF(T) − AF(T_b)] dt, AF the Arrhenius acceleration factor (Ea 0.7 eV, AF = 1 at 50 °C), T the hottest sensor, T_b its idle temperature |
| TESG | Sum of TEG over a set of goals, failures included, divided by the number of successful goals |
| Signature | Start, peak, rise, heating rate, time above 80 °C and 90 °C, TEG, attempts, recovery fall, recovery exposure |

The full derivation is in [docs/SCIENCE.md](docs/SCIENCE.md) and on the site's Science page.

## Repository

```
site/                 the leaderboard website (static, served by GitHub Pages)
  index.html          single page application
  assets/             style, logo, scripts (charts, verification, SQL lessons, thermal space background)
  data/               goals.json, traces/, sessions.json, physics.json, tables/, lessons.json, manifest.json
scripts/
  export_traces.py    temperature curve and signature of every goal from a measurement store (read only)
  build_site_data.py  website data from the analysis outputs and the traces
  build.sh            both steps and the anonymity check, in one command
  make_release_db.py  allowlisted, scrubbed copy of the store for the dataset release
  export_parquet.py   the release database and site tables as Parquet
  merge_machines.py   one site from the builds of several machines
  release_config.yaml what the release database copies and scrubs
  check_anonymity.sh  run before every push
  lessons.json        the SQL lessons
sql/                  the analysis queries, each with what it answers
docs/                 SCIENCE, DATA_MODEL, QUERIES, RUNS, SITE_DATA, VERIFY
hf/                   dataset card
```

## Rebuild

```
pip install -r requirements.txt
export BENCH_STORE=/path/to/store.db PIPELINE=/path/to/analysis/pipeline VALUES_TEX=/path/to/values.tex
bash scripts/build.sh            # add judged outcomes with: python3 scripts/build_site_data.py ... --verdicts audit1.csv audit2.csv
python3 -m http.server -d site 8000
```

Dataset release: `python3 scripts/make_release_db.py --store "$BENCH_STORE"` then `python3 scripts/export_parquet.py`.

## Cite

The paper describing HotGoals is under double-blind review. A full citation will appear here after the review; until then please cite this repository and its release version.
