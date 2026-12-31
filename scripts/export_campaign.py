#!/usr/bin/env python3
"""Export the campaign from the measurement store for the site: one goals CSV and one replay file per session.

Runs in the measurement platform's environment (it imports its thermal accounting) and opens the store read only.
All thermal values come from the thermal library through the platform: goal values from its goal rows, per second
exposure from the library's own window accounting over 1 s cells, cycles from its rainflow. This script only selects,
renames and writes. Nothing here names a person, host or path; the store path is an argument and never written out.

Usage (from the platform worktree, with its venv):
  PYTHONPATH=<platform worktree> python3 scripts/export_campaign.py --store STORE.db --out EXPORT_DIR [--config scripts/campaign_site.yaml]
         [--sessions 497-580] [--probe] [--no-cells]
Writes EXPORT_DIR/goals_campaign.csv, EXPORT_DIR/replays/s<session>.json.gz and EXPORT_DIR/replays/stamp.json.
--probe prints one session's cycle object and window values and stops (use it once to confirm the field names).
"""
import argparse, csv, gzip, json, math, pathlib, re, sys, time
import yaml

import heatspan
from core.validation import thermal_show_html as tsh     # recovery window and recovery exposure: one definition, the platform's (B27)
RECOVERY_S = tsh._recovery_s()
from core.validation import thermal_account as ta
from core.validation import thermal_laws as tl

ROOT = pathlib.Path(__file__).resolve().parent.parent
GOAL_RE = re.compile(r"^(?P<tag>\S+) r(?P<round>\d+) (?P<model>\S+) (?P<suite>\S+)$")
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from verdicts import resolve_verdicts    # one public verdict rule (package A)


def num(x):
    if x is None or isinstance(x, str):
        return None
    try:
        x = float(x)
    except (TypeError, ValueError):
        return None
    return x if math.isfinite(x) else None


def cyc(c, t):
    """(t_open, t_close, range_c, half, weight) of one library cycle: legs carry trace indices, n is 0.5 or 1."""
    legs = getattr(c, "legs", None) or ()
    if not legs:
        return None, None, None, False, None
    a, b = float(t[int(legs[0].i0)]), float(t[int(min(legs[-1].i1, len(t) - 1))])
    return num(a), num(b), num(c.range_c), float(c.n) < 1, num(c.weight)


def campaign_sessions(conn, pattern, lo, hi):
    """{session: (experiment_goal, [run ids])} for runs whose experiment goal matches; sessions by the platform's own link."""
    out = {}
    for rid, eg in conn.execute("SELECT r.run_id, e.experiment_goal FROM runs r JOIN experiments e ON e.exp_id = r.exp_id "
                                "WHERE e.experiment_goal LIKE ?", (pattern,)):
        sid = ta.session_of_run(conn, rid)
        if sid is None or not (lo <= sid <= hi):
            continue
        out.setdefault(sid, [eg, []])[1].append(rid)
    return out


