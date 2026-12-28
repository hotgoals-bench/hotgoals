"""Export the temperature curve and thermal signature of every goal from a measurement store (read only).

For each goal with a recorded model run, over its execution window plus the recovery window:
  - hottest sensor (zone 1) at full resolution, merged from the session and run recorders on their common clock
  - GPU zone (zone 6) and GPU power (rail 8), binned to 1 s for plotting
  - attempt starts and outcomes
and the signature entries that need the samples: heating rate, time above 80/85/90 C, TEG, recovery fall,
recovery exposure and coverage. Start, peak and rise come from the analysis pipeline, so they match the paper.

Run:
  python scripts/export_traces.py --store "$BENCH_STORE" --pipeline "$PIPELINE" --out release/traces
Writes release/traces/g<goal>.json and release/traces/signatures.csv. Prints progress every 100 goals.
"""
import argparse, csv, json, math, pathlib, sqlite3, sys
import numpy as np
import pandas as pd
import yaml

K_EV = 8.617333e-5


def af(c, ea, t0):
    return np.exp(ea / K_EV * (1 / (t0 + 273.15) - 1 / (np.asarray(c, float) + 273.15)))


def trap(t, y, gap, lo=-np.inf, hi=np.inf):
    """Trapezoid integral of y over t within [lo, hi]; intervals longer than gap are left out (missing)."""
    s = miss = 0.0
    for i in range(1, len(t)):
        a, b = t[i - 1], t[i]
        if b <= lo or a >= hi:
            continue
        dt = b - a
        if dt > gap:
            miss += dt
            continue
        s += dt * (y[i] + y[i - 1]) / 2
    return s, miss


def time_above(t, T, thr, gap, lo, hi):
    s = 0.0
    for i in range(1, len(t)):
        if t[i] <= lo or t[i - 1] >= hi or t[i] - t[i - 1] > gap:
            continue
        if T[i] > thr and T[i - 1] > thr:
            s += t[i] - t[i - 1]
    return s


def max_rate(t, T, win, lo, hi):
    m = (t >= lo) & (t <= hi)
    t, T = t[m], T[m]
    if len(t) < 2:
        return float("nan")
    j = np.searchsorted(t, t + win)
    ok = j < len(t)
    if not ok.any():
        return float(np.nanmax(np.diff(T) / np.maximum(np.diff(t), 1e-3)))
    Tw = np.interp(t[ok] + win, t, T)
    return float(np.max(Tw - T[ok]) / win)


def binned(t, v, step=1.0):
    if not len(t):
        return [], []
    k = np.floor(t / step).astype(int)
    df = pd.DataFrame({"k": k, "v": v}).groupby("k").v.mean()
    return (df.index.values * step).tolist(), df.values.tolist()


