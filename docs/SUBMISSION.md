# HotGoals submission format, version 1

A submission is one folder. Everything in it is plain text, so a reviewer can read it and a program can check it.

```
submissions/<submission-id>/
  submission.json        who, what machine, what software, what suite, how it was measured, the claimed results
  verdicts.csv           one row per goal: goal_id, task_id, verdict (pass, fail or none), verifier, evidence
  <session>_temps.csv    raw temperature readings of one continuous session: time_s, temp_c [, zone] [, valid]
  <session>_windows.csv  goal windows and pauses of that session: id, start_s, end_s, kind, success
  <session>_report.json  the HeatSpan report of that session, as the submitter computed it
```

`<submission-id>` is lower case letters, digits and dashes, for example `rtx4090-qwen3-4b-fp8-common-1`.

The published suites are listed in `site/data/catalog/suites.json` (the workload catalog) and `site/data/campaign/suites.json` (the campaign). Each entry names its workflow, its task ids and its fingerprint; task ids of the catalog carry their version, for example `bug_fixing@1`, and `verdicts.csv` uses them exactly.

## Before you open a pull request

Public submissions are visible in repository history. Omit contact details, identifying paths, host names and private workload content. The validator refuses a `contributor.contact` field, e-mail addresses and home directory paths in any text file, so run it locally before you push.

## submission.json

```json
{
  "schema": "hotgoals-submission/1",
  "contributor": {"name": "shown on the result, optional; a handle is enough"},
  "machine": {"name": "RTX 4090 desktop", "accelerator": "NVIDIA RTX 4090", "cpu": "...", "memory_gb": 64,
              "cooling": "air, three fans", "os": "Ubuntu 24.04", "firmware": "...", "driver": "..."},
  "software": {"engine": "vLLM", "engine_version": "...", "model": "Qwen3 4B", "model_revision": "...",
               "precision": "FP8", "runner": "name of your program", "runner_version": "..."},
  "suite": {"name": "common", "version": "1", "workflow": "agent", "fingerprint": "<the fingerprint of common agent in site/data/catalog/suites.json>"},
  "measurement": {"sensor": "hottest valid sensor", "sampling_s": 1.0, "heatspan_version": "1.2.1",
                  "params_hash": "<from the HeatSpan report>", "baseline_c": 41.2,
                  "baseline_rule": "25th percentile of idle readings before the first goal", "idle_s": 600},
  "sessions": [{"id": "s1", "temps": "s1_temps.csv", "windows": "s1_windows.csv", "report": "s1_report.json"}],
  "verdicts": "verdicts.csv",
  "results": {"goals": 48, "with_verdict": 48, "successes": 44, "success_rate": 0.9167,
              "tesg": 151.2, "tcsg": 2.31, "successful_goals_per_hour": 9.4, "peak_p50": 71.3}
}
```

## What the validator checks (`python3 scripts/hotgoals_validate.py submissions/<id>`)

A submission is **refused** when any check fails; the validator lists every reason.

1. **Complete:** every field above is present and not empty (contributor fields are optional); every named file exists.
   **Suite:** the name and workflow are a published suite, the fingerprint is one published for it (required), and the
   task ids in `verdicts.csv` are exactly its task ids, each at least once.
2. **Readings:** times strictly increase; the median interval is at most 2 s; every reading lies between -20 and 130 °C;
   at least 60 idle readings come before the first goal of each session; every goal window lies inside its session.
3. **Goals and verdicts:** goal ids are unique; every goal has exactly one verdict row; the window's success column
   agrees with the verdict (pass is 1, fail is 0, none is empty); a pass or fail names its verifier and evidence.
4. **Baseline:** the 25th percentile of all idle readings before the first goal of each session equals the declared
   baseline within 0.1 °C.
5. **Method:** the HeatSpan version is the published one (1.2.1) and the parameter hash equals the hash of the
   published parameters with the declared baseline.
6. **Recalculation:** HeatSpan, run here on the submitted readings and windows, reproduces every goal's exposure and
   cycling in the submitted report (relative difference at most 1e-6), and the conservation laws hold in every session.
7. **Coverage:** valid readings cover at least 90% of each goal window; more than 5% of goals below that is refused.
8. **Results:** goals, verdicts, successes, success rate, TESG, TCSG, successful goals per hour and median peak,
   recomputed from the recalculated goals, equal the claimed results (relative difference at most 1e-4). Costs per
   successful goal charge every goal, failures and goals without a verdict included, to the successful goals.

## Labels

| Label | Meaning | Who sets it |
|---|---|---|
| submitted | the pull request exists; nothing is confirmed yet | opening the pull request |
| recalculated | every check above passed: our tool reproduces the numbers from the submitter's own readings | the validator, automatically |
| within tolerance | another recalculated submission with the same comparable method (accelerator, model and revision, precision, engine, suite name, version and workflow, sensor and sampling) and different recordings lies within the stated tolerance (TESG and TCSG within 25%, success rate within 5 points); agreement, not proof of independence | the community build, automatically |

The validator recomputes reported metrics from supplied recordings. Hardware identity, workload execution and verdict
provenance require separate evidence.

Outside results are shown in their own section, with their label, and never mixed into the campaign ranking.
