#!/usr/bin/env python3
"""Write a synthetic site/data/campaign/ in the exact shape build_campaign_data.py writes.

Development and tests only: every value is invented. The real build overwrites the folder.
Usage: python3 tests/synth_campaign.py site/data/campaign
"""
import gzip, hashlib, json, math, random, sys
from pathlib import Path

R = random.Random(42)
TB = 43.6
KEYS = ["id", "session", "round", "model", "precision", "size_b", "engine", "suite", "wf", "task", "completed", "verified",
        "attempts", "calls", "seconds", "lead_in", "energy_j", "tokens", "start", "peak", "rise", "rate", "t85", "t92",
        "teg", "tcg", "teg_runs", "tcg_runs", "swing", "fall", "rexp", "coverage", "stop_breached", "guard_overlap",
        "prev_peak", "prev_len", "prev_pause", "t0", "t1", "page"]
MODELS = [("Qwen3 30B A3B", "FP8", 30), ("Mistral 7B", "bf16", 7), ("Qwen3 4B", "bf16", 4), ("Qwen3 4B", "FP8", 4)]
SUITES = [("common linear", "linear"), ("common agentic", "agentic"), ("extended agentic", "agentic")]
TASKS = ["factual_qa", "science_qa", "sentiment_analysis", "logical_reasoning", "gsm8k_basic", "gsm8k_multi_step",
         "t3_reasoning_hard", "bug_fixing", "code_sorting", "debug_python_logic"]
EXT = ["tg_deep_chain_4", "tg_search_synthesize", "current_info_retrieval", "file_analysis_pipeline",
       "energy_trend_analysis", "bfcl_multi_turn_base_122", "bfcl_multi_turn_base_48", "db_query_analysis_v2"]


def rainflow(x, min_range=5.0):
    tp = [(i, v) for i, v in enumerate(x) if 0 < i < len(x) - 1 and (v - x[i - 1]) * (x[i + 1] - v) < 0]
    st, out = [], []
    for p in tp:
        st.append(p)
        while len(st) >= 3:
            a, b = abs(st[-1][1] - st[-2][1]), abs(st[-2][1] - st[-3][1])
            if a < b:
                break
            if len(st) == 3:
                out.append({"t_open": st[0][0], "t_close": st[1][0], "range_c": round(b, 2), "half": True}); st.pop(0)
            else:
                out.append({"t_open": st[-3][0], "t_close": st[-2][0], "range_c": round(b, 2), "half": False})
                last = st.pop(); st.pop(); st.pop(); st.append(last)
    return [c for c in out if c["range_c"] >= min_range]


def w(c):
    return (c["range_c"] / 10) ** 2 * (0.5 if c["half"] else 1)


