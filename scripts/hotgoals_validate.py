#!/usr/bin/env python3
"""Strict validator for a HotGoals submission folder (format: docs/SUBMISSION.md).

  python3 scripts/hotgoals_validate.py submissions/<id>            # prints the verdict and every reason
  python3 scripts/hotgoals_validate.py submissions/<id> --json out.json

It recalculates every goal from the submitted raw readings with HeatSpan and refuses anything it cannot confirm.
Exit code 0: label "recalculated". Exit code 1: refused (each reason printed). Needs HeatSpan 1.2.1:
  pip install "git+https://github.com/hotgoals-bench/heatspan@dc4b48c"
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import re
import math
import pathlib
import statistics
import sys

SCHEMA = "hotgoals-submission/1"
HEATSPAN_VERSION = "1.2.1"
REQUIRED = {
    "machine": ["name", "accelerator", "cpu", "memory_gb", "cooling", "os"],
    "software": ["engine", "engine_version", "model", "precision", "runner"],
    "suite": ["name", "version", "workflow"],
    "measurement": ["sensor", "sampling_s", "heatspan_version", "params_hash", "baseline_c", "baseline_rule"],
    "results": ["goals", "with_verdict", "successes", "success_rate", "tesg", "tcsg", "successful_goals_per_hour", "peak_p50"],
}
TOL_GOAL, TOL_RESULT, TOL_BASELINE, COVER, MAX_LOW_COVER = 1e-6, 1e-4, 0.1, 0.90, 0.05


def pct(xs, q):
    xs = sorted(xs)
    k = (len(xs) - 1) * q / 100.0
    lo = int(k)
    hi = min(lo + 1, len(xs) - 1)
    return xs[lo] + (xs[hi] - xs[lo]) * (k - lo)


def close(a, b, rel, abs_=1e-9):
    return a is not None and b is not None and math.isclose(float(a), float(b), rel_tol=rel, abs_tol=abs_)


def rows(p):
    with open(p, newline="") as fh:
        return list(csv.DictReader(fh))


SUITES_FILE = pathlib.Path(__file__).resolve().parents[1] / "site" / "data" / "campaign" / "suites.json"
MIN_EVIDENCE = 20        # characters: evidence says what was checked (a log line, a test name, a file), not "yes"


CATALOG_SUITES = SUITES_FILE.parents[1] / "catalog" / "suites.json"     # the workload package's suites (ids carry the version)


def load_suites(path=None):
    """Published suites: the campaign's list and the workload package's. Both are kept: a name and workflow published in
    both (for example "common linear") holds one entry per registry, and the submission's fingerprint says which one it
    ran. HOTGOALS_SUITES or path replaces both."""
    explicit = path or os.environ.get("HOTGOALS_SUITES")
    if explicit:
        p = pathlib.Path(explicit)
        return json.loads(p.read_text()) if p.exists() else {}
    out = {}
    for p in (SUITES_FILE, CATALOG_SUITES):
        if p.exists():
            for k, v in json.loads(p.read_text()).items():
                out.setdefault(k, []).append(v)
    return out


def validate(folder, suites=None):
    suites = load_suites() if suites is None else suites
    folder = pathlib.Path(folder)
    R, W = [], []                         # refusal reasons, warnings
    out = {"submission": folder.name, "label": "refused", "reasons": R, "warnings": W, "recomputed": {}}
    sj = folder / "submission.json"
    if not sj.exists():
        R.append("submission.json is missing")
        return out
    try:
        S = json.loads(sj.read_text())
    except ValueError as e:
        R.append(f"submission.json is not valid JSON ({e})")
        return out
    # 0. nothing identifying: a pull request is public, so contact details, home paths and host names are refused
    #    before anything is pushed (the publication step cannot undo repository history)
    if isinstance(S.get("contributor"), dict) and "contact" in S["contributor"]:
        R.append("contributor.contact is not accepted: public submissions are visible in repository history; remove it")
    homes = "|".join("/" + h + r"/[\w.-]+" for h in ("home", "Users"))          # home directory paths, assembled at run time
    ident = re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+|" + homes + r"|[A-Za-z]:\\" + "Users" + r"\\", re.I)
    for f in sorted(folder.rglob("*")):
        if f.is_file() and f.suffix.lower() in (".json", ".csv", ".txt", ".md", ".yaml", ".yml") and f.stat().st_size < 20_000_000:
            hit = ident.search(f.read_text(errors="ignore"))
            if hit:
                R.append(f"{f.relative_to(folder)} contains an identifying string ({hit.group(0)[:40]!r}); remove e-mail addresses, home paths and user names")
    # 1. complete
    if S.get("schema") != SCHEMA:
        R.append(f"schema must be {SCHEMA!r}")
    for sec, keys in REQUIRED.items():
        d = S.get(sec)
        if not isinstance(d, dict):
            R.append(f"section {sec!r} is missing")
            continue
        for k in keys:
            if d.get(k) in (None, "", []):
                R.append(f"{sec}.{k} is missing or empty")
    sessions = S.get("sessions") if isinstance(S.get("sessions"), list) else []
    if not sessions:
        R.append("sessions: at least one session is required")
    vfile = folder / str(S.get("verdicts") or "verdicts.csv")
    for s in sessions:
        for k in ("id", "temps", "windows", "report"):
            if not s.get(k):
                R.append(f"session entry without {k!r}")
        for k in ("temps", "windows", "report"):
            if s.get(k) and not (folder / s[k]).exists():
                R.append(f"file {s[k]} is missing")
    if not vfile.exists():
        R.append(f"file {vfile.name} is missing")
    if R:
        return out
    M, res = S["measurement"], S["results"]
    # 5. method
    try:
        import heatspan
        from heatspan.account import account
        from heatspan.io import read_temps, read_windows
        from heatspan.params import DEFAULT
    except ImportError:
        R.append("HeatSpan is not installed here: pip install \"git+https://github.com/hotgoals-bench/heatspan@dc4b48c\"")
        return out
    if getattr(heatspan, "__version__", None) != HEATSPAN_VERSION:
        R.append(f"this validator needs HeatSpan {HEATSPAN_VERSION}; found {getattr(heatspan, '__version__', None)}")
        return out
    if str(M["heatspan_version"]) != HEATSPAN_VERSION:
        R.append(f"measurement.heatspan_version is {M['heatspan_version']}; results must use {HEATSPAN_VERSION}")
    try:
        params = DEFAULT.with_(baseline_c=float(M["baseline_c"]))
    except (TypeError, ValueError):
        R.append("measurement.baseline_c is not a number")
        return out
    if M["params_hash"] != params.hash:
        R.append("measurement.params_hash is not the hash of the published parameters with the declared baseline")
    # verdicts
    V, TASK = {}, {}
    for i, r in enumerate(rows(vfile), start=2):
        g = (r.get("goal_id") or "").strip()
        if not g:
            R.append(f"{vfile.name} line {i}: goal_id is empty")
            continue
        if g in V:
            R.append(f"{vfile.name}: goal {g} has more than one verdict")
        v = (r.get("verdict") or "").strip().lower()
        if v not in ("pass", "fail", "none"):
            R.append(f"{vfile.name}: goal {g}: verdict must be pass, fail or none (found {v!r})")
        if v in ("pass", "fail") and not ((r.get("verifier") or "").strip() and (r.get("evidence") or "").strip()):
            R.append(f"{vfile.name}: goal {g}: a {v} needs its verifier and evidence")
        elif v in ("pass", "fail") and len((r.get("evidence") or "").strip()) < MIN_EVIDENCE:
            R.append(f"{vfile.name}: goal {g}: evidence must say what was checked (at least {MIN_EVIDENCE} characters)")
        V[g] = v
        TASK[g] = (r.get("task_id") or "").strip()
    # the suite: it must be a published one, and the tasks must be exactly its task list (each at least once)
    wf = str(S["suite"].get("workflow", "")).replace("single call", "linear").replace("single_call", "linear")
    key = f"{S['suite'].get('name')} {wf}"
    cands = suites.get(key)
    cands = [cands] if isinstance(cands, dict) else (cands or [])
    fp = str(S["suite"].get("fingerprint") or "").strip()
    reg = next((c for c in cands if c.get("fingerprint") == fp), None)
    if not cands:
        R.append(f"suite {key!r} is not a published suite ({', '.join(sorted(suites)) or 'no suite list found'})")
    elif not fp:
        R.append(f"suite.fingerprint is missing: an official submission names the fingerprint of the published suite it ran "
                 f"({', '.join(c.get('fingerprint') or '?' for c in cands)})")
    elif reg is None:
        R.append(f"suite.fingerprint {fp!r} is not a published fingerprint of {key!r} ({', '.join(c.get('fingerprint') or '?' for c in cands)})")
    if reg is not None:
        got, want = set(TASK.values()), set(reg["tasks"])
        if got - want:
            R.append(f"tasks not in suite {key!r}: {', '.join(sorted(got - want)[:8])}")
        if want - got:
            R.append(f"suite {key!r} has {len(want)} tasks; {len(want - got)} are missing, for example {', '.join(sorted(want - got)[:5])}")
    # per session: readings, windows, baseline idle, recalculation
    goals, idle_all, duration_h, peaks = [], [], 0.0, []
    for s in sessions:
        sid, tp, wp, rp = s["id"], folder / s["temps"], folder / s["windows"], folder / s["report"]
        T = rows(tp)
        try:
            t = [float(r["time_s"]) for r in T]
            y = [float(r["temp_c"]) for r in T if r.get("temp_c") not in (None, "")]
        except (KeyError, ValueError) as e:
            R.append(f"{tp.name}: time_s and temp_c must be numbers ({e})")
            continue
        if len(t) < 2 or any(b <= a for a, b in zip(t, t[1:])):
            R.append(f"{tp.name}: times must strictly increase")
            continue
        dts = [b - a for a, b in zip(t, t[1:])]
        if statistics.median(dts) > 2.0:
            R.append(f"{tp.name}: median sampling interval {statistics.median(dts):.2f} s is above 2 s")
        if y and (min(y) < -20 or max(y) > 130):
            R.append(f"{tp.name}: readings outside -20 to 130 °C")
        WR = rows(wp)
        gw = [w for w in WR if (w.get("kind") or "goal") == "goal"]
        ids = [w["id"] for w in gw]
        if len(set(ids)) != len(ids):
            R.append(f"{wp.name}: goal ids repeat")
        if not gw:
            R.append(f"{wp.name}: no goal windows")
            continue
        first = min(float(w["start_s"]) for w in gw)
        last = max(float(w["end_s"]) for w in gw)
        duration_h += (last - first) / 3600.0
        idle = [float(r["temp_c"]) for r in T if r.get("temp_c") not in (None, "") and float(r["time_s"]) < first]
        if len(idle) < 60:
            R.append(f"session {sid}: {len(idle)} idle readings before the first goal; at least 60 are required")
        idle_all += idle
        for w in gw:
            a, b = float(w["start_s"]), float(w["end_s"])
            if not (b > a and a >= t[0] and b <= t[-1]):
                R.append(f"{wp.name}: goal {w['id']} lies outside its session or ends before it starts")
            v = V.get(w["id"])
            if v is None:
                R.append(f"goal {w['id']} has no verdict row")
                continue
            sc = (w.get("success") or "").strip().lower()
            got = "pass" if sc in ("1", "true") else "fail" if sc in ("0", "false") else "none" if sc == "" else "?"
            if v in ("pass", "fail", "none") and got != v:
                R.append(f"{wp.name}: goal {w['id']}: success column ({sc or 'empty'}) disagrees with its verdict ({v})")
        # 6. recalculation
        try:
            tr, ws = read_temps(str(tp), params), read_windows(str(wp))
            acc = account(tr, ws).to_dict()
        except Exception as e:                      # any input HeatSpan refuses is a refusal here too
            R.append(f"session {sid}: HeatSpan could not read it ({e})")
            continue
        if not acc.get("laws_hold", True):
            R.append(f"session {sid}: the conservation laws do not hold")
        try:
            rep = json.loads(rp.read_text())
        except ValueError as e:
            R.append(f"{rp.name} is not valid JSON ({e})")
            rep = {}
        sub = {w["id"]: w for w in rep.get("windows", []) if w.get("kind") == "goal"}
        for w in acc["windows"]:
            if w["kind"] != "goal":
                continue
            h = sub.get(w["id"])
            if h is None:
                R.append(f"{rp.name}: goal {w['id']} is missing")
                continue
            for k in ("exposure", "cycling_isolated"):
                if w.get(k) is None or not close(w[k], h.get(k), TOL_GOAL, 1e-6):
                    R.append(f"goal {w['id']}: {k} recalculated {w.get(k)}, submitted {h.get(k)}")
            goals.append({**w, "verdict": V.get(w["id"])})
            if w.get("peak_c") is not None:
                peaks.append(w["peak_c"])
    # 4. baseline
    if idle_all:
        b = pct(idle_all, 25)
        out["recomputed"]["baseline_c"] = round(b, 3)
        if abs(b - float(M["baseline_c"])) > TOL_BASELINE:
            R.append(f"baseline: the 25th percentile of {len(idle_all)} idle readings is {b:.2f} °C; declared {M['baseline_c']}")
    # 7. coverage
    low = [g["id"] for g in goals if (g.get("coverage") or 0) < COVER]
    if goals and len(low) / len(goals) > MAX_LOW_COVER:
        R.append(f"coverage: {len(low)} of {len(goals)} goals have less than {COVER:.0%} valid readings")
    elif low:
        W.append(f"goals below {COVER:.0%} coverage (kept, reported): {', '.join(low[:10])}")
    # 8. results
    if goals:
        succ = sum(1 for g in goals if g["verdict"] == "pass")
        withv = sum(1 for g in goals if g["verdict"] in ("pass", "fail"))
        ex = sum(g["exposure"] for g in goals)
        cy = sum(g["cycling_isolated"] for g in goals)
        rec = {"goals": len(goals), "with_verdict": withv, "successes": succ, "success_rate": succ / len(goals),
               "tesg": ex / succ if succ else None, "tcsg": cy / succ if succ else None,
               "successful_goals_per_hour": succ / duration_h if duration_h else None, "peak_p50": statistics.median(peaks) if peaks else None}
        out["recomputed"].update(rec)
        for k, v in rec.items():
            c = res.get(k)
            if v is None:
                if c is not None:
                    R.append(f"results.{k}: undefined here (no successful goal), submitted {c}")
                continue
            if k in ("goals", "with_verdict", "successes"):
                if c != v:
                    R.append(f"results.{k}: recalculated {v}, submitted {c}")
            elif not close(v, c, TOL_RESULT, 1e-9):
                R.append(f"results.{k}: recalculated {v:.6g}, submitted {c}")
    if not R:
        out["label"] = "recalculated"
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("folder")
    ap.add_argument("--json")
    a = ap.parse_args()
    out = validate(a.folder)
    if a.json:
        pathlib.Path(a.json).write_text(json.dumps(out, indent=1))
    print(f"{out['submission']}: {out['label'].upper()}")
    for r in out["reasons"]:
        print("  refused: " + r)
    for w in out["warnings"]:
        print("  note: " + w)
    return 0 if out["label"] == "recalculated" else 1


if __name__ == "__main__":
    sys.exit(main())
