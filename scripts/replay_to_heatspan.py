#!/usr/bin/env python3
"""Turn one released session replay into HeatSpan input (temps.csv, windows.csv) and compare HeatSpan's per goal
exposure and cycling with the released goal values (reproduction level 3).

Usage:
  python3 scripts/replay_to_heatspan.py --session 497 --out /tmp/s497          # writes temps.csv and windows.csv
  heatspan report --temps /tmp/s497/temps.csv --windows /tmp/s497/windows.csv --baseline-c 43.6 --json /tmp/s497/report.json
  python3 scripts/replay_to_heatspan.py --session 497 --out /tmp/s497 --check /tmp/s497/report.json
The baseline is the one released for the session's firmware (manifest baselines_c; 43.6 C after the update, 49.8 C before).
"""
import argparse, csv, gzip, json, math, pathlib, sys


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--session", type=int, required=True)
    ap.add_argument("--site", default="site")
    ap.add_argument("--out", required=True)
    ap.add_argument("--check", help="HeatSpan report JSON to compare with the released goal values")
    ap.add_argument("--tol", type=float, default=1e-6)
    a = ap.parse_args()
    d = pathlib.Path(a.site) / "data/campaign"
    with gzip.open(d / f"replay/s{a.session}.json.gz", "rt") as fh:
        r = json.load(fh)
    g = json.loads((d / "goals.json").read_text())
    goals = [dict(zip(g["keys"], x)) for x in g["goals"]]
    goals = sorted([x for x in goals if x["session"] == a.session and x["t0"] is not None], key=lambda x: x["t0"])
    out = pathlib.Path(a.out); out.mkdir(parents=True, exist_ok=True)
    if not a.check:
        with open(out / "temps.csv", "w", newline="") as f:
            w = csv.writer(f); w.writerow(["time_s", "temp_c"])
            for t, v in enumerate(r["temp_c"]):
                if v is not None:
                    w.writerow([t, f"{v:.2f}"])
        with open(out / "windows.csv", "w", newline="") as f:
            w = csv.writer(f); w.writerow(["id", "start_s", "end_s", "kind", "success"])
            for x in goals:
                w.writerow([f"goal{x['id']}", x["t0"], x["t1"], "goal", 1 if x["verified"] else 0])
            for i, e in enumerate(e for e in r["events"] if e["kind"] == "rest" and e.get("end") is not None):
                w.writerow([f"rest{i + 1}", e["t"], e["end"], "pause", ""])
        print(f"wrote {out / 'temps.csv'} and {out / 'windows.csv'}: {len(goals)} goals")
        return 0
    rep = json.loads(pathlib.Path(a.check).read_text())
    hs = {w["id"]: w for w in rep["windows"] if w["kind"] == "goal"}
    bad = 0
    for x in goals:
        h = hs.get(f"goal{x['id']}")
        if h is None:
            continue
        for k, hk in (("teg", "exposure"), ("tcg", "cycling_isolated")):
            if x.get(k) is None or h.get(hk) is None:
                continue
            if not math.isclose(x[k], h[hk], rel_tol=1e-6, abs_tol=a.tol):
                bad += 1
                print(f"goal {x['id']} {k}: released {x[k]}, HeatSpan {h[hk]}")
    print(f"{len(goals)} goals compared: " + ("MATCH" if not bad else f"{bad} values differ"))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
