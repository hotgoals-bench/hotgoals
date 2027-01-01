#!/usr/bin/env python3
"""Characterization studies for the site, from the analysis export (HeatSpan 1.2.1, firmware baselines, 85 and 92 C).

  python3 scripts/build_characterisation.py --export /path/to/char_export --site site

Reads goals.csv, attempts.csv, traces_1s.csv.gz, session_accounts.csv, session_goal_accounts.csv, boundaries.json and
parity.csv, and writes the site's characterization files: data/goals.json (twelve signature entries per goal),
data/traces/g<id>.json (1 s reference trace around each goal), data/characterisation/*.json (session accounts),
data/paper_values.json (from the campaign build's keys.json) and a
fresh data/manifest.json. It refuses (writes nothing) when the export's own parity has a recomputed key that differs.
Rules carried from the export: costs per successful goal use goals with in_cost_scope = 1, unfinished and no verdict
goals included; heat statistics leave out teg and tcg where reliable = 0; pause schedules divide by completed goals.
"""
from __future__ import annotations

import argparse
import csv
import datetime
import gzip
import hashlib
import json
import math
import pathlib
import shutil
import sys
from collections import defaultdict

PRE_S, POST_S, RECOVERY_S = 30, 60, 60


def num(v):
    if v is None or v == "":
        return None
    try:
        x = float(v)
    except ValueError:
        return v
    return None if math.isnan(x) else (int(x) if x.is_integer() and "." not in str(v) and "e" not in str(v).lower() else x)


def rnd(x, d=3):
    return None if x is None else round(x, d)