def session(sid, m, su, n):
    T, P, ev, goals, t, cur = [], [], [], [], 0, 55 + R.uniform(-.4, .4)
    ext = su[0].startswith("ext")
    ev += [{"t": 0, "kind": "session_start", "label": "Session start"}, {"t": 0, "end": 30, "kind": "gate_wait", "label": "Gate wait"}]

    def step(target, k, pw):
        nonlocal cur, t
        cur += (target - cur) * k + R.uniform(-.25, .25); T.append(round(cur, 2)); P.append(round(pw, 1)); t += 1
    for _ in range(30):
        step(55, .05, 14)
    heat = (1.12 if m[1] == "FP8" else 1) * (1.2 if su[1] == "agentic" else 1)
    prev = None
    for g in range(n):
        gid = sid * 100 + g
        task = (EXT if ext else TASKS)[g % len(EXT if ext else TASKS)]
        g0, att = t, 1 if R.random() > .15 else 2
        ev.append({"t": t, "kind": "goal_start", "label": "Goal %d start" % gid, "goal_id": gid})
        calls, first_call = 0, None
        for a in range(att):
            ev.append({"t": t, "kind": "attempt", "label": "Attempt %d" % (a + 1), "goal_id": gid})
            for c in range(R.randint(1, 4) if su[1] == "agentic" else 1):
                pre, dec = R.randint(1, 3), R.randint(6, 30)
                first_call = t if first_call is None else first_call
                r0 = t
                ev.append({"t": t, "end": t + pre, "kind": "prefill", "label": "Prefill", "goal_id": gid})
                ev.append({"t": t + pre, "end": t + pre + dec, "kind": "decode", "label": "Decode", "goal_id": gid, "tokens": dec * 38})
                for _ in range(pre + dec):
                    step(62 + 22 * heat * (.6 + .4 * R.random()), .07, 28 + 55 * heat * R.uniform(.85, 1.05))
                ev.append({"t": r0, "end": t, "kind": "run", "label": "Model run", "goal_id": gid})
                calls += 1
                if ext and R.random() < .6:
                    k = R.randint(2, 6)
                    ev.append({"t": t, "end": t + k, "kind": "tool", "label": "Tool call and wait", "goal_id": gid})
                    for _ in range(k):
                        step(50, .04, 18)
            if a == 0 and att == 2:
                ev.append({"t": t, "kind": "retry", "label": "Retry", "goal_id": gid})
        comp = R.random() > .05
        ver = comp and R.random() < .55 + .1 * m[2] / 30
        ev.append({"t": t, "kind": "goal_end", "label": "Goal %d end" % gid, "goal_id": gid, "completed": comp, "verified": ver})
        goals.append(dict(id=gid, task=task, t0=g0, t1=t, completed=comp, verified=ver, attempts=att, calls=calls,
                          lead_in=first_call - g0, prev=prev))
        rest = R.randint(8, 20)
        ev.append({"t": t, "end": t + rest, "kind": "rest", "label": "Harness rest"})
        for _ in range(rest):
            step(48, .05, 15)
        prev = goals[-1]
        if cur > 86 and R.random() < .3:
            ev.append({"t": t, "kind": "guard_stop", "label": "Guard stop"})
            for _ in range(25):
                step(50, .06, 13)
            ev.append({"t": t, "kind": "guard_resume", "label": "Guard resume"})
    ev.append({"t": t, "kind": "session_end", "label": "Session end"})
    ev.sort(key=lambda e: (e["t"], e["kind"] != "goal_start"))
    gap = len(T) // 3
    for i in range(gap, gap + 6):
        T[i] = None
    ex, acc, en, e = [], 0, [], 0
    for v, p in zip(T, P):
        if v is not None:
            acc += max(0, v - TB) / (60 - TB)
        e += p; ex.append(round(acc, 3)); en.append(round(e, 1))
    cyc = rainflow([v if v is not None else TB for v in T])
    return T, P, ev, goals, ex, en, cyc, [[gap, 6]]


