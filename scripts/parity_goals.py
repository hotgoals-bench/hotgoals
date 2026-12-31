#!/usr/bin/env python3
"""Per goal parity of the site export against the analysis window's parity files (gates G1 to G3).

Usage: python3 scripts/parity_goals.py --goals EXPORT/goals_campaign.csv --stamp EXPORT/replays/stamp.json \
           --parity PIPELINE/out/heatspan_parity_campaign.csv [PIPELINE/out/heatspan_parity_frozen.csv] [--out report.json]
Order: the HeatSpan parameter hash must match first (otherwise a parameter differs and values cannot agree); then
identity (which goals exist on each side), then every shared measurement within |x-y| <= ea + er*max(|x|,|y|).
A goal with no reference row is PENDING_REFERENCE, never a mismatch; a value missing on both sides with the same
reason matches. Goals that never reached a model run (run_id = -1, failure_type 'crashed', no other run) have no heat
statistics: with --store they are listed as never started and not expected in the export. Exit 0 only when nothing
mismatches and no expected goal is missing.
"""
import argparse, json, math, sys

import pandas as pd

# site export column -> parity column
COLS = {"teg": "teg", "tcg_isolated": "tcg_isolated", "tcg_allocated": "tcg_allocated", "peak_c": "peak_c",
        "start_c": "start_c", "length_s": "length_s", "coverage": "coverage", "baseline_c": "baseline_c"}


def close(x, y, ea, er):
    """True when both are missing, or both present and within the combined tolerance."""
    xm, ym = x is None or (isinstance(x, float) and math.isnan(x)), y is None or (isinstance(y, float) and math.isnan(y))
    if xm or ym:
        return xm and ym
    return abs(float(x) - float(y)) <= ea + er * max(abs(float(x)), abs(float(y)))


NEVER_STARTED_SQL = ("SELECT DISTINCT goal_id FROM goal_attempt WHERE run_id = -1 AND failure_type = 'crashed' "
                     "AND goal_id NOT IN (SELECT goal_id FROM goal_attempt WHERE run_id IS NOT NULL AND run_id <> -1)")


def never_started(store):
    """Goal ids without a model run, from a read only store (rule: no model run, no heat statistics)."""
    import sqlite3
    c = sqlite3.connect("file:%s?mode=ro" % store, uri=True)
    return {int(r[0]) for r in c.execute(NEVER_STARTED_SQL)}


def compare(goals, parity, stamp_hash, ea=1e-9, er=1e-9, expect_groups=("campaign",), skip=frozenset(), missing=frozenset()):
    """Report dict: hash check, identity, per column mismatches, pending references."""
    rep = {"hash": {}, "pending_reference": [], "not_exported": [], "mismatch": {}, "compared": 0, "columns": []}
    ref = parity.set_index("goal_id")
    for h in sorted(parity["params_hash"].dropna().unique()):
        rep["hash"][h[:12]] = "match" if str(stamp_hash).startswith(h[:12]) or h.startswith(str(stamp_hash)[:12]) else "other group"
    g = goals.set_index("goal")
    rep["pending_reference"] = sorted(int(i) for i in g.index if i not in ref.index)
    rep["never_started"] = sorted(int(i) for i in ref.index if i in skip and ref.loc[i, "group"] in expect_groups)
    rep["not_exported"] = sorted(int(i) for i in ref.index
                                 if i not in g.index and i not in skip and ref.loc[i, "group"] in expect_groups)
    shared = [i for i in g.index if i in ref.index and str(ref.loc[i, "params_hash"]).startswith(str(stamp_hash)[:12])]
    rep["compared"] = len(shared)
    rep["columns"] = [c for c in COLS if c in g.columns and COLS[c] in ref.columns]
    for c in rep["columns"]:
        # goals without temperature readings: the reference file holds 0 where the value is missing (named by --missing)
        bad = [int(i) for i in shared if not close(g.loc[i, c], ref.loc[i, COLS[c]], ea, er)
               and not (int(i) in missing and (g.loc[i, c] != g.loc[i, c]) and float(ref.loc[i, COLS[c]] or 0) == 0)]
        if bad:
            rep["mismatch"][c] = bad[:50] + (["..."] if len(bad) > 50 else [])
    return rep


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--goals", required=True)
    ap.add_argument("--stamp", required=True)
    ap.add_argument("--parity", nargs="+", required=True)
    ap.add_argument("--abs-tol", type=float, default=1e-9)
    ap.add_argument("--rel-tol", type=float, default=1e-9)
    ap.add_argument("--groups", nargs="+", default=["campaign"], help="parity groups every goal of which must be exported")
    ap.add_argument("--hash", help="compare the goals of this parameter hash (default: the stamp's)")
    ap.add_argument("--missing", default="", help="goal ids without temperature readings (reference holds 0, export holds missing)")
    ap.add_argument("--store", help="read only store: goals without a model run are never started, not expected in the export")
    ap.add_argument("--out")
    a = ap.parse_args()
    goals = pd.read_csv(a.goals)
    goals = goals[pd.to_numeric(goals["goal"], errors="coerce").notna()].assign(goal=lambda d: d["goal"].astype(int))
    parity = pd.concat([pd.read_csv(p) for p in a.parity], ignore_index=True)
    stamp = json.load(open(a.stamp))
    hsh = a.hash or stamp.get("heatspan_param_hash", "")
    miss = frozenset(int(x) for x in a.missing.split(",") if x.strip())
    rep = compare(goals, parity, hsh, a.abs_tol, a.rel_tol, tuple(a.groups), frozenset(never_started(a.store)) if a.store else frozenset(), miss)
    rep["heatspan_version"] = stamp.get("heatspan_version")
    print(json.dumps({k: (v if k not in ("pending_reference", "not_exported", "never_started") else "%d goals" % len(v)) for k, v in rep.items()}, indent=1))
    if a.out:
        json.dump(rep, open(a.out, "w"), indent=1)
    ok = not rep["mismatch"] and not rep["not_exported"] and rep["compared"] > 0 and stamp.get("heatspan_version") == "1.2.1"
    print("PARITY", "PASS" if ok else "FAIL")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
