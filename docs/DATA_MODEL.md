# Data model

## Measurement store tables used (read only)

| Table | What it holds | Used for |
| --- | --- | --- |
| te_thermal_samples(session_id, zone_id, timestamp_ns, temp_celsius, quality_flag) | session recorder temperatures | curves, exposure |
| thermal_samples_v2(run_id, zone_id, timestamp_ns, temp_celsius, quality_flag) | run recorder temperatures | merged with the session recorder |
| te_power_rail_samples(session_id, rail_id, timestamp_ns, power_mw, quality_flag) | session recorder power | GPU power, physics |
| power_rail_samples(run_id, rail_id, timestamp_ns, power_mw) | run recorder power | merged with the session recorder |
| te_session(session_id, start_ns, end_ns, pacing_plugin, pacing_params_json, status) | recording sessions | windows, pause policy |
| goal_execution, goal_attempt(attempt_id, run_id, goal_id, attempt_number, outcome, …) | goals and attempts | outcome, attempts |
| runs(run_id, exp_id) and experiments(exp_id, model_name, provider) | setup of each attempt | model, engine |
| te_cooling_samples, cooling_devices | kernel cooling devices and their states | trust checks |

Only VALID samples are used. All timestamps are on one monotonic clock.

## Zones and rails

Zone 1 tj_max (package maximum, the hottest sensor), 2 cpu_e_clu0, 3 cpu_p_clu0, 4 cpu_e_clu1, 5 cpu_p_clu1, 6 GPU, 7 soc.
Rail 1 dc_input, 2 sys_total, 3 soc_pkg, 4 cpu_gpu, 5 cpu_p, 6 cpu_e, 7 vcore, 8 gpu, 9 prereg, 10 dla.

## Session corrections

An aborted session (status aborted, no end time) ends at the start of the next session. Sessions stored without a plan name and sessions left out of results are listed, each with its reason, in the analysis file `freeze/session_plans.yaml`; the site shows every excluded goal and its reason.