def main(out):
    out = Path(out); (out / "replay").mkdir(parents=True, exist_ok=True)
    rows, sessions, sid = [], [], 500
    for rnd in (1, 2, 3):
        for m in MODELS:
            for su in SUITES:
                T, P, ev, gl, ex, en, cyc, gaps = session(sid, m, su, 8 if su[0].startswith("ext") else 10)
                runs = [e for e in ev if e["kind"] == "run"]
                for g in gl:
                    seg = [v for v in T[g["t0"]:g["t1"]] if v is not None]
                    a, b = g["t0"], g["t1"]
                    gc = [c for c in cyc if a <= c["t_open"] and c["t_close"] < b]
                    rr = [r for r in runs if r["goal_id"] == g["id"]]
                    teg_r = sum(ex[r["end"] - 1] - ex[r["t"] - 1] for r in rr)
                    tcg_r = sum(w(c) for c in cyc if any(r["t"] <= c["t_open"] and c["t_close"] < r["end"] for r in rr))
                    rise5 = max([seg[i + 5] - seg[i] for i in range(len(seg) - 5)], default=None)
                    rows.append(dict(id=g["id"], session=sid, round=rnd, model=m[0], precision=m[1], size_b=m[2], engine="vLLM",
                                     suite=su[0], wf=su[1], task=g["task"], completed=g["completed"], verified=g["verified"],
                                     attempts=g["attempts"], calls=g["calls"], seconds=b - a, lead_in=g["lead_in"],
                                     energy_j=round(en[b - 1] - en[a - 1], 1),
                                     tokens=sum(e.get("tokens", 0) for e in ev if e.get("goal_id") == g["id"]),
                                     start=seg[0], peak=max(seg), rise=round(max(seg) - seg[0], 2),
                                     rate=round(rise5 / 5, 3) if rise5 is not None else None,
                                     t85=sum(v > 85 for v in seg), t92=sum(v > 92 for v in seg),
                                     teg=round(ex[b - 1] - ex[a - 1], 3), tcg=sum(w(c) for c in gc),
                                     teg_runs=round(teg_r, 3), tcg_runs=tcg_r,
                                     swing=max([c["range_c"] for c in gc], default=0), fall=round(R.uniform(4, 15), 1),
                                     rexp=round(R.uniform(1, 9), 2), coverage=1.0 if R.random() > .03 else .86,
                                     stop_breached=False, guard_overlap=False,
                                     prev_peak=g["prev"] and max(v for v in T[g["prev"]["t0"]:g["prev"]["t1"]] if v is not None),
                                     prev_len=g["prev"] and g["prev"]["t1"] - g["prev"]["t0"],
                                     prev_pause=g["prev"] and a - g["prev"]["t1"],
                                     t0=a, t1=b, page="thermal/gb10/s%d/goal_%d.html" % (sid, g["id"])))
                valid = [v for v in T if v is not None]
                sessions.append(dict(session=sid, round=rnd, model=m[0], precision=m[1], suite=su[0], wf=su[1], goals=len(gl),
                                     verified=sum(g["verified"] for g in gl), start=valid[30], peak=max(valid), seconds=len(T),
                                     teg_session=ex[-1], tcg_session=round(sum(w(c) for c in cyc), 4),
                                     teg_goal_sum=round(sum(r["teg"] for r in rows if r["session"] == sid), 3),
                                     tcg_goal_sum=round(sum(r["tcg"] for r in rows if r["session"] == sid), 4),
                                     guard_stops=sum(e["kind"] == "guard_stop" for e in ev),
                                     page="thermal/gb10/s%d/index.html" % sid))
                rep = dict(session=sid, dt_s=1, baseline_c=TB, gate_c=55, stop_c=92, ceiling_c=95, temp_c=T, power_w=P,
                           exposure_cum=ex, energy_cum_j=en, cycles=cyc, gaps=gaps, events=ev)
                with gzip.open(out / "replay" / ("s%d.json.gz" % sid), "wt") as fh:
                    json.dump(rep, fh, separators=(",", ":"))
                sid += 1
    lb = []
    for m in MODELS:
        for su in SUITES:
            gs = [r for r in rows if (r["model"], r["precision"], r["suite"]) == (m[0], m[1], su[0])]
            ok, done = sum(g["verified"] for g in gs), sum(g["completed"] for g in gs)
            pk = sorted(g["peak"] for g in gs)
            per = lambda k, d: sum(g[k] for g in gs) / d if d else None
            lb.append(dict(model=m[0], precision=m[1], size_b=m[2], engine="vLLM", suite=su[0], wf=su[1], goals_run=len(gs),
                           verified_n=ok, completed_n=done, success_rate=ok / len(gs), completion_rate=done / len(gs),
                           epsg_j=per("energy_j", ok), tesg=per("teg", ok), tcsg=per("tcg", ok),
                           epcg_j=per("energy_j", done), tecg=per("teg", done), tccg=per("tcg", done),
                           tesg_runs=per("teg_runs", ok), tcsg_runs=per("tcg_runs", ok),
                           peak_p50=pk[len(pk) // 2], peak_p95=pk[int(.95 * (len(pk) - 1))], above85_s=sum(g["t85"] for g in gs),
                           rounds_agree=R.random() > .3, kendall_tau=round(R.uniform(.6, 1), 3), loaded_idle_c=round(R.uniform(48, 52), 1),
                           start_p50=sorted(g["start"] for g in gs)[len(gs) // 2], baseline_c=TB, boundary="goal windows",
                           ci={k: [round(v * .9, 4), round(v * 1.1, 4)] for k, v in
                               (("tesg", per("teg", ok)), ("tcsg", per("tcg", ok)), ("epsg_j", per("energy_j", ok)), ("success_rate", ok / len(gs)))}))
    keys = {"absCycMissMedPct": "46.2", "thrRevN": "7", "absPausePairsN": "9", "thrSilentAgPct": "31.4",
            "rampExposureEqS": "361.49", "rampWeightedA": "19", "rampWeightedB": "17",
            "planCatchPct": "72", "planFalsePct": "8", "planCatchAvgPct": "35", "planFalseAvgPct": "19"}
    up = [44 + i * .35 for i in range(120)]
    a = up + up[::-1] + up + up[::-1]
    b = sorted(a[:240]) + sorted(a[240:], reverse=True)
    ramp = dict(baseline_c=TB, a=dict(temp_c=[round(v, 2) for v in a], cycles=rainflow(a)),
                b=dict(temp_c=[round(v, 2) for v in b], cycles=rainflow(b)), exposure_eq_s=361.49, weighted=dict(a=19, b=17))
    sch = []
    for name, pause in (("No pause", 0), ("Short pause", 15), ("Long pause", 45)):
        tr, cur, wins, t = [], 55., [], 0
        for _ in range(6):
            s0 = t
            for _ in range(60):
                cur += (84 - cur) * .07; tr.append(round(cur, 2)); t += 1
            wins.append([s0, t])
            for _ in range(pause):
                cur += (46 - cur) * .05; tr.append(round(cur, 2)); t += 1
        cy = rainflow(tr)
        sch.append(dict(name=name, pause_s=pause, temp_c=tr, goal_windows=wins, cycles=cy, verified=5, completed=6,
                        teg_goal_sum=round(sum(max(0, v - TB) for a_, b_ in wins for v in tr[a_:b_]) / 16.4, 2), teg_session=round(sum(max(0, v - TB) for v in tr) / 16.4, 2),
                        tcg_goal_sum=round(sum(w(c) for c in cy if any(x[0] <= c["t_open"] and c["t_close"] < x[1] for x in wins)), 3),
                        tcg_session=round(sum(w(c) for c in cy), 3)))
    alloc = [dict(goal_id=9000 + i, own=round(1 + R.random(), 3), allocated=round(1.4 + R.random(), 3)) for i in range(8)]
    pairs = [dict(label="pair %d" % i, metric=m, preferred_model_execution="A", preferred_schedule="B" if i % 3 == 0 else "A") for i in range(6) for m in ("exposure", "cycling")]
    bounds = dict(schedules=sch, shortfall_pct=46.2, pairs=pairs, allocation=alloc, residual=.41,
                  session_total=round(sum(x["allocated"] for x in alloc) + .41, 3))
    files = {"goals.json": {"keys": KEYS, "goals": [[r[k] for k in KEYS] for r in rows]},
             "sessions.json": sessions, "leaderboard.json": {"rows": lb, "provisional": True,
             "excluded": [{"model": "Mistral Small 3.2 24B", "precision": "bf16", "suite": "common", "goals_run": 4, "of": 44,
                           "reason": "Did not complete the common suite under the policy (hard ceiling 95.2 C after 4 of 44 common goals, round 1)."}]},
             "keys.json": keys, "ramp.json": ramp, "boundaries.json": bounds,
             "figures.json": {"fig1_pair": [rows[3]["id"], rows[17]["id"]], "fig2_sessions": [500, 501, 502]},
             "particles.json": [round(R.choice(rows)["peak"] - R.uniform(0, 30), 1) for _ in range(1400)]}
    sha = {}
    for k, v in files.items():
        (out / k).write_text(json.dumps(v, separators=(",", ":")))
    for p in sorted(out.rglob("*")):
        if p.is_file() and p.name != "manifest.json":
            sha[str(p.relative_to(out))] = hashlib.sha256(p.read_bytes()).hexdigest()
    (out / "manifest.json").write_text(json.dumps(dict(dataset="HotGoals campaign", synthetic=True, provisional=True,
        export_date="2026-12-28", freeze_commit="8512f9b", heatspan_version="1.2.0", heatspan_param_hash="synthetic",
        baselines_c={"GB10 old firmware": 49.30, "GB10 new firmware": 43.6, "x86": 38.00, "M4": 39.41}, files=sha), indent=1))
    print("synthetic campaign:", len(rows), "goals,", len(sessions), "sessions ->", out)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "site/data/campaign")
