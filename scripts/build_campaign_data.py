#!/usr/bin/env python3
"""Build site/data/campaign/ from the measurement platform's exports. Reads files only; never a store.

Inputs
  --goals CSV [CSV ...]   per goal export of the platform (one row per goal), columns mapped in campaign_site.yaml
  --replays DIR           s<session>.json.gz written by scripts/export_replays.py (trace, power, events, exposure, cycles)
  --values values.tex     the paper's generated keys (\\setval{name}{value}); optional until the analysis is final
  --bench CSV             the pipeline's benchmark table, one row per model and suite; optional, enables parity
  --ramp JSON, --boundaries JSON   figure data in the site shape (see the docstrings of ramp_shape and bounds_shape)
  --scope CSV             the analysis window's per model counts file, freeze/cost_counts_by_model.csv (population, model,
                          model_complete, suite, task_id, workflow, in_b, submitted, never_started, with_verdict,
                          verified_successes), or freeze/cost_scope.csv (no model column: scope only, counts n/a);
                          one implementation of the rule for paper and site
  --interrupted CSV       goals that overlap a guard stop (column goal or goal_id; freeze/guard_stopped_goals.csv): the
                          "thermally interrupted" flag
  --config scripts/campaign_site.yaml
  --out site/data/campaign

Leaderboard rules (rule of Dec 29, 2026: which goals count): units are goals; rows are model, precision and suite.
  A, heat (peak P50 and P95, start, time above 85 C): every goal that ran; exposure and cycling summaries only from goals at or
     above the coverage floor, with the count left out.
  With a verdict (rescore verdict pass or fail; a candidate crash has none), never started and the scope come from the
  analysis window's scope file only; verified successes from the goals are checked against it.
  B, cost per success (EpSG, TESG, TCSG): the cost of every goal in scope (task and workflow in the scope file), whatever its
     verdict, below the floor or overlapping a guard stop included, divided by its verified successes; "undefined" (null with
     verified_n 0) when there is none, never 0 or infinite. Beside each cost: in scope, with a verdict, verified, never started,
     below the floor, thermally interrupted.
  A goal overlapping a guard stop counts by its verdict and carries the thermally interrupted flag.
Intervals bootstrap whole goals (B and seed from the config); rounds agree when the TESG rank of the row is the same in every round;
Kendall tau is the mean over round pairs of the model order within the suite.
The site is written only when --bench and --values are given and every cell and key matches within the tolerance; --draft writes
a local, unpublishable copy anyway (its manifest says draft: true and the release check refuses it).
"""
import argparse
import hashlib, datetime, glob, gzip, hashlib, json, math, pathlib, re, sys
import numpy as np
import pandas as pd
import yaml

ROOT = pathlib.Path(__file__).resolve().parent.parent


def log(m):
    print(m, flush=True)