def plan_of(r):
    st, p = (r.get("study") or "").lower(), num(r.get("pause_s"))
    if "retr" in st:
        return "retry"
    if p:
        return "fixed_pause"
    for key, lab in (("back", "back_to_back"), ("match", "matched_throughput"), ("calib", "calibration_steps")):
        if key in st:
            return lab
    return "none"


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--export", required=True)
    ap.add_argument("--site", default="site")
    a = ap.parse_args()
    X, site = pathlib.Path(a.export), pathlib.Path(a.site)
    data = site / "data"
    # parity first: nothing is written when a recomputed key differs
    par = list(csv.DictReader(open(X / "parity.csv", newline="")))
    bad = [p for p in par if p["status"] == "recomputed" and str(p["match"]).strip() not in ("1", "True", "true")]
    if bad:
        for p in bad[:20]:
            print(f"  parity: {p['key']} paper {p['paper']} files {p['from_files']}")
        sys.exit(f"characterization parity failed for {len(bad)} keys: nothing written")
    recomputed = sum(p["status"] == "recomputed" for p in par)
    G = list(csv.DictReader(open(X / "goals.csv", newline="")))
    A = defaultdict(list)
    for r in csv.DictReader(open(X / "attempts.csv", newline="")):
        A[r["goal_id"]].append(r)
    T = defaultdict(list)
    with gzip.open(X / "traces_1s.csv.gz", "rt", newline="") as fh:
        for r in csv.DictReader(fh):
            T[r["trace_key"]].append((float(r["time_s"]), None if r["temp_c"] in ("", None) else float(r["temp_c"])))
    keys = ["id", "machine", "session", "study", "task", "type", "ranking_type", "model", "precision", "engine", "wf", "plan", "pause_s", "gap",
            "completed", "correct", "in_cost_scope", "attempts", "seconds", "energy_j", "gpu_power_w", "start", "peak", "rise", "rate", "t85", "t92",
            "teg", "tcg", "swing", "fall", "rexp", "teg05", "teg09", "coverage", "reliable", "baseline_c", "firmware", "reason", "trace"]
    rows, tdir = [], data / "traces"
    if tdir.exists():
        shutil.rmtree(tdir)
    tdir.mkdir(parents=True)
    ntr = 0
    for r in G:
        gid = int(r["id"])
        v = (r.get("verdict") or "").strip().lower()
        tr, s0, s1 = T.get(r.get("trace_key") or ""), num(r["start_s"]), num(r["end_s"])
        has = bool(tr) and s0 is not None and s1 is not None
        if has:
            seg = [(t - s0, c) for t, c in tr if s0 - PRE_S <= t <= s1 + POST_S]
            att = [[rnd(num(x["start_s"]) - s0, 6), rnd(num(x["end_s"]) - s0, 6), x["outcome"]] for x in A.get(str(gid), []) if num(x["start_s"]) is not None]
            # times to the microsecond: a midpoint can lie within 5 ms of a window edge, and the exposure rule decides by
            # the midpoint, so two decimals would move intervals across the edge (the released values use full precision)
            (tdir / f"g{gid}.json").write_text(json.dumps({"goal": gid, "exec": [0.0, rnd(s1 - s0, 6)], "recovery_s": RECOVERY_S,
                "t": [rnd(t, 6) for t, _ in seg], "z1": [c for _, c in seg], "z6": [None] * len(seg), "p": [None] * len(seg), "attempts": att,
                "baseline_c": num(r["baseline_c"])}, separators=(",", ":")))
            ntr += 1
        rows.append([gid, r["machine"].lower(), num(r["session"]), r["study"], r["task"], r["type"], r["ranking_type"], r["model"], r["precision"], r["engine"],
                     "agentic" if r["workflow"].strip().lower() == "agentic" else "linear", plan_of(r), num(r["pause_s"]), None,
                     num(r["completed"]), 1 if v == "pass" else 0 if v == "fail" else None, num(r["in_cost_scope"]), num(r["attempts"]), num(r["seconds"]),
                     num(r["energy_j"]), num(r["gpu_power_w"]), num(r["start_c"]), num(r["peak_c"]), num(r["rise_c"]), num(r["heating_rate_c_s"]),
                     num(r["above_85_s"]), num(r["above_92_s"]), num(r["teg"]), num(r["tcg"]), num(r["largest_swing_c"]), num(r["recovery_fall_c"]),
                     num(r["recovery_exposure"]), num(r["teg_05ev"]), num(r["teg_09ev"]), num(r["coverage"]), num(r["reliable"]), num(r["baseline_c"]),
                     r["firmware"], "" if str(r["in_population"]).strip() == "1" else (r["reason"] or "outside the analysis population"), 1 if has else 0])
    params = sorted({r["params_hash"] for r in G if r.get("params_hash")})
    gj = {"version": "final", "built": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M UTC"), "machine": "desktop NVIDIA GB10",
          "machines": {"gb10": "desktop NVIDIA GB10"},
          "constants": {"export": "final", "ea_ev": 0.7, "t0_c": 50.0, "baseline_c": 49.8, "baselines_c": {"before update": 49.8, "after update": 43.6},
                        "max_gap_s": 2.0, "thresholds_c": [85, 92], "recovery_window_s": float(RECOVERY_S), "guard_stop_c": 92.0, "heatspan_version": "1.2.1",
                        "params_hashes": params},
          "keys": keys, "goals": rows}
    (data / "goals.json").write_text(json.dumps(gj, separators=(",", ":"), allow_nan=False))
    # session accounts (the 81 sessions of the cycling result)
    cdir = data / "characterisation"
    cdir.mkdir(exist_ok=True)
    sa = [{k: num(v) for k, v in r.items()} for r in csv.DictReader(open(X / "session_accounts.csv", newline=""))]
    sg = [{k: num(v) for k, v in r.items()} for r in csv.DictReader(open(X / "session_goal_accounts.csv", newline=""))]
    (cdir / "session_accounts.json").write_text(json.dumps({"rows": sa, "goals": sg}, separators=(",", ":"), allow_nan=False))
    shutil.copyfile(X / "parity.csv", cdir / "parity.csv")
    # paper values for the characterization pages: the public keys the campaign build wrote from the current values file
    kj = data / "campaign" / "keys.json"
    if kj.exists():
        (data / "paper_values.json").write_text(kj.read_text())
    # fresh manifest of the characterization files (the campaign has its own)
    files = []
    for p in sorted(data.rglob("*")):
        rel = p.relative_to(site)
        if p.is_file() and rel.parts[1] not in ("campaign", "community", "reproduce") and p.name != "manifest.json":
            files.append({"path": str(rel), "sha256": hashlib.sha256(p.read_bytes()).hexdigest()})
    (data / "manifest.json").write_text(json.dumps({"release": "characterization, final export", "built_utc": gj["built"],
        "gates": [{"id": "C1", "name": "Characterization parity", "what": "paper keys recomputed from the exported files", "pass": True,
                   "detail": f"{recomputed} keys recomputed, 0 differ"}], "files": files}, indent=1))
    pop = sum(1 for x in rows if not x[-2])
    print(f"characterisation: {len(rows)} goals ({pop} in the population), {ntr} traces, {len(sa)} session accounts, parity {recomputed} keys, 0 differ")
    return 0


if __name__ == "__main__":
    sys.exit(main())
