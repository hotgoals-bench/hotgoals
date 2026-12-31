#!/usr/bin/env python3
"""Goal and session accounts for every released session, computed by HeatSpan from the released replays.

For each session the build writes both accounts side by side:
  goal windows only   exposure and cycling counted inside each goal on its own (the released goal values)
  whole session       exposure of the continuous trace, cycling of the continuous trace, and its allocation:
                      each counted cycle is shared among the windows its legs pass through; what no goal holds
                      stays as a residual (pauses, gates, idle), so allocated plus residual equals the session total.
It also lists the counted rainflow cycles with their times and the windows they touch, so a reader can inspect
which cycles a goal-only count misses (a cycle whose legs lie in more than one window).

Parity: HeatSpan's per goal exposure and isolated cycling must equal the released goal values (goals.json teg, tcg),
and the conservation law must hold in every session; otherwise the build stops.

Used by build_campaign_data.py (writes data/campaign/accounts.json before the manifest), or on its own:
  python3 scripts/build_accounts.py --site site --out /tmp/accounts.json
"""
from __future__ import annotations

import argparse
import gzip
import json
import math
import pathlib
import statistics
import sys

MAX_CYCLES = 400   # per session, largest weight first; the count of all cycles is always reported


def _hs():
    try:
        import heatspan
        from heatspan.account import account
        from heatspan.cycles import rainflow
        from heatspan.params import DEFAULT
        from heatspan.trace import from_arrays
        from heatspan.windows import Window
    except ImportError as e:
        raise SystemExit("accounts need HeatSpan in this Python: pip install \"git+https://github.com/hotgoals-bench/heatspan@dc4b48c\" (%s)" % e)
    return heatspan, account, rainflow, DEFAULT, from_arrays, Window


def _num(v, nd=6):
    if v is None:
        return None
    v = float(v)
    return round(v, nd) if math.isfinite(v) else None


def session_account(rep: dict, goals: list, baseline_c: float):
    heatspan, account, rainflow, DEFAULT, from_arrays, Window = _hs()
    t = [i for i, v in enumerate(rep["temp_c"]) if v is not None]
    y = [rep["temp_c"][i] for i in t]
    tr = from_arrays(t, y, DEFAULT.with_(baseline_c=baseline_c), origin="none")   # keep replay seconds: goal windows use them
    ws = [Window(f"goal{g['id']}", float(g["t0"]), float(g["t1"]), "goal", bool(g["verified"])) for g in goals]
    rests = [e for e in rep.get("events", []) if e["kind"] == "rest" and e.get("end") is not None]
    ws += [Window(f"rest{i + 1}", float(e["t"]), float(e["end"]), "pause") for i, e in enumerate(rests)]
    acc = account(tr, ws).to_dict()
    byid = {w["id"]: w for w in acc["windows"]}
    # cycles with times and the windows each leg passes through
    spans = sorted(((w.start, w.end, w.id) for w in ws), key=lambda x: x[0])

    def owner(sec):
        for a, b, wid in spans:
            if a <= sec < b:
                return wid
        return "between"
    cyc = [c for c in rainflow(tr) if c.counted]
    rows = []
    for c in cyc:
        legs = [(float(tr.t[l.i0]), float(tr.t[l.i1])) for l in c.legs]
        touched = sorted({owner(s) for a, b in legs for s in (a, (a + b) / 2, max(a, b - 1e-6))})
        goal_ids = sorted({x for x in touched if x.startswith("goal")})
        inside = len(touched) == 1 and touched[0].startswith("goal")
        rows.append({"range_c": _num(c.range_c, 2), "n": c.n, "weight": _num(c.weight), "t0": min(a for a, _ in legs), "t1": max(b for _, b in legs),
                     "windows": touched, "inside_one_goal": inside, "goals": [int(x[4:]) for x in goal_ids]})
    rows.sort(key=lambda r: -(r["weight"] or 0))
    total_w = sum(r["weight"] or 0 for r in rows)
    inside_w = sum(r["weight"] or 0 for r in rows if r["inside_one_goal"])
    gl = []
    for g in goals:
        w = byid.get(f"goal{g['id']}", {})
        gl.append({"id": int(g["id"]), "t0": g["t0"], "t1": g["t1"], "verified": bool(g["verified"]), "exposure": _num(w.get("exposure")),
                   "cycling_isolated": _num(w.get("cycling_isolated")), "cycling_allocated": _num(w.get("cycling_allocated")), "peak_c": _num(w.get("peak_c"), 2)})
    cs, ci, ca = acc.get("cycling"), acc.get("cycling_goals_isolated"), acc.get("cycling_goals_allocated")
    res = acc.get("residual_by_kind") or {}
    return {
        "baseline_c": baseline_c,
        "exposure_session": _num(acc.get("exposure")), "exposure_goals": _num(sum(x["exposure"] or 0 for x in gl)),
        "exposure_by_kind": {k: _num(v) for k, v in (acc.get("exposure_by_kind") or {}).items()},
        "cycling_session": _num(cs), "cycling_goals_isolated": _num(ci), "cycling_goals_allocated": _num(ca),
        # Equation (5): C - G = (C - P) + (P - G); P counts every piece (goals and the intervals between them) on its own
        "cycling_pieces": _num(acc.get("cycling_pieces")),
        "reset_effect": _num(cs - acc["cycling_pieces"]) if cs is not None and acc.get("cycling_pieces") is not None else None,
        "omitted_pieces": _num(acc["cycling_pieces"] - ci) if ci is not None and acc.get("cycling_pieces") is not None else None,
        "residual_by_kind": {k: _num(v) for k, v in res.items()},
        "shortfall_pct": _num(100 * (1 - ci / cs), 2) if cs else None,
        "cycles_counted": len(rows), "cycles_weight": _num(total_w), "cycles_inside_one_goal_weight": _num(inside_w),
        "cycles": rows[:MAX_CYCLES], "goals": gl, "laws_hold": bool(acc.get("laws_hold", True)),
    }, acc


