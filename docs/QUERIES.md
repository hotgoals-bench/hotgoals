# Analysis queries

The SQL files in `sql/` are the analysis pipeline's own queries, copied at build time. Each opens the store read only.

| Query | What it answers |
| --- | --- |
| q00_dataset_counts | How many goals, attempts and sessions the store holds |
| q00b_task_list | Which tasks ran under which goal types, how often and when |
| q16_attempt1373_buckets | The sample-by-sample curve of one example attempt |
| q17_attempt_heat_merged | Per attempt: session, plan, outcome, start and peak from both recorders, recovery temperatures |
| q19_pause_traces_5s | 5 s temperature buckets of every pause session |
| q19b_pause_sessions | The pause sessions, their windows and pause factor |
| q20_attempt_model_power | Per attempt: model, engine and run-level GPU, package and CPU power |
| q24_fig1_trace, q25_fig1_pair | The traces behind the paper's first figure |

The goal curves and signatures are exported by `scripts/export_traces.py`; the per-execution physics points by the pipeline's GPU-area step (GPU zone 6 and GPU rail 8, both recorders, gap rule).
