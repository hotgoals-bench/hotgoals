#!/usr/bin/env python3
"""Assemble a HotGoals submission folder (docs/SUBMISSION.md) from your recorded sessions, then validate it.

  python3 scripts/hotgoals_bundle.py --out submissions/my-gpu-qwen3-4b-fp8-quick-1 --info info.json \\
      --session s1 temps.csv windows.csv --verdicts verdicts.csv

info.json holds the descriptive sections (contributor, machine, software, suite, and measurement.sensor and
measurement.sampling_s); everything measured is computed here: the baseline by the published rule, the HeatSpan report
of every session, and the claimed results. The folder is then checked with hotgoals_validate.py, so what you submit
is exactly what the maintainers' check will recalculate.
"""
from __future__ import annotations

import argparse
import csv
import json
import pathlib
import shutil
import statistics
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import hotgoals_validate as V  # noqa: E402


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--out", required=True)
    ap.add_argument("--info", required=True)
    ap.add_argument("--session", nargs=3, action="append", metavar=("ID", "TEMPS", "WINDOWS"), required=True)
    ap.add_argument("--verdicts", required=True)
    a = ap.parse_args()
    from heatspan.account import account
    from heatspan.io import read_temps, read_windows
    from heatspan.params import DEFAULT
    import heatspan
    info = json.loads(pathlib.Path(a.info).read_text())
    out = pathlib.Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    # baseline: 25th percentile of all idle readings before the first goal of each session
    idle, sess = [], []
    for sid, tp, wp in a.session:
        with open(wp, newline="") as fh:
            first = min(float(w["start_s"]) for w in csv.DictReader(fh) if (w.get("kind") or "goal") == "goal")
        with open(tp, newline="") as fh:
            idle += [float(r["temp_c"]) for r in csv.DictReader(fh) if r.get("temp_c") not in (None, "") and float(r["time_s"]) < first]
        sess.append((sid, tp, wp))
    if len(idle) < 60:
        sys.exit("record at least 60 idle readings before the first goal of each session (ten minutes is better)")
    baseline = round(V.pct(idle, 25), 2)
    params = DEFAULT.with_(baseline_c=baseline)
    entries, goals, peaks, dur = [], [], [], 0.0
    verd = {r["goal_id"]: r["verdict"].strip().lower() for r in csv.DictReader(open(a.verdicts, newline=""))}
    for sid, tp, wp in sess:
        names = {"temps": f"{sid}_temps.csv", "windows": f"{sid}_windows.csv", "report": f"{sid}_report.json"}
        shutil.copyfile(tp, out / names["temps"])
        shutil.copyfile(wp, out / names["windows"])
        acc = account(read_temps(tp, params), read_windows(wp)).to_dict()
        (out / names["report"]).write_text(json.dumps(acc, indent=1, default=float))
        gw = [w for w in acc["windows"] if w["kind"] == "goal"]
        dur += (max(w["end"] for w in gw) - min(w["start"] for w in gw)) / 3600.0
        goals += gw
        peaks += [w["peak_c"] for w in gw if w.get("peak_c") is not None]
        entries.append({"id": sid, **names})
    shutil.copyfile(a.verdicts, out / "verdicts.csv")
    succ = sum(1 for g in goals if verd.get(g["id"]) == "pass")
    withv = sum(1 for g in goals if verd.get(g["id"]) in ("pass", "fail"))
    S = {
        "schema": V.SCHEMA, **{k: info[k] for k in ("contributor", "machine", "software", "suite") if k in info},
        "measurement": {**info.get("measurement", {}), "heatspan_version": heatspan.__version__, "params_hash": params.hash,
                        "baseline_c": baseline, "baseline_rule": "25th percentile of idle readings before the first goal",
                        "idle_readings": len(idle)},
        "sessions": entries, "verdicts": "verdicts.csv",
        "results": {"goals": len(goals), "with_verdict": withv, "successes": succ, "success_rate": succ / len(goals) if goals else None,
                    "tesg": sum(g["exposure"] for g in goals) / succ if succ else None,
                    "tcsg": sum(g["cycling_isolated"] for g in goals) / succ if succ else None,
                    "successful_goals_per_hour": succ / dur if dur else None, "peak_p50": statistics.median(peaks) if peaks else None},
    }
    (out / "submission.json").write_text(json.dumps(S, indent=1))
    res = V.validate(out)
    print(f"wrote {out}: {res['label']}")
    for r in res["reasons"]:
        print("  refused: " + r)
    return 0 if res["label"] == "recalculated" else 1


if __name__ == "__main__":
    sys.exit(main())