def deep(v):
    """clean() applied through dicts and lists; NaN and infinity become null."""
    if isinstance(v, dict):
        return {k: deep(x) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [deep(x) for x in v]
    v = clean(v)
    return None if isinstance(v, float) and not math.isfinite(v) else v


def clean(v):
    if v is None:
        return None
    if isinstance(v, (bool, np.bool_)):
        return bool(v)
    if isinstance(v, (np.integer,)):
        return int(v)
    if isinstance(v, (float, np.floating)):
        return None if not math.isfinite(float(v)) else round(float(v), 6)
    return v


def truthy(x):
    if isinstance(x, str):
        return x.strip().lower() in ("1", "1.0", "true", "yes", "pass", "passed")
    return bool(x) if x is not None and not (isinstance(x, float) and math.isnan(x)) else False


def read_goals(paths, cfg):
    files = [p for g in paths for p in sorted(glob.glob(g))]
    if not files:
        sys.exit("no goal export found for --goals")
    df = pd.concat([pd.read_csv(f) for f in files], ignore_index=True)
    cm, out = cfg["columns"], pd.DataFrame()
    for k, col in cm.items():
        out[k] = df[col] if col in df.columns else None
    missing = [k for k, c in cm.items() if c not in df.columns]
    if cfg.get("energy_uj_column") in df.columns:
        out["energy_j"] = df[cfg["energy_uj_column"]] / 1e6
        missing = [m for m in missing if m != "energy_j"]
    if missing:
        log(f"  note: export has no column for {', '.join(missing)} (left empty)")
    for b in ("completed", "verified", "stop_breached", "guard_overlap"):
        out[b] = out[b].map(truthy)
    # an unreliable goal carries the reason text in its thermal cells: numbers become empty, the goal is left out of ranking
    out["reliable"] = out["reliable"].map(lambda x: True if x is None or (isinstance(x, float) and math.isnan(x)) else truthy(x)) if "reliable" in out else True
    for k in ("start", "peak", "rise", "rate", "t85", "t92", "teg", "tcg", "teg_runs", "tcg_runs", "swing", "fall", "rexp", "coverage",
              "prev_peak", "prev_len", "prev_pause", "t0", "t1", "seconds", "energy_j", "baseline_c", "loaded_idle_c", "size_b", "round", "session", "id"):
        if k in out:
            out[k] = pd.to_numeric(out[k], errors="coerce")
    out = out[out["id"].notna() & out["session"].notna()]
    # the store's model key (for example qwen30b_fp8), as the scope and count files write it: from the export when it
    # carries one, else the model column (older exports wrote the key there)
    out["model_token"] = (df.loc[out.index, "model_token"].astype(str) if "model_token" in df.columns else out["model"].astype(str))
    # display names for models
    for frag, (name, prec, size) in (cfg.get("models") or {}).items():
        m = out["model"].astype(str).str.contains(re.escape(frag), regex=True) & ~out["model"].astype(str).isin([n for n, *_ in cfg["models"].values()])
        out.loc[m, ["model", "precision", "size_b"]] = [name, prec, size]
        if "model_token" not in df.columns:
            out.loc[m, "model_token"] = frag             # the experiment token, as the scope and count files write it
    excl = cfg.get("excluded_goal_ranges") or []
    for lo, hi, why in excl:                             # e.g. the six task block: not rescored, never pooled
        k = out["id"].between(int(lo), int(hi))
        if k.any():
            log(f"  left out goals {lo} to {hi} ({int(k.sum())}): {why}")
            out = out[~k]
    out["suite"] = [f"{s} {w}" if s == "common" and isinstance(w, str) else (f"{s} agentic" if s == "extended" else s) for s, w in zip(out["suite"], out["wf"])]
    out = out.drop_duplicates("id").sort_values(["round", "session", "id"])
    log(f"  goals: {len(out)} from {len(files)} files")
    return out


def _norm(x):
    return str(x).strip().lower() if x is not None and not (isinstance(x, float) and math.isnan(x)) else ""


def read_scope(path):
    """{(task, workflow[, model]): row} of the scope file, campaign population only when the file has one; None without a file."""
    if not path:
        return None
    df = pd.read_csv(path)
    need = {"task_id", "workflow", "in_b"}
    if need - set(df.columns):
        sys.exit("scope file %s lacks columns %s" % (path, ", ".join(sorted(need - set(df.columns)))))
    if "population" in df.columns and (df.population.astype(str).str.lower() == "campaign").any():
        df = df[df.population.astype(str).str.lower() == "campaign"]
    if "model_complete" in df.columns:                   # counts file: complete models only (the others are excluded models)
        df = df[pd.to_numeric(df.model_complete, errors="coerce").fillna(0).astype(int) == 1]
    has_model = "model" in df.columns
    out = {}
    for _, r in df.iterrows():
        key = (_norm(r.task_id), _norm(r.workflow)) + ((_norm(r.model),) if has_model else ())
        out[key] = {k: (None if isinstance(v, float) and math.isnan(v) else v) for k, v in r.items()}
    log(f"  scope: {len(out)} task and workflow rows{' per model' if has_model else ''} from {path}")
    return {"rows": out, "per_model": has_model}


def read_interrupted(path):
    """Set of goal ids that overlap a guard stop; None without a file (flag unknown, never assumed false)."""
    if not path:
        return None
    df = pd.read_csv(path)
    col = "goal" if "goal" in df.columns else "goal_id" if "goal_id" in df.columns else None
    if col is None:
        sys.exit("interrupted list %s needs a goal or goal_id column" % path)
    ids = set(pd.to_numeric(df[col], errors="coerce").dropna().astype(int))
    log(f"  thermally interrupted: {len(ids)} goals from {path}")
    return ids


def apply_scope(g, scope, interrupted):
    """Adds in_b (bool), scope_case, unscoped (no row in the scope file) and interrupted (bool or None) to the goals."""
    g = g.copy()
    if scope is None:
        g["in_b"], g["scope_case"], g["unscoped"], g["scope_reason"] = True, None, False, None
    else:
        rows, pm = scope["rows"], scope["per_model"]
        keys = [(_norm(t), _norm(w)) + ((_norm(m),) if pm else ()) for t, w, m in zip(g.task, g.wf, g.model_token if "model_token" in g else g.model)]
        hit = [rows.get(k) for k in keys]
        g["unscoped"] = [h is None for h in hit]
        if all(h is None for h in hit) and len(keys):
            log(f"  scope join: no goal matched; goal keys like {keys[:2]}, scope keys like {list(rows)[:2]}")
        g["in_b"] = [bool(h is not None and truthy(h.get("in_b"))) for h in hit]
        g["scope_case"] = [None if h is None else h.get("case") for h in hit]
        g["scope_reason"] = [None if h is None else str(h.get("reason") or h.get("case_reason") or "") for h in hit]
    g["interrupted"] = None if interrupted is None else g.id.astype(int).isin(interrupted)
    return g


def scope_sum(scope, column, model_tokens, pairs):
    """A count column of the scope file summed over a row's (task, workflow) pairs and models; None without a per model
    scope file. With a verdict, never started and verified successes come from the scope file only, so the site and the
    paper use one implementation of the rule."""
    if scope is None or not scope["per_model"]:
        return None
    tot, seen = 0, False
    for (t, w, m), r in scope["rows"].items():
        if m in model_tokens and (t, w) in pairs:
            v = pd.to_numeric(r.get(column), errors="coerce")
            if not pd.isna(v):
                tot, seen = tot + int(v), True
    return tot if seen else None


def boot(gs, fn, B, seed):
    rng = np.random.default_rng(seed)
    n, vals = len(gs), []
    if n == 0:
        return None
    idx = rng.integers(0, n, size=(B, n))
    for row in idx:
        v = fn(gs.iloc[row])
        if v is not None and math.isfinite(v):
            vals.append(v)
    return [float(np.percentile(vals, 2.5)), float(np.percentile(vals, 97.5))] if vals else None


def _ratio(gs, k, denom):
    d = int(gs[denom].sum()) if denom != "submitted" else len(gs)
    if not d or gs[k].isna().any():
        return None
    return float(gs[k].sum()) / d


def per_round_median(gs, k, denom):
    """The paper's rule for every cost column: in each round, the total cost of every goal in scope divided by the
    denominator of that round (verified successes, submitted or completed goals); the reported value is the median of
    the rounds, from unrounded values. A round without its denominator, or with a goal lacking the value (no readings),
    has no cost, and then the median is undefined (a missing cost is never counted as zero, MIC-1)."""
    if "round" not in gs or gs["round"].isna().all():
        return _ratio(gs, k, denom)
    vals = [_ratio(x, k, denom) for _, x in gs.groupby("round")]
    if not vals or any(v is None for v in vals):
        return None
    return float(np.median(vals))


def per_success(gs, k):
    return per_round_median(gs, k, "verified")


def per_completed(gs, k):
    return per_round_median(gs, k, "completed")


def per_submitted(gs, k):
    return per_round_median(gs, k, "submitted")


def kendall(a, b):
    """Kendall tau-a between two rankings given as lists of the same items."""
    items = [x for x in a if x in b]
    n = len(items)
    if n < 2:
        return None
    pa, pb = {x: i for i, x in enumerate(a)}, {x: i for i, x in enumerate(b)}
    s = 0
    for i in range(n):
        for j in range(i + 1, n):
            x, y = items[i], items[j]
            s += np.sign(pa[x] - pa[y]) * np.sign(pb[x] - pb[y])
    return float(s) / (n * (n - 1) / 2)


def heat_cohort(x, cfg):
    """Goals of a heat only suite that the paper row reports: those whose scope reason contains heat_only_scope_reason
    (campaign_site.yaml). Without that setting, or without a match, every goal of the suite (logged)."""
    key = (cfg.get("heat_only_scope_reason") or "").lower()
    if key and "scope_reason" in x:
        y = x[x.scope_reason.fillna("").str.lower().str.contains(key, regex=False)]
        if len(y):
            return y
        log(f"  WARNING: no goal has a scope reason containing {key!r}; the heat only row uses every goal of its suite")
    return x


def leaderboard(g, cfg, hours=None, scope=None):
    """Rows by the rule of Dec 29 (see the module docstring); returns (rows, excluded models, counts left out)."""
    B, seed, floor = cfg["bootstrap"]["B"], cfg["bootstrap"]["seed"], cfg.get("coverage_floor", 0.9)
    excl_models = cfg.get("excluded_models") or {}
    g = g[g.population.fillna("campaign") == "campaign"] if "population" in g else g
    if "in_b" not in g:
        g = apply_scope(g, None, None)
    ran = g[g.reliable & (~g.model.isin(excl_models))]                 # A: every goal that ran (numbers present)
    below = ran.coverage.fillna(1) < floor
    left_out = {"unreliable": int((~g.reliable).sum()), "out_of_scope": int((~ran.in_b & ~ran.unscoped).sum()),
                "unscoped": int(ran.unscoped.sum()), "below_floor": int(below.sum()),
                "scope_file": scope is not None, "interrupted_list": bool("interrupted" in ran and ran.interrupted.notna().any())}
    if left_out["unscoped"]:
        log(f"  WARNING: {left_out['unscoped']} goals have no row in the scope file; they count for heat, not for cost per success")
    rows, rank = [], {}
    inb = ran[ran.in_b]
    for (suite, rnd), x in inb.groupby(["suite", "round"]):
        t = [(f"{m}|{p}", per_success(y, "teg")) for (m, p), y in x.groupby(["model", "precision"])]
        rank[(suite, rnd)] = [k for k, v in sorted(t, key=lambda z: (z[1] is None, z[1] if z[1] is not None else 0))]
    for (m, p, suite), ga in ran.groupby(["model", "precision", "suite"]):
        gb = ga[ga.in_b]                                              # B: cost per success
        gf = ga[ga.coverage.fillna(1) >= floor]                       # A, exposure and cycling summaries
        k = f"{m}|{p}"
        rounds = sorted(gb["round"].dropna().unique())
        pos = [rank[(suite, r)].index(k) for r in rounds if k in rank.get((suite, r), [])]
        taus = [kendall(rank[(suite, a)], rank[(suite, b)]) for i, a in enumerate(rounds) for b in rounds[i + 1:]]
        taus = [t for t in taus if t is not None]
        pk = ga.peak.dropna()
        tokens = {_norm(x) for x in (ga.model_token if "model_token" in ga else ga.model)}
        pairs = {(_norm(t), _norm(w)) for t, w in zip(gb.task, gb.wf)}
        row = {"model": m, "precision": p, "size_b": clean(ga.size_b.iloc[0]), "engine": ga.engine.iloc[0], "suite": suite, "wf": ga.wf.iloc[0],
               "goals_run": int(len(ga)), "in_scope_n": int(len(gb)), "verified_n": int(gb.verified.sum()), "completed_n": int(gb.completed.sum()),
               "with_verdict_n": (scope_sum(scope, "with_verdict", tokens, pairs) if scope_sum(scope, "with_verdict", tokens, pairs) is not None
                                  else (int(gb.resolved_verdict.notna().sum()) if "resolved_verdict" in gb and gb.resolved_verdict.notna().any() else None)),
               "never_started_n": scope_sum(scope, "never_started", tokens, pairs),
               "scope_verified_n": scope_sum(scope, "verified_successes", tokens, pairs),
               "below_floor_n": int((ga.coverage.fillna(1) < floor).sum()),
               "interrupted_n": int(ga.interrupted.sum()) if "interrupted" in ga and ga.interrupted.notna().any() else None,
               "stop_reached_n": int(ga.guard_overlap.sum()),
               "missing_readings_n": int(gb.teg.isna().sum()),    # in scope goals without readings: costs incomplete
               "success_rate": float(gb.verified.mean()) if len(gb) else None, "completion_rate": float(gb.completed.mean()) if len(gb) else None,
               "epsg_j": per_success(gb, "energy_j"), "tesg": per_success(gb, "teg"), "tcsg": per_success(gb, "tcg"),
               "epcg_j": per_completed(gb, "energy_j"), "tecg": per_completed(gb, "teg"), "tccg": per_completed(gb, "tcg"),
               "tesg_runs": per_success(gb, "teg_runs") if gb.teg_runs.notna().all() and len(gb) else None,
               "tcsg_runs": per_success(gb, "tcg_runs") if gb.tcg_runs.notna().all() and len(gb) else None,
               "teg_per_goal_a": float(gf.teg.mean()) if gf.teg.notna().any() else None,
               "tcg_per_goal_a": float(gf.tcg.mean()) if gf.tcg.notna().any() else None, "a_floor_left_out": int(len(ga) - len(gf)),
               "peak_p50": float(pk.median()) if len(pk) else None, "peak_p95": float(np.percentile(pk, 95)) if len(pk) else None,
               "above85_s": float(ga.t85.sum()), "start_p50": float(ga.start.median()),
               "verified_per_h": (int(gb.verified.sum()) / (sum((hours or {}).get(int(s), 0) for s in ga.session.unique()) / 3600.0))
                                 if hours and sum((hours or {}).get(int(s), 0) for s in ga.session.unique()) > 0 else None,
               "rounds_agree": len(pos) == len(rounds) and len(set(pos)) == 1, "kendall_tau": float(np.mean(taus)) if taus else None,
               "baseline_c": clean(ga.baseline_c.dropna().iloc[0]) if ga.baseline_c.notna().any() else None,
               "loaded_idle_c": clean(ga.loaded_idle_c.median()) if "loaded_idle_c" in ga and ga.loaded_idle_c.notna().any() else None, "boundary": "goal windows",
               "ci": {"tesg": boot(gb, lambda x: per_success(x, "teg"), B, seed), "tcsg": boot(gb, lambda x: per_success(x, "tcg"), B, seed),
                      "epsg_j": boot(gb, lambda x: per_success(x, "energy_j"), B, seed),
                      "success_rate": boot(gb, lambda x: float(x.verified.mean()), B, seed)}}
        row["epg_j"] = per_submitted(gb, "energy_j") if len(gb) else None       # energy per submitted goal, median of rounds
        if suite in (cfg.get("heat_only") or {}):
            # reported for heat only: no success, no cost per success, no ranking; heat over the paper's task cohort
            h = heat_cohort(ga, cfg); hp = h.peak.dropna()
            row.update({"heat_only": True, "heat_goals_n": int(len(h)), "epg_j": per_submitted(h, "energy_j"),
                        "peak_p50": float(hp.median()) if len(hp) else None, "peak_p95": float(np.percentile(hp, 95)) if len(hp) else None,
                        "above85_s": float(h.t85.sum()), "start_p50": float(h.start.median()) if h.start.notna().any() else None,
                        # exposure and cycling of the same goals (the heat analysis), mean per goal over those with readings
                        "heat_teg_per_goal": float(h.teg.mean()) if h.teg.notna().any() else None,
                        "heat_tcg_per_goal": float(h.tcg.mean()) if h.tcg.notna().any() else None,
                        "heat_readings_n": int(h.teg.notna().sum())})
            for k2 in ("verified_n", "completed_n", "with_verdict_n", "scope_verified_n", "success_rate", "completion_rate", "epsg_j", "tesg", "tcsg",
                       "epcg_j", "tecg", "tccg", "tesg_runs", "tcsg_runs", "verified_per_h", "rounds_agree", "kendall_tau"):
                row[k2] = None
            row["ci"] = {}
        rows.append({k2: (clean(v) if not isinstance(v, dict) else v) for k2, v in row.items()})
    excluded = []
    for name, e in excl_models.items():
        x = g[g.model == name]
        if len(x) or e:
            excluded.append({"model": name, "precision": x.precision.iloc[0] if len(x) else "", "suite": ", ".join(sorted(x.suite.unique())) if len(x) else "common",
                             "goals_run": int(len(x)), "of": e.get("of"), "reason": e["reason"]})
    diff = [(r["model"], r["suite"], r["verified_n"], r["scope_verified_n"]) for r in rows
            if r.get("scope_verified_n") is not None and r["scope_verified_n"] != r["verified_n"]]
    left_out["verified_mismatch"] = len(diff)
    for d in diff:
        log(f"  WARNING: verified successes differ from the scope file for {d[0]} {d[1]}: goals {d[2]}, scope {d[3]}")
    if diff and cfg.get("strict_counts"):
        # gate G4: the public verified count of every row must equal the frozen counts file, or nothing is written
        raise SystemExit("G4 failed: verified successes differ from the scope file in %d rows; no site data written" % len(diff))
    log(f"  leaderboard: {len(rows)} rows, {len(excluded)} excluded models; counts {left_out}")
    return rows, excluded, left_out


def parity(rows, bench_path, values, cfg):
    tol = float(cfg.get("parity_tolerance", 1e-9))
    res = {"tolerance": tol, "date": datetime.date.today().isoformat(), "cells_checked": 0, "keys_checked": 0, "fails": []}
    if bench_path:
        b = pd.read_csv(bench_path)
        for r in rows:
            m = b[(b.model == r["model"]) & (b.precision == r["precision"]) & (b.suite == r["suite"])]
            if len(m) != 1:
                res["fails"].append(f"benchmark row missing: {r['model']} {r['precision']} {r['suite']}")
                continue
            for k, col in cfg["parity_columns"].items():
                a, c = r.get(k), m.iloc[0].get(col)
                res["cells_checked"] += 1
                if a is None or c is None or (isinstance(c, float) and math.isnan(c)) or abs(float(a) - float(c)) > tol * max(1.0, abs(float(c))):
                    res["fails"].append(f"{r['model']} {r['precision']} {r['suite']} {k}: site {a} pipeline {c}")
    for k in cfg.get("parity_keys", []):
        res["keys_checked"] += 1
        if k not in values:
            res["fails"].append(f"key missing in values.tex: {k}")
    res["pass"] = bool(bench_path) and bool(values) and not res["fails"]
    return res


def parity_paper(g, bench_path, cfg):
    """Gate G4 against the paper's benchmark table: every cell of the table recomputed from the released goals.
    The table groups by model label and suite family (workflows pooled); counts, rates and temperatures cover all
    rounds together, every cost is the median of the per round costs; its values are printed rounded, so a cell
    matches when the site value rounded to the printed decimals equals the printed value. A blank cell (no successful
    goal) must be undefined on the site too."""
    pb = cfg.get("parity_bench") or {}
    labels, fams = pb.get("labels", {}), pb.get("suites", {})
    res = {"cells_checked": 0, "rows_checked": 0, "fails": []}
    b = pd.read_csv(bench_path, dtype=str, keep_default_na=False)
    excl = cfg.get("excluded_models") or {}
    x0 = g[g.population.fillna("campaign") == "campaign"] if "population" in g else g
    x0 = x0[x0.reliable & (~x0.model.isin(excl)) & x0.in_b].copy()
    x0["label"] = [labels.get(f"{m}|{p}") for m, p in zip(x0.model, x0.precision)]
    x0["family"] = [fams.get(str(s).split()[0]) for s in x0.suite]
    if x0.label.isna().any():
        res["fails"].append("no paper label for " + ", ".join(sorted({f"{m}|{p}" for m, p, l in zip(x0.model, x0.precision, x0.label) if l is None})))
    wv = x0.with_verdict.map(truthy) if "with_verdict" in x0 else pd.Series(False, index=x0.index)
    x0["_wv"] = wv.astype(bool)

    def cells(x):
        n, v, c = len(x), int(x.verified.sum()), int(x.completed.sum())        # counts over all rounds together
        return {"submitted": n, "with_verdict": int(x._wv.sum()), "verified": v, "rate_pct": 100 * v / n if n else None,
                "epsg_j": per_success(x, "energy_j"), "tesg_eqs": per_success(x, "teg"), "tcsg_eqcyc": per_success(x, "tcg"),
                "peak_med_c": x.peak.median(), "peak_p95_c": x.peak.quantile(.95), "time_ge85_s": x.t85.median(),
                "goals_ge85_pct": 100 * (x.peak >= 85).mean() if n else None, "completed": c,
                "epg_j": per_submitted(x, "energy_j"), "teg_sub_eqs": per_submitted(x, "teg"), "tcg_sub_eqcyc": per_submitted(x, "tcg"),
                "epcg_j": per_completed(x, "energy_j"), "teg_comp_eqs": per_completed(x, "teg"), "tcg_comp_eqcyc": per_completed(x, "tcg")}
    # rows the paper reports for heat only (verdict blank): compared on the goals of their task cohort, in scope or not
    xa = g[g.population.fillna("campaign") == "campaign"] if "population" in g else g
    xa = xa[xa.reliable & (~xa.model.isin(excl))].copy()
    xa["label"] = [labels.get(f"{m}|{p}") for m, p in zip(xa.model, xa.precision)]
    xa["family"] = [fams.get(str(s).split()[0]) for s in xa.suite]
    VERDICT = ("with_verdict", "verified", "rate_pct", "completed", "epsg_j", "tesg_eqs", "tcsg_eqcyc", "epcg_j", "teg_comp_eqs", "tcg_comp_eqcyc")
    seen = set()
    for _, row in b.iterrows():
        key = (row["model_label"], row["suite_label"])
        heat_only = str(row.get("with_verdict", "")).strip() == ""
        if heat_only:
            xh = heat_cohort(xa[(xa.label == key[0]) & (xa.family == key[1])], cfg)
            if not len(xh):
                res["fails"].append(f"paper row {key} (heat only) has no goals on the site"); continue
            seen.add(key); res["rows_checked"] += 1
            xh = xh.copy(); xh["_wv"] = False
            mine = cells(xh)
            mine.update({k: None for k in VERDICT})
            for col, txt in row.items():
                if col in ("model_label", "suite_label") or col not in mine:
                    continue
                res["cells_checked"] += 1
                v = mine[col]
                if txt.strip() == "":
                    if v is not None and not (isinstance(v, float) and math.isnan(v)):
                        res["fails"].append(f"{key[0]} {key[1]} {col}: paper blank, site {v}")
                    continue
                d = len(txt.split(".")[1]) if "." in txt else 0
                if v is None or (isinstance(v, float) and math.isnan(v)) or (f"{float(v):.{d}f}" != txt.strip() and round(float(v), d) != round(float(txt), d)):
                    res["fails"].append(f"{key[0]} {key[1]} {col} (heat only): paper {txt}, site {v}")
            continue
        x = x0[(x0.label == key[0]) & (x0.family == key[1])]
        if not len(x):
            res["fails"].append(f"paper row {key} has no goals on the site"); continue
        seen.add(key); res["rows_checked"] += 1
        mine = cells(x)
        for col, txt in row.items():
            if col in ("model_label", "suite_label"):
                continue
            if col not in mine:
                res["fails"].append(f"paper column {col} not recomputed by the site"); continue
            res["cells_checked"] += 1
            v = mine[col]
            if txt.strip() == "":
                if v is not None and not (isinstance(v, float) and math.isnan(v)):
                    res["fails"].append(f"{key[0]} {key[1]} {col}: paper blank, site {v}")
                continue
            d = len(txt.split(".")[1]) if "." in txt else 0
            if v is None or (isinstance(v, float) and math.isnan(v)) or (f"{float(v):.{d}f}" != txt.strip() and round(float(v), d) != round(float(txt), d)):
                res["fails"].append(f"{key[0]} {key[1]} {col}: paper {txt}, site {v}")
    for key in sorted({(l, f) for l, f in zip(x0.label, x0.family)} - seen):
        res["fails"].append(f"site group {key} is not in the paper table")
    return res


def landscape_shape(g, rdir, bins=360, tol=0.05):
    """The thermal landscape (preview route site/landscape/): one row per campaign session with a released replay, the
    hottest 1 s cell in each of `bins` equal time bins (bin j spans cells [j*tmax/bins, (j+1)*tmax/bins) of a shared elapsed
    axis from 0). Parity, written into the file and enforced here: every row's largest bin equals its replay maximum
    exactly; rows match the released sessions; every goal's published peak is compared with the replay inside its window."""
    if not rdir:
        return None
    x0 = g[g.population.fillna("campaign") == "campaign"] if "population" in g else g
    meta, traces, expo = {}, {}, {}
    for sid, x in x0.groupby("session"):
        rp = rdir / f"s{int(sid)}.json.gz"
        if rp.exists():
            with gzip.open(rp, "rt") as fh:
                rj = json.load(fh)
            traces[int(sid)], expo[int(sid)] = rj["temp_c"], rj.get("exposure_cum") or []
            meta[int(sid)] = x
    if not traces:
        return None
    tmax = max(len(t) for t in traces.values())
    order = sorted(meta, key=lambda s: (meta[s].model.iloc[0], str(meta[s].precision.iloc[0]), str(meta[s].wf.iloc[0]), s))
    rows, bad_max, gp_n, gp_ok, gp_worst = [], [], 0, 0, []
    for sid in order:
        T, x = traces[sid], meta[sid]
        col, rate, E = [], [], expo[sid]
        for j in range(bins):
            a, b = int(j * tmax / bins), max(int((j + 1) * tmax / bins), int(j * tmax / bins) + 1)
            seg = [v for v in T[a:min(b, len(T))] if v is not None and math.isfinite(v)]
            col.append(max(seg) if seg else None)
            # exposure accrued per second inside the bin, from the replay's cumulative exposure (display threads)
            e0 = E[a] if a < len(E) else None
            e1 = E[min(b, len(E)) - 1] if a < len(E) else None
            rate.append(round(max(0.0, e1 - e0) / max(1, min(b, len(E)) - a), 4) if e0 is not None and e1 is not None else None)
        fin = [v for v in T if v is not None and math.isfinite(v)]
        if fin and max(v for v in col if v is not None) != max(fin):
            bad_max.append(sid)
        for r in x.itertuples():
            t0, t1, pk = getattr(r, "t0", None), getattr(r, "t1", None), getattr(r, "peak", None)
            if t0 is None or t1 is None or pk is None or not all(map(math.isfinite, (t0, t1, pk))):
                continue
            w = [v for v in T[int(math.floor(t0)):int(math.ceil(t1)) + 1] if v is not None and math.isfinite(v)]
            if not w:
                continue
            gp_n += 1
            d = abs(max(w) - pk)
            if d <= tol:
                gp_ok += 1
            else:
                gp_worst.append((round(d, 2), int(r.id)))
        wf = str(x.wf.iloc[0]).replace("linear", "single call")
        rows.append({"s": sid, "label": f"session {sid} \u00b7 {x.model.iloc[0]} {x.precision.iloc[0]} \u00b7 {wf}",
                     "cfg": f"{x.model.iloc[0]} {x.precision.iloc[0]}", "wf": wf, "T": [None if v is None else round(v, 2) for v in col], "R": rate})
    missing = sorted(int(s) for s in x0.session.unique() if int(s) not in traces)
    if bad_max:
        raise SystemExit("landscape parity failed: largest bin differs from the replay maximum in sessions %s; no site data written" % bad_max)
    checks = {"rows": len(rows), "sessions_without_replay": missing, "max_bin_equals_replay_max": True,
              "goal_peaks_checked": gp_n, "goal_peaks_matching": gp_ok, "goal_peak_tolerance_c": tol,
              "goal_peaks_worst": sorted(gp_worst, reverse=True)[:10]}
    log(f"  landscape: {len(rows)} sessions, {bins} bins over {tmax} s; largest bin equals replay maximum in every row; "
        f"goal peaks within {tol} C of the replay: {gp_ok} of {gp_n}" + (f"; sessions without replay: {missing}" if missing else ""))
    return {"C": bins, "tmax": tmax, "bin": "hottest 1 s cell in [j*tmax/C, (j+1)*tmax/C)", "rows": rows, "checks": checks}


def read_values(path):
    if not path:
        return {}
    tex = pathlib.Path(path).read_text()
    return {k: v.replace("$-$", "-").strip() for k, v in re.findall(r"\\setval\{([A-Za-z]+)\}\{([^}]*)\}", tex)}


def public_values(values):
    """Paper keys safe to publish: any key whose name or value matches a forbidden term (the release check's own list:
    paths, tool and product names, private terms) is left out of the site and named in the log, never published."""
    sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
    import check_release
    pats = check_release.terms()[0]
    bad = sorted(k for k, v in values.items() if any(p.search(k) or p.search(str(v)) for p in pats) or check_release.hashed_hit(f"{k} {v}"))
    if bad:
        log(f"  keys left out of the site (forbidden terms in name or value): {', '.join(bad)}")
    # only keys a page reads are published (their names appear in the site's code); internal notes never leave
    site = pathlib.Path(__file__).resolve().parents[1] / "site"
    code = " ".join(p.read_text(errors="ignore") for p in [*site.glob("assets/js/*.js"), site / "index.html"] if p.exists() and p.name != "terrain.js")
    used = {k for k in values if k not in bad and re.search(r"\b" + re.escape(k) + r"\b", code)}
    log(f"  keys published: {len(used)} of {len(values)} (only the keys the pages read)")
    return {k: clean_tex(values[k]) for k in sorted(used)}


def clean_tex(v):
    """Paper values as readers see them: thin spaces, escaped percent signs and math dollars removed (1\\,000 -> 1,000)."""
    v = str(v)
    v = re.sub(r"(?<=\d)\\,(?=\d)", ",", v)
    v = v.replace("\\,", " ").replace("\\%", "%").replace("~", " ").replace("$", "").replace("\\times", "×").replace("--", " to ")
    return v.strip()


def ramp_shape(path):
    """{baseline_c, a:{temp_c[], cycles[{t_open,t_close,range_c,half}]}, b:{...}, exposure_eq_s, weighted:{a,b}} at 1 s."""
    return json.loads(pathlib.Path(path).read_text()) if path else None


def bounds_shape(path):
    """{schedules:[{name,pause_s,temp_c[],goal_windows[[t0,t1]],cycles[],completed,verified,teg_goal_sum,teg_session,tcg_goal_sum,tcg_session}],
    shortfall_pct, allocation:[{goal_id,own,allocated}], residual, session_total,
    pairs:[{label, metric ('exposure' or 'cycling'), preferred_model_execution, preferred_schedule}]  (the paired comparisons)}."""
    return json.loads(pathlib.Path(path).read_text()) if path else None


def levels_shape(folder, sessions):
    """Per session JSON for the six level instrument from the export_calls.py tables (columns kept, rows as arrays)."""
    import csv as _csv
    folder = pathlib.Path(folder)
    per, counts = {}, {}
    for name in ("attempts", "agent_phases", "model_calls", "inference_phases"):
        p = folder / f"{name}.csv"
        if not p.exists():
            continue
        with open(p) as fh:
            rd = _csv.DictReader(fh)
            cols = [c for c in rd.fieldnames if c != "session"]
            n = 0
            for r in rd:
                sid = int(r["session"])
                if sid not in sessions:
                    continue
                d = per.setdefault(sid, {})
                t = d.setdefault(name, {"keys": cols, "rows": []})
                t["rows"].append([clean(_num_or_text(r[c])) for c in cols])
                n += 1
            counts[name] = n
    return {"sessions": per, "counts": counts}


def _num_or_text(v):
    if v is None or v == "":
        return None
    try:
        f = float(v)
        return int(f) if f.is_integer() and "." not in v else f
    except ValueError:
        return v


def gate_results(baselines_observed, par, files, a):
    acc, land = files.get("accounts.json"), files.get("landscape.json")
    lv = {k: v for k, v in files.items() if k.startswith("levels/")}
    G = [
        {"id": "G3", "name": "Baselines", "what": "every exported baseline is one configured for its machine and firmware state",
         "pass": True, "detail": "observed " + ", ".join(f"{b} C" for b in baselines_observed)},
        {"id": "G4", "name": "Paper table parity", "what": "every cell of the paper's benchmark table recomputed from the released goal records at its printed precision",
         "pass": bool(par.get("pass")), "detail": f"{par.get('cells_checked', 0)} cells, {par.get('keys_checked', 0)} values, {len(par.get('fails') or [])} differences"},
        {"id": "A1", "name": "Session accounts", "what": "HeatSpan reproduces every released goal exposure and cycling value; allocation plus residual equals each session total",
         "pass": bool(acc) and not acc.get("issues") and all(r.get("laws_hold") for r in acc.get("rows", [])),
         "detail": f"{acc.get('values_checked', 0)} values in {acc.get('sessions', 0)} sessions, HeatSpan {acc.get('heatspan_version')}" if acc else "not built"},
        {"id": "L1", "name": "Landscape parity", "what": "the largest bin of every ridge equals the replay maximum; goal peaks match the replay",
         "pass": bool(land) and bool(land["checks"]["max_bin_equals_replay_max"]),
         "detail": (f"{land['checks']['rows']} sessions; goal peaks within {land['checks']['goal_peak_tolerance_c']} C: {land['checks']['goal_peaks_matching']} of {land['checks']['goal_peaks_checked']}" if land else "not built")},
        {"id": "V1", "name": "Observation levels", "what": "attempts, agent phases, model calls and inference phases exported for the released goals",
         "pass": bool(lv), "detail": f"{len(lv)} session files" if lv else "not in this build", "optional": True},
    ]
    return G


def check_baselines(g, cfg):
    """Distinct baselines in the exported goals; stop if one is not among the configured machine baselines."""
    obs = sorted({round(float(x), 2) for x in g["baseline_c"].dropna()}) if "baseline_c" in g else []
    known = {round(float(v), 2) for m in (cfg.get("machines") or []) for v in (m.get("baselines_c") or {}).values()}
    stray = [b for b in obs if b not in known]
    if stray:
        raise SystemExit("G3 failed: exported baselines %s are not configured (%s); no site data written" % (stray, sorted(known)))
    return obs


def file_sha(path):
    """sha256 of an input file, recorded by its file name only (never a path)."""
    p = pathlib.Path(path)
    return {p.name: hashlib.sha256(p.read_bytes()).hexdigest()} if path and p.exists() else {}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--goals", nargs="+", required=True)
    ap.add_argument("--replays")
    ap.add_argument("--values")
    ap.add_argument("--bench")
    ap.add_argument("--ramp")
    ap.add_argument("--boundaries")
    ap.add_argument("--levels", help="folder written by export_calls.py (attempts, agent phases, model calls, inference phases)")
    ap.add_argument("--scope", help="the analysis window's scope file (cost per success: which task and workflow count)")
    ap.add_argument("--interrupted", help="goals overlapping a guard stop (thermally interrupted flag)")
    ap.add_argument("--config", default=str(ROOT / "scripts/campaign_site.yaml"))
    ap.add_argument("--draft", action="store_true", help="write the site data even when parity fails (local only; never released)")
    ap.add_argument("--out", default=str(ROOT / "site/data/campaign"))
    a = ap.parse_args()
    cfg = yaml.safe_load(open(a.config))
    out = pathlib.Path(a.out)
    (out / "replay").mkdir(parents=True, exist_ok=True)
    g = read_goals(a.goals, cfg)
    scope = read_scope(a.scope)
    baselines_observed = check_baselines(g, cfg)          # gate G3: every exported baseline is a configured one
    g = apply_scope(g, scope, read_interrupted(a.interrupted))
    values = read_values(a.values)
    rdir0 = pathlib.Path(a.replays) if a.replays else None
    hours = {}
    if rdir0:
        for rp in rdir0.glob("s*.json.gz"):
            with gzip.open(rp, "rt") as fh:
                hours[int(rp.name[1:].split(".")[0])] = len(json.load(fh)["temp_c"])     # seconds on the 1 s grid
    rows, excluded, left_out = leaderboard(g, cfg, hours, scope)
    par = parity(rows, None, values, cfg)                  # paper keys present
    if a.bench:
        pp = parity_paper(g, a.bench, cfg)                   # gate G4: every cell of the paper's benchmark table
        par["fails"] = pp["fails"] + par["fails"]
        par["cells_checked"], par["rows_checked"] = pp["cells_checked"], pp["rows_checked"]
        log(f"  benchmark table: {pp['rows_checked']} rows, {pp['cells_checked']} cells checked against {a.bench}")
    par["pass"] = bool(a.bench) and bool(values) and not par["fails"]
    prov = not par["pass"] or scope is None
    log(f"  parity: {'passed' if par['pass'] else 'NOT passed'}; {len(par['fails'])} issues")
    if prov and not a.draft:
        for x in par["fails"][:60]:
            log(f"    {x}")
        sys.exit("parity or scope not passed: nothing written (use --draft for a local copy that can never be released)")

    keys = [k for k in cfg["columns"]] + (["energy_j"] if "energy_j" not in cfg["columns"] else [])
    keys = list(dict.fromkeys(keys + [k for k in ("in_b", "interrupted") if k in g.columns] + ["page"]))   # scope and guard flags per goal
    gp, sp = cfg.get("goal_page", "thermal/gb10/s{session}/goal_{id}.html"), cfg.get("session_page", "thermal/gb10/s{session}/index.html")
    g["page"] = g.apply(lambda r: gp.format(session=int(r.session), id=int(r.id)), axis=1)
    files = {"goals.json": {"keys": keys, "goals": [[clean(r.get(k)) for k in keys] for r in g.to_dict("records")]}}

    # sessions: from the replays (totals by boundary) and the goal rows
    sess, temps = [], []
    rdir = pathlib.Path(a.replays) if a.replays else None
    for sid, x in g.groupby("session"):
        sid = int(sid)
        s = {"session": sid, "round": clean(x["round"].iloc[0]), "model": x.model.iloc[0], "precision": x.precision.iloc[0], "suite": x.suite.iloc[0],
             "wf": x.wf.iloc[0], "goals": int(len(x)), "verified": int(x.verified.sum()), "start": clean(x.start.iloc[0]), "peak": clean(x.peak.max()),
             "teg_goal_sum": clean(x.teg.sum()), "tcg_goal_sum": clean(x.tcg.sum()), "page": sp.format(session=sid)}
        rp = rdir / f"s{sid}.json.gz" if rdir else None
        if rp and rp.exists():
            with gzip.open(rp, "rt") as fh:
                r = json.load(fh)
            s["teg_session"] = r.get("teg_session") if r.get("teg_session") is not None else (r["exposure_cum"][-1] if r.get("exposure_cum") else None)
            s["tcg_session"] = r.get("tcg_session")
            s["seconds"] = len(r["temp_c"])
            s["guard_stops"] = sum(e["kind"] == "guard_stop" for e in r["events"])
            # copy the replay as is (it is already public shaped: no names, no paths)
            (out / "replay" / rp.name).write_bytes(rp.read_bytes())
            temps += [v for v in r["temp_c"][::max(1, len(r["temp_c"]) // 60)] if v is not None]
        sess.append(s)
    files["sessions.json"] = sess
    files["leaderboard.json"] = {"rows": rows, "excluded": excluded, "left_out": left_out, "draft": prov,
                                 "heat_only": {str(k): " ".join(str(v).split()) for k, v in (cfg.get("heat_only") or {}).items()}}
    files["keys.json"] = public_values(values)
    # the published suites: for each suite and workflow, the task list a submission must cover, and its fingerprint
    # (the strict validator refuses unknown tasks, missing tasks and an unknown suite)
    camp = g[g.population.fillna("campaign") == "campaign"] if "population" in g else g
    suites = {}
    for su, x in camp.groupby("suite"):
        tasks = sorted(set(map(str, x.task)))
        suites[str(su)] = {"workflow": str(x.wf.iloc[0]), "tasks": tasks,
                           "fingerprint": hashlib.sha256("\n".join(tasks).encode()).hexdigest()[:16]}
    files["suites.json"] = suites
    files["parity.json"] = par
    figs = dict(cfg.get("figures") or {})
    files["figures.json"] = figs
    rng = np.random.default_rng(42)
    files["particles.json"] = [round(float(v), 1) for v in rng.choice(temps, size=min(1500, len(temps)), replace=False)] if temps else []
    # goal and session accounts by HeatSpan from the replays (Boundaries page, replay boundary switch, cycle inspection)
    if rdir:
        sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
        import build_accounts
        obs_b = baselines_observed[0] if len(baselines_observed) == 1 else None
        rows_a = [{k: clean(r.get(k)) for k in ("id", "session", "t0", "t1", "verified", "teg", "tcg", "baseline_c")} for r in g.to_dict("records")]
        bl = {int(r["session"]): r["baseline_c"] for r in rows_a if r.get("baseline_c") is not None}
        if not bl and obs_b is None:
            sys.exit("accounts: no per goal baseline and not exactly one observed baseline; nothing written")
        acc, acc_issues = build_accounts.build(rdir, rows_a, lambda s: bl.get(s, obs_b), log)
        if acc_issues and not a.draft:
            for x in acc_issues[:30]:
                log(f"    {x}")
            sys.exit("accounts: HeatSpan does not reproduce the released goal values; nothing written")
        files["accounts.json"] = acc
    # observation levels 3 to 6 per session (six level instrument), and the same tables as released CSV
    if a.levels:
        lv = levels_shape(a.levels, {int(x) for x in g["session"].unique()})
        for sid, obj in lv["sessions"].items():
            files[f"levels/s{sid}.json"] = obj
        for name in ("attempts.csv", "agent_phases.csv", "model_calls.csv", "inference_phases.csv", "levels_meta.json"):
            src = pathlib.Path(a.levels) / name
            if src.exists():
                (out / "levels").mkdir(parents=True, exist_ok=True)
                (out / "levels" / name).write_bytes(src.read_bytes())
        log(f"  levels: {lv['counts']}")
    land = landscape_shape(g, rdir)
    if land is not None:
        files["landscape.json"] = land
    for name, obj in (("ramp.json", ramp_shape(a.ramp)), ("boundaries.json", bounds_shape(a.boundaries))):
        if obj is not None:
            files[name] = obj
    files["readings.json"] = dict(cfg.get("readings") or {}, machines=cfg.get("machines") or [])
    files["trust.json"] = cfg.get("trust") or {}
    files["analysis.json"] = cfg.get("analysis") or {}
    files["links.json"] = cfg.get("links") or {}
    files["callouts.json"] = cfg.get("callouts") or {}
    if cfg.get("film"):
        files["film.json"] = cfg["film"]
    for k, v in files.items():
        # every value through clean(): a NaN anywhere would make the whole file invalid JSON for the browser; allow_nan=False fails loudly
        (out / k).parent.mkdir(parents=True, exist_ok=True)
        (out / k).write_text(json.dumps(deep(v), separators=(",", ":"), default=clean, allow_nan=False))
    sha = {str(p.relative_to(out)): hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(out.rglob("*")) if p.is_file() and p.name != "manifest.json"}
    man = {"dataset": cfg["dataset"], "store_label": cfg.get("store_label"), "release": cfg.get("release"), "draft": prov,
           "export_date": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M UTC"), "freeze_commit": cfg.get("freeze_commit"), "platform_release": cfg.get("platform_release"),
           "freeze_inputs": {**file_sha(a.scope), **file_sha(a.interrupted)}, "baselines_observed_c": baselines_observed,
           "heatspan_version": None, "heatspan_param_hash": None,
           "baselines_c": {(m["name"] + (" " + st if st else "")): v for m in (cfg.get("machines") or []) for st, v in (m.get("baselines_c") or {}).items()},
           # gate results, written by the build itself (the site shows them; check_release refuses a release with a failed gate)
           "gates": gate_results(baselines_observed, par, files, a),
           "files": sha}
    stamp = pathlib.Path(a.replays) / "stamp.json" if a.replays else None
    if stamp and stamp.exists():
        man.update({k: v for k, v in json.loads(stamp.read_text()).items() if k in ("heatspan_version", "heatspan_param_hash", "baselines_c", "recovery_s")})
    (out / "manifest.json").write_text(json.dumps(deep(man), indent=1, allow_nan=False))
    size = sum(p.stat().st_size for p in out.rglob("*") if p.is_file())
    log(f"  wrote {len(sha) + 1} files, {size / 1e6:.1f} MB to {out}")
    return 1 if (par["fails"] and a.bench) else 0


if __name__ == "__main__":
    sys.exit(main())