def build(replay_dir, goal_rows, baseline_of, log=print):
    """goal_rows: dicts with id, session, t0, t1, verified, teg, tcg. Returns (accounts dict, list of parity issues)."""
    heatspan, *_ = _hs()
    by = {}
    for g in goal_rows:
        if g.get("t0") is not None and g.get("t1") is not None:
            by.setdefault(int(g["session"]), []).append(g)
    out, issues, checked = [], [], 0
    for sid in sorted(by):
        p = pathlib.Path(replay_dir) / f"s{sid}.json.gz"
        if not p.exists():
            continue
        with gzip.open(p, "rt") as fh:
            rep = json.load(fh)
        gs = sorted(by[sid], key=lambda x: x["t0"])
        s, acc = session_account(rep, gs, baseline_of(sid))
        s["session"] = sid
        if not s["laws_hold"]:
            issues.append(f"session {sid}: conservation laws do not hold")
        for g, h in zip(gs, s["goals"]):
            for k, hk in (("teg", "exposure"), ("tcg", "cycling_isolated")):
                if g.get(k) is None or h[hk] is None:
                    continue
                checked += 1
                if not math.isclose(float(g[k]), h[hk], rel_tol=1e-6, abs_tol=1e-6):
                    issues.append(f"goal {g['id']} {k}: released {g[k]}, HeatSpan {h[hk]}")
        out.append(s)
    sf = [s["shortfall_pct"] for s in out if s["shortfall_pct"] is not None]
    meta = {"heatspan_version": getattr(heatspan, "__version__", None), "sessions": len(out), "values_checked": checked,
            "shortfall_median_pct": _num(statistics.median(sf), 2) if sf else None,
            "reset_median_pct": _num(statistics.median([100 * s["reset_effect"] / s["cycling_session"] for s in out if s.get("reset_effect") is not None and s["cycling_session"]]), 2) if out else None,
            "omitted_median_pct": _num(statistics.median([100 * s["omitted_pieces"] / s["cycling_session"] for s in out if s.get("omitted_pieces") is not None and s["cycling_session"]]), 2) if out else None, "max_cycles_listed": MAX_CYCLES, "issues": issues[:50]}
    log(f"  accounts: {len(out)} sessions, {checked} goal values checked against HeatSpan, " + ("all match" if not issues else f"{len(issues)} issues"))
    return {**meta, "rows": out}, issues


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--site", default="site")
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    d = pathlib.Path(a.site) / "data/campaign"
    g = json.loads((d / "goals.json").read_text())
    rows = [dict(zip(g["keys"], x)) for x in g["goals"]]
    man = json.loads((d / "manifest.json").read_text())
    obs = man.get("baselines_observed_c") or []
    bl = {int(r["session"]): r["baseline_c"] for r in rows if r.get("baseline_c") is not None}
    if not bl and len(obs) != 1:
        raise SystemExit("no per goal baseline and not exactly one observed baseline in the manifest")
    res, issues = build(d / "replay", rows, lambda s: bl.get(s, obs[0] if obs else None))
    pathlib.Path(a.out).write_text(json.dumps(res, separators=(",", ":"), allow_nan=False))
    return 1 if issues else 0


if __name__ == "__main__":
    sys.exit(main())
