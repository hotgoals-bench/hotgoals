#!/usr/bin/env python3
"""Build site/data/campaign/ from the measurement platform's exports. Reads files only; never a store.

Inputs
  --goals CSV [CSV ...]   per goal export of the platform (one row per goal), columns mapped in campaign_site.yaml
  --replays DIR           s<session>.json.gz written by scripts/export_replays.py (trace, power, events, exposure, cycles)
  --values values.tex     the paper's generated keys (\\setval{name}{value}); optional until the analysis is final
  --bench CSV             the pipeline's benchmark table, one row per model and suite; optional, enables parity
  --ramp JSON, --boundaries JSON   figure data in the site shape (see the docstrings of ramp_shape and bounds_shape)
  --config scripts/campaign_site.yaml
  --out site/data/campaign

Leaderboard rules (SPEC section 5, analysis spec section 5): units are goals; rows are model, precision and suite; goals under the
coverage floor or overlapping a guard stop are left out and counted; per success values divide the total over all kept goals by the
verified goals; intervals bootstrap whole goals (B and seed from the config); rounds agree when the TESG rank of the row is the same in
every round; Kendall tau is the mean over round pairs of the model order within the suite.
The leaderboard is provisional until --bench and --values are given and every cell and key matches within the tolerance.
"""
import argparse, datetime, glob, gzip, hashlib, json, math, pathlib, re, sys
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
    # display names for models
    for frag, (name, prec, size) in (cfg.get("models") or {}).items():
        m = out["model"].astype(str).str.contains(re.escape(frag), regex=True) & ~out["model"].astype(str).isin([n for n, *_ in cfg["models"].values()])
        out.loc[m, ["model", "precision", "size_b"]] = [name, prec, size]
    out["suite"] = [f"{s} {w}" if s == "common" and isinstance(w, str) else (f"{s} agentic" if s == "extended" else s) for s, w in zip(out["suite"], out["wf"])]
    out = out.drop_duplicates("id").sort_values(["round", "session", "id"])
    log(f"  goals: {len(out)} from {len(files)} files")
    return out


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


def per_success(gs, k):
    ok = int(gs.verified.sum())
    return float(gs[k].sum()) / ok if ok else None


def per_completed(gs, k):
    d = int(gs.completed.sum())
    return float(gs[k].sum()) / d if d else None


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


def leaderboard(g, cfg, hours=None):
    B, seed, floor = cfg["bootstrap"]["B"], cfg["bootstrap"]["seed"], cfg.get("coverage_floor", 0.9)
    excl_models = cfg.get("excluded_models") or {}
    g = g[g.population.fillna("campaign") == "campaign"] if "population" in g else g
    kept = g[(g.coverage.fillna(1) >= floor) & g.reliable & (~g.guard_overlap) & (~g.model.isin(excl_models))]
    left_out = {"coverage": int((g.coverage.fillna(1) < floor).sum()), "unreliable": int((~g.reliable).sum()), "guard_overlap": int(g.guard_overlap.sum())}
    rows = []
    rank = {}  # (suite, round) -> ordered list of model keys by TESG
    for (suite, rnd), x in kept.groupby(["suite", "round"]):
        t = [(f"{m}|{p}", per_success(y, "teg")) for (m, p), y in x.groupby(["model", "precision"])]
        rank[(suite, rnd)] = [k for k, v in sorted(t, key=lambda z: (z[1] is None, z[1] if z[1] is not None else 0))]
    for (m, p, suite), gs in kept.groupby(["model", "precision", "suite"]):
        k = f"{m}|{p}"
        rounds = sorted(gs["round"].dropna().unique())
        pos = [rank[(suite, r)].index(k) for r in rounds if k in rank.get((suite, r), [])]
        taus = [kendall(rank[(suite, a)], rank[(suite, b)]) for i, a in enumerate(rounds) for b in rounds[i + 1:]]
        taus = [t for t in taus if t is not None]
        pk = gs.peak.dropna()
        row = {"model": m, "precision": p, "size_b": clean(gs.size_b.iloc[0]), "engine": gs.engine.iloc[0], "suite": suite, "wf": gs.wf.iloc[0],
               "goals_run": int(len(gs)), "verified_n": int(gs.verified.sum()), "completed_n": int(gs.completed.sum()),
               "success_rate": float(gs.verified.mean()), "completion_rate": float(gs.completed.mean()),
               "epsg_j": per_success(gs, "energy_j"), "tesg": per_success(gs, "teg"), "tcsg": per_success(gs, "tcg"),
               "epcg_j": per_completed(gs, "energy_j"), "tecg": per_completed(gs, "teg"), "tccg": per_completed(gs, "tcg"),
               "tesg_runs": per_success(gs, "teg_runs") if gs.teg_runs.notna().any() else None,
               "tcsg_runs": per_success(gs, "tcg_runs") if gs.tcg_runs.notna().any() else None,
               "peak_p50": float(pk.median()) if len(pk) else None, "peak_p95": float(np.percentile(pk, 95)) if len(pk) else None,
               "above85_s": float(gs.t85.sum()), "start_p50": float(gs.start.median()),
               "verified_per_h": (int(gs.verified.sum()) / (sum((hours or {}).get(int(s), 0) for s in gs.session.unique()) / 3600.0))
                                 if hours and sum((hours or {}).get(int(s), 0) for s in gs.session.unique()) > 0 else None,
               "rounds_agree": len(pos) == len(rounds) and len(set(pos)) == 1, "kendall_tau": float(np.mean(taus)) if taus else None,
               "baseline_c": clean(gs.baseline_c.dropna().iloc[0]) if gs.baseline_c.notna().any() else None,
               "loaded_idle_c": clean(gs.loaded_idle_c.median()) if "loaded_idle_c" in gs and gs.loaded_idle_c.notna().any() else None, "boundary": "goal windows",
               "ci": {"tesg": boot(gs, lambda x: per_success(x, "teg"), B, seed), "tcsg": boot(gs, lambda x: per_success(x, "tcg"), B, seed),
                      "epsg_j": boot(gs, lambda x: per_success(x, "energy_j"), B, seed), "success_rate": boot(gs, lambda x: float(x.verified.mean()), B, seed)}}
        rows.append({k2: (clean(v) if not isinstance(v, dict) else v) for k2, v in row.items()})
    excluded = []
    for name, e in excl_models.items():
        x = g[g.model == name]
        if len(x) or e:
            excluded.append({"model": name, "precision": x.precision.iloc[0] if len(x) else "", "suite": ", ".join(sorted(x.suite.unique())) if len(x) else "common",
                             "goals_run": int(len(x)), "of": e.get("of"), "reason": e["reason"]})
    log(f"  leaderboard: {len(rows)} rows, {len(excluded)} excluded models; left out goals {left_out}")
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