def q(con, sql, args):
    return pd.read_sql(sql, con, params=args)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--store", required=True)
    ap.add_argument("--pipeline", required=True, help="folder with out/executions.csv, data/q17_*.csv, freeze/rules.yaml")
    ap.add_argument("--out", default="release/traces")
    a = ap.parse_args()
    P = pathlib.Path(a.pipeline)
    R = yaml.safe_load(open(P / "freeze/rules.yaml"))
    EA, T0, TB, GAP = float(R["ea_ev"]), float(R["t0_c"]), float(R["baseline_c"]), float(R["max_gap_s"])
    REC, WIN = float(R.get("recovery_window_s", 60)), float(R.get("slope_window_s", 5))
    out = pathlib.Path(a.out); out.mkdir(parents=True, exist_ok=True)

    ex = pd.read_csv(P / "out/executions.csv")
    at = pd.read_csv(P / "data/q17_attempt_heat_merged.csv")
    ex["has_run"] = ex.has_run.astype(str).str.lower().isin(["true", "1", "1.0"])
    ex = ex[ex.has_run & ex.st.notna() & ex.en.notna()]   # goals without a session use the run recorder alone
    con = sqlite3.connect(f"file:{a.store}?mode=ro", uri=True)
    afb = float(af(TB, EA, T0))
    sig_rows = []
    for n, g in enumerate(ex.itertuples(), 1):
        st, en = int(g.st), int(g.en)
        sid = int(g.sid) if not pd.isna(g.sid) else -1
        hi_ns = en + int(REC * 1e9)
        att = at[at.goal_id == g.goal_id].sort_values("attempt_number")
        runs = [int(r) for r in att.run_id.dropna().unique()] or [-1]
        rq = ",".join("?" * len(runs))

        def zone(z):
            d = q(con, f"SELECT timestamp_ns t, temp_celsius v FROM te_thermal_samples WHERE session_id=? AND zone_id={z} "
                       f"AND quality_flag='VALID' AND timestamp_ns BETWEEN ? AND ? UNION SELECT timestamp_ns, temp_celsius "
                       f"FROM thermal_samples_v2 WHERE run_id IN ({rq}) AND zone_id={z} AND quality_flag='VALID' "
                       f"AND timestamp_ns BETWEEN ? AND ? ORDER BY 1", [sid, st, hi_ns, *runs, st, hi_ns])
            d = d.drop_duplicates("t")
            return (d.t.values - st) / 1e9, d.v.values.astype(float)

        t1, z1 = zone(1)
        if len(t1) < 3:
            continue
        t6, z6 = zone(6)
        p = q(con, f"SELECT timestamp_ns t, power_mw v FROM te_power_rail_samples WHERE session_id=? AND rail_id=8 "
                   f"AND quality_flag='VALID' AND timestamp_ns BETWEEN ? AND ? UNION SELECT timestamp_ns, power_mw "
                   f"FROM power_rail_samples WHERE run_id IN ({rq}) AND rail_id=8 AND timestamp_ns BETWEEN ? AND ? ORDER BY 1",
              [sid, st, hi_ns, *runs, st, hi_ns]).drop_duplicates("t")
        tp, pw = (p.t.values - st) / 1e9, p.v.values / 1000.0

        dur = (en - st) / 1e9
        exc = af(z1, EA, T0) - afb
        teg, miss = trap(t1, exc, GAP, 0, dur)
        teg05, _ = trap(t1, af(z1, 0.5, T0) - float(af(TB, 0.5, T0)), GAP, 0, dur)
        teg09, _ = trap(t1, af(z1, 0.9, T0) - float(af(TB, 0.9, T0)), GAP, 0, dur)
        rexp, _ = trap(t1, exc, GAP, dur, dur + REC)
        tail = z1[(t1 >= dur + REC - 5) & (t1 <= dur + REC)]
        sig = dict(goal_id=int(g.goal_id), rate=round(max_rate(t1, z1, WIN, 0, dur), 3),
                   t80=round(time_above(t1, z1, 80, GAP, 0, dur), 1), t85=round(time_above(t1, z1, 85, GAP, 0, dur), 1),
                   t90=round(time_above(t1, z1, 90, GAP, 0, dur), 1), teg=round(teg, 1), teg05=round(teg05, 1), teg09=round(teg09, 1),
                   fall=round(float(g.peak) - float(tail.mean()), 2) if sid >= 0 and len(tail) and not math.isnan(g.peak) else None,
                   rexp=round(rexp, 1) if sid >= 0 else None, coverage=round(max(0.0, 1 - miss / dur), 4) if dur > 0 else None)
        sig_rows.append(sig)

        tb, zb = binned(t1, z1); t6b, z6b = binned(t6, z6); tpb, pb = binned(tp, pw)
        grid = sorted(set(tb))
        m6, mp = dict(zip(t6b, z6b)), dict(zip(tpb, pb))
        ms = (t1 <= dur + REC)
        traw, zraw = t1[ms], z1[ms]
        dt_ms = np.diff(np.round(traw * 1000).astype(np.int64)).tolist()
        dT = np.diff(np.round(zraw * 10).astype(np.int64)).tolist()
        tr = {"goal": int(g.goal_id), "exec": [0.0, round(dur, 3)], "recovery_s": REC,
              "t": grid, "z1": [round(v, 2) for v in zb], "z6": [round(m6[x], 2) if x in m6 else None for x in grid],
              "p": [round(mp[x], 2) if x in mp else None for x in grid],
              "attempts": [[round((int(r.st) - st) / 1e9, 2), round((int(r.en) - st) / 1e9, 2), str(r.outcome)]
                           for r in att.itertuples() if not pd.isna(r.st) and not pd.isna(r.en)],
              "raw": {"t0_ms": int(round(traw[0] * 1000)) if len(traw) else 0, "dt_ms": dt_ms,
                      "T0_dC": int(round(zraw[0] * 10)) if len(zraw) else 0, "dT_dC": dT}}
        (out / f"g{int(g.goal_id)}.json").write_text(json.dumps(tr, separators=(",", ":")))
        if n % 100 == 0:
            print(f"{n}/{len(ex)} goals", flush=True)
    pd.DataFrame(sig_rows).to_csv(out / "signatures.csv", index=False)
    print(f"wrote {len(sig_rows)} traces and signatures.csv to {out}", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