def cells(trace, dur):
    """Per second exposure from the library: one 'other' window per 1 s cell, accounted together."""
    n = int(math.ceil(dur))
    ws = [heatspan.Window("c:%d" % i, float(i), float(min(i + 1, dur)), "other") for i in range(n)]
    acc = heatspan.account(trace, ws, session=(0.0, dur), view=("other",))
    vals = {w.id: w.exposure for w in acc.windows if w.kind == "other"}
    return [num(vals.get("c:%d" % i)) for i in range(n)]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--store", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--config", default=str(ROOT / "scripts/campaign_site.yaml"))
    ap.add_argument("--sessions", default="0-999999")
    ap.add_argument("--probe", action="store_true")
    ap.add_argument("--no-cells", action="store_true", help="skip per second exposure (replay counters then step at goal ends)")
    ap.add_argument("--figure-goals", default="", help="goal ids shown as figure examples (their sessions are exported as population 'figure')")
    ap.add_argument("--corrections", help="reviewed verdict corrections CSV (goal_id, corrected) for goals whose correction is not in the store")
    a = ap.parse_args()
    cfg = yaml.safe_load(open(a.config))
    ex = cfg["export"]
    lo, hi = (int(x) for x in a.sessions.split("-"))
    out = pathlib.Path(a.out); (out / "replays").mkdir(parents=True, exist_ok=True)
    conn = tl.open_ro(a.store)
    sess = campaign_sessions(conn, ex["experiment_like"], lo, hi)
    print(f"campaign sessions: {len(sess)}", flush=True)
    fig = {}
    for g in [x for x in a.figure_goals.split(",") if x.strip()]:
        sid = ta.session_of_goal(conn, int(g))
        if sid is None:      # older sessions: no workload window; take the session whose recording holds the run's start
            r = conn.execute("SELECT s.session_id FROM te_session s WHERE (SELECT min(b.mark_wall_ns) FROM run_boundary_reads b "
                             "WHERE b.mark = 't0' AND b.run_id = (SELECT run_id FROM goal_attempt WHERE goal_id = ? AND run_id IS NOT NULL "
                             "ORDER BY attempt_number LIMIT 1)) BETWEEN s.start_ns AND coalesce(s.end_ns, s.start_ns + 86400000000000) "
                             "ORDER BY s.start_ns DESC LIMIT 1", (int(g),)).fetchone()
            sid = r[0] if r else None
            print(f"figure goal {g}: session {sid} (by recording window)", flush=True)
        if sid is not None and sid not in sess:
            fig[sid] = True
            sess[sid] = ["figure r0 figure figure", tl.runs_of_session(conn, sid)]
    if fig:
        print(f"figure sessions: {sorted(fig)}", flush=True)
    rows, stamp = [], {}
    wf_of = dict(conn.execute("SELECT goal_id, workflow_type FROM goal_execution"))
    verdicts = resolve_verdicts(conn, a.corrections)   # reviewed correction > stored assessment > no verdict
    for sid in sorted(sess):
        eg, _ = sess[sid]
        m = GOAL_RE.match(eg or "")
        if not m:
            print(f"  session {sid}: experiment goal '{eg}' not in the expected form; skipped"); continue
        if m["suite"] not in ex["suites"] and sid not in fig:
            print(f"  session {sid}: suite {m['suite']} not exported (checked tier)"); continue
        model, prec, size = (cfg["models"].get(m["model"]) or [m["model"], "", None])
        population = "figure" if sid in fig else "campaign"
        t0 = time.time()
        ids = tl.runs_of_session(conn, sid)
        try:
            acc, info = ta.account(conn, sid, ids, "goal")
        except ValueError as e:      # e.g. a session that was never closed: the platform cannot bound it, so it is not exported
            print(f"  session {sid}: not exported ({e})", flush=True)
            continue
        tr = info["trace"]
        T = [num(y) for y in tr.t.tolist()]
        Y = [num(y) for y in tr.y.tolist()]
        dur = float(info["duration_s"])
        cyc_all = heatspan.rainflow(tr)
        if a.probe:
            print("cycle object:", repr(cyc_all[0]) if cyc_all else None, [x for x in dir(cyc_all[0]) if not x.startswith("_")] if cyc_all else "")
            print("parsed:", cyc(cyc_all[0], T) if cyc_all else None)
            w = next(x for x in acc.windows if x.kind == "goal")
            print("goal window:", {k: getattr(w, k) for k in ("id", "start", "end", "exposure", "cycling_isolated", "cycling_allocated", "coverage", "reliable")})
            t1 = time.time(); c = cells(tr, min(dur, 300.0)); print(f"cells for 300 s: {time.time() - t1:.1f} s, sum {sum(x or 0 for x in c):.3f}")
            return 0
        n = int(math.ceil(dur))
        temp = [None] * n                       # library trace on its own grid, placed on whole seconds
        for t, y in zip(T, Y):
            if t is not None and 0 <= t < n:
                temp[int(t)] = None if y is None else round(y, 2)
        gaps, i = [], 0
        while i < n:
            if temp[i] is None:
                j = i
                while j < n and temp[j] is None:
                    j += 1
                gaps.append([i, j - i]); i = j
            else:
                i += 1
        cycles = []
        for c in cyc_all:
            o, cl, rng, half, w = cyc(c, T)
            if o is None or cl is None or rng is None or not w or not getattr(c, "counted", True):
                continue      # cycles under the counting floor carry no weight and are not drawn
            cycles.append({"t_open": round(o, 2), "t_close": round(cl, 2), "range_c": round(rng, 3), "half": half, "w": w})
        expo = None if a.no_cells else cells(tr, dur)
        cum, s = None, 0.0
        if expo is not None:
            cum = []
            for x in expo:
                s += x or 0.0; cum.append(round(s, 5))
        grows = ta.goal_rows(acc, info, sid)
        vals = {w.id: w for w in acc.windows}
        attempts = [w for w in info["windows"] if w.kind == "attempt"]
        wins = {w.id: w for w in info["windows"]}
        energy = info.get("energy") or {}
        events = [{"t": 0, "kind": "session_start", "label": "Session start"}]
        for rid, (r0, r1) in (info.get("run_span") or {}).items() if isinstance(info.get("run_span"), dict) else (info.get("run_span") or []):
            events.append({"t": round(r0, 2), "end": round(r1, 2), "kind": "run", "label": "Model run"})
        goal_vals = {}
        for r in grows:
            gid = int(r["goal"]) if str(r["goal"]).isdigit() else r["goal"]
            gw = vals.get("goal:%s" % r["goal"])
            g0, g1 = r["start_s"], r["start_s"] + r["length_s"]
            ats = [x for x in attempts if x.parent == "goal:%s" % r["goal"]]
            teg_runs = sum(num(getattr(vals.get(x.id), "exposure", None)) or 0 for x in ats) if ats else None
            tcg_runs = sum(num(getattr(vals.get(x.id), "cycling_isolated", None)) or 0 for x in ats) if ats else None
            inside = [c for c in cycles if g0 <= c["t_open"] and c["t_close"] <= g1]
            # recovery exposure: the platform's own definition (the goal page radar), exact window (goal end, goal end + recovery_s]
            gwin = wins.get("goal:%s" % r["goal"])
            rexp = num(tsh._recovery_exp(tr, gwin.end)) if gwin is not None else None
            e = energy.get(gid, {}) if isinstance(gid, int) else {}
            rr = {k: (v if not isinstance(v, bool) else int(v)) for k, v in r.items()}
            if population == "figure":     # earlier sessions: the model and suite come from the goal itself
                model, prec, size = (r.get("model") or "", "", None)
            rr.update({"population": population, "round": int(m["round"]), "model": model, "model_token": m["model"], "precision": prec, "size_b": size, "suite": m["suite"],
                       "workflow": wf_of.get(gid), "t1_s": g1, "teg_runs": teg_runs, "tcg_runs": tcg_runs,
                       "largest_swing_c": max([c["range_c"] for c in inside], default=None), "recovery_exposure": rexp, **{k: v for k, v in e.items()}})
            rr.update(verdicts.row(gid) if isinstance(gid, int) else {"resolved_verdict": "no_verdict", "verified": 0, "with_verdict": 0})
            rows.append(rr)
            ok, done = bool(rr["verified"]), bool(r["completed"])   # never the platform's success flag
            events.append({"t": round(g0, 2), "kind": "goal_start", "label": "Goal %s start" % r["goal"], "goal_id": gid})
            for x in sorted(ats, key=lambda x: x.start):
                events.append({"t": round(x.start, 2), "end": round(x.end, 2), "kind": "attempt", "label": "Attempt %s" % (x.attrs or {}).get("attempt_number", ""), "goal_id": gid})
            events.append({"t": round(g1, 2), "kind": "goal_end", "label": "Goal %s end" % r["goal"], "goal_id": gid, "completed": done, "verified": ok,
                           "energy_j": (num(e.get("task_energy_uj")) or 0) / 1e6})
            goal_vals[str(gid)] = {"teg": num(getattr(gw, "exposure", None)), "tcg": num(getattr(gw, "cycling_isolated", None))}
        for w in info["windows"]:
            if w.kind == "pause":
                events.append({"t": round(w.start, 2), "end": round(w.end, 2), "kind": "rest", "label": "Pause between goals"})
        events.append({"t": round(dur, 2), "kind": "session_end", "label": "Session end"})
        events.sort(key=lambda e: (e["t"], e["kind"] != "goal_start"))
        rep = {"session": sid, "dt_s": 1, "baseline_c": info.get("baseline_c"), "gate_c": ex.get("gate_c"), "stop_c": ex.get("stop_c"),
               "ceiling_c": ex.get("ceiling_c"), "temp_c": temp, "power_w": [], "exposure_cum": cum, "cycles": cycles, "gaps": gaps,
               "events": events, "goal_values": goal_vals, "teg_session": num(acc.exposure), "tcg_session": num(acc.cycling)}
        with gzip.open(out / "replays" / f"s{sid}.json.gz", "wt") as fh:
            json.dump(rep, fh, separators=(",", ":"))
        stamp = {"heatspan_version": acc.version, "heatspan_param_hash": acc.params_hash, "recovery_s": RECOVERY_S}
        print(f"  session {sid}: {eg} · {len(grows)} goals · {len(cycles)} cycles · {time.time() - t0:.1f} s", flush=True)
    cols = list(dict.fromkeys(k for r in rows for k in r))
    with open(out / "goals_campaign.csv", "w", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=cols)
        w.writeheader()
        for r in rows:
            w.writerow({k: ("" if r.get(k) is None else r.get(k)) for k in cols})
    (out / "replays" / "stamp.json").write_text(json.dumps(stamp))
    print(f"wrote {len(rows)} goals to {out / 'goals_campaign.csv'} and {len(sess)} replay files")
    return 0


if __name__ == "__main__":
    sys.exit(main())