def read_values(path):
    if not path:
        return {}
    tex = pathlib.Path(path).read_text()
    return {k: v.replace("$-$", "-").strip() for k, v in re.findall(r"\\setval\{([A-Za-z]+)\}\{([^}]*)\}", tex)}


def ramp_shape(path):
    """{baseline_c, a:{temp_c[], cycles[{t_open,t_close,range_c,half}]}, b:{...}, exposure_eq_s, weighted:{a,b}} at 1 s."""
    return json.loads(pathlib.Path(path).read_text()) if path else None


def bounds_shape(path):
    """{schedules:[{name,pause_s,temp_c[],goal_windows[[t0,t1]],cycles[],completed,verified,teg_goal_sum,teg_session,tcg_goal_sum,tcg_session}],
    shortfall_pct, allocation:[{goal_id,own,allocated}], residual, session_total,
    pairs:[{label, metric ('exposure' or 'cycling'), preferred_model_execution, preferred_schedule}]  (the paired comparisons)}."""
    return json.loads(pathlib.Path(path).read_text()) if path else None


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--goals", nargs="+", required=True)
    ap.add_argument("--replays")
    ap.add_argument("--values")
    ap.add_argument("--bench")
    ap.add_argument("--ramp")
    ap.add_argument("--boundaries")
    ap.add_argument("--config", default=str(ROOT / "scripts/campaign_site.yaml"))
    ap.add_argument("--out", default=str(ROOT / "site/data/campaign"))
    a = ap.parse_args()
    cfg = yaml.safe_load(open(a.config))
    out = pathlib.Path(a.out)
    (out / "replay").mkdir(parents=True, exist_ok=True)
    g = read_goals(a.goals, cfg)
    values = read_values(a.values)
    rdir0 = pathlib.Path(a.replays) if a.replays else None
    hours = {}
    if rdir0:
        for rp in rdir0.glob("s*.json.gz"):
            with gzip.open(rp, "rt") as fh:
                hours[int(rp.name[1:].split(".")[0])] = len(json.load(fh)["temp_c"])     # seconds on the 1 s grid
    rows, excluded, left_out = leaderboard(g, cfg, hours)
    par = parity(rows, a.bench, values, cfg)
    prov = not par["pass"]
    log(f"  parity: {'passed' if par['pass'] else 'not passed (provisional)'}; {len(par['fails'])} issues")

    keys = [k for k in cfg["columns"]] + (["energy_j"] if "energy_j" not in cfg["columns"] else [])
    keys = list(dict.fromkeys(keys + ["page"]))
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
    files["leaderboard.json"] = {"rows": rows, "excluded": excluded, "left_out": left_out, "provisional": prov}
    files["keys.json"] = values
    files["parity.json"] = par
    figs = dict(cfg.get("figures") or {})
    files["figures.json"] = figs
    rng = np.random.default_rng(42)
    files["particles.json"] = [round(float(v), 1) for v in rng.choice(temps, size=min(1500, len(temps)), replace=False)] if temps else []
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
        (out / k).write_text(json.dumps(deep(v), separators=(",", ":"), default=clean, allow_nan=False))
    sha = {str(p.relative_to(out)): hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(out.rglob("*")) if p.is_file() and p.name != "manifest.json"}
    man = {"dataset": cfg["dataset"], "store_label": cfg.get("store_label"), "release": cfg.get("release"), "provisional": prov,
           "export_date": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M UTC"), "freeze_commit": cfg.get("freeze_commit"),
           "heatspan_version": None, "heatspan_param_hash": None,
           "baselines_c": {(m["name"] + (" " + st if st else "")): v for m in (cfg.get("machines") or []) for st, v in (m.get("baselines_c") or {}).items()}, "files": sha}
    stamp = pathlib.Path(a.replays) / "stamp.json" if a.replays else None
    if stamp and stamp.exists():
        man.update({k: v for k, v in json.loads(stamp.read_text()).items() if k in ("heatspan_version", "heatspan_param_hash", "baselines_c", "recovery_s")})
    (out / "manifest.json").write_text(json.dumps(deep(man), indent=1, allow_nan=False))
    size = sum(p.stat().st_size for p in out.rglob("*") if p.is_file())
    log(f"  wrote {len(sha) + 1} files, {size / 1e6:.1f} MB to {out}")
    return 1 if (par["fails"] and a.bench) else 0


if __name__ == "__main__":
    sys.exit(main())
