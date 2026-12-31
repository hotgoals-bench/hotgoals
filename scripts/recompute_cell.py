#!/usr/bin/env python3
"""Recalculate one leaderboard cell from the released goal file and compare it with the published value.

Usage: python3 scripts/recompute_cell.py --metric tesg --config "Qwen3 30B A3B|FP8|common agentic" [--site site]
Metrics: epsg_j, tesg, tcsg, tesg_runs, tcsg_runs, success_rate. Per round, the cost of every goal in scope over that
round's successful goals (goals whose answer is verified correct); the value is the median of the rounds; undefined
when a round has none. Success rate is over all rounds together. Uses only site/data/campaign/goals.json and leaderboard.json.
"""
import argparse, json, math, pathlib, statistics, sys

COL = {"epsg_j": "energy_j", "tesg": "teg", "tcsg": "tcg", "tesg_runs": "teg_runs", "tcsg_runs": "tcg_runs"}


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--metric", required=True, choices=list(COL) + ["success_rate"])
    ap.add_argument("--config", required=True, help="model|precision|suite, as in the leaderboard")
    ap.add_argument("--site", default="site")
    a = ap.parse_args()
    d = pathlib.Path(a.site) / "data/campaign"
    g = json.loads((d / "goals.json").read_text())
    goals = [dict(zip(g["keys"], r)) for r in g["goals"]]
    rows = json.loads((d / "leaderboard.json").read_text())["rows"]
    rid = lambda r: f"{r['model']}|{r['precision']}|{r['suite']}"
    row = next((r for r in rows if rid(r) == a.config), None)
    if row is None:
        sys.exit("no leaderboard row " + a.config)
    if "in_b" not in g["keys"]:
        sys.exit("this goals.json has no scope column (in_b); rebuild the site data first")
    gs = [x for x in goals if rid(x) == a.config and (x.get("in_b") is None or x.get("in_b"))]
    succ = sum(1 for x in gs if x.get("verified"))
    if a.metric == "success_rate":
        mine = succ / len(gs) if gs else None
    else:
        # the paper's rule: per round, cost of every goal in scope over that round's successful goals; median of the rounds
        per = []
        for r in sorted({x.get("round") for x in gs}):
            xs = [x for x in gs if x.get("round") == r]
            v, ok = [x.get(COL[a.metric]) for x in xs], sum(1 for x in xs if x.get("verified"))
            per.append(None if not ok or any(y is None for y in v) else sum(v) / ok)
            print(f"  round {r}: {len(xs)} goals, {ok} successful, cost {per[-1]}")
        mine = None if not per or any(p is None for p in per) else statistics.median(per)
    pub = row.get(a.metric)
    # the release files store numbers rounded to a fixed number of decimals: compare at the published precision
    d = len(repr(float(pub)).split(".")[1]) if pub is not None and "." in repr(float(pub)) else 0
    same = (mine is None and pub is None) or (mine is not None and pub is not None and
                                              (math.isclose(mine, pub, rel_tol=1e-9, abs_tol=1e-9) or round(mine, d) == round(float(pub), d)))
    print(f"{a.metric} {a.config}: {len(gs)} goals in scope, {succ} successful")
    print(f"recalculated {mine}\npublished    {pub}\n{'MATCH' if same else 'DIFFERENT'}")
    return 0 if same else 1


if __name__ == "__main__":
    sys.exit(main())
