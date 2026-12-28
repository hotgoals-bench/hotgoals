"""Build the website data from the analysis pipeline outputs and the exported traces.

Reads (from --pipeline): out/executions.csv, data/q17_attempt_heat_merged.csv, data/q20_attempt_model_power.csv,
data/goal_labels.csv, data/sched_sessions.csv, data/q26_attempt_gpu_area.csv, freeze/rules.yaml,
freeze/session_plans.yaml; (from --traces) g<goal>.json and signatures.csv; (from --values) the paper's values.tex.
Writes site/data/: goals.json, traces/, sessions.json, physics.json, paper_values.json, tables/*.csv, lessons.json,
manifest.json. Copies the pipeline SQL into sql/.

Run from the repository root:
  python scripts/build_site_data.py --pipeline "$PIPELINE" --traces release/traces --values "$VALUES_TEX" --release v1.0
"""
import argparse, datetime, hashlib, json, pathlib, re, shutil, sys
import numpy as np
import pandas as pd
import yaml

ROOT = pathlib.Path(__file__).resolve().parent.parent
SITE = ROOT / "site"
DATA = SITE / "data"


def log(m):
    print(m, flush=True)


def split_model(name):
    """'Mistral 7B Instruct (vLLM GPU)' -> ('Mistral 7B', 'vLLM')."""
    if not isinstance(name, str):
        return None, None
    base, _, tail = name.partition("(")
    tail = tail.lower()
    engine = "SGLang" if "sglang" in tail else "llama.cpp" if "llama" in tail else "vLLM" if "vllm" in tail else tail.strip(") ")
    base = re.sub(r"\bInstruct\b", "", base)
    base = re.sub(r"\s+", " ", base).strip()
    return base, engine


def clean(v):
    if v is None:
        return None
    if isinstance(v, (float, np.floating)):
        return None if not np.isfinite(v) else round(float(v), 3)
    if isinstance(v, (np.integer,)):
        return int(v)
    return v


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pipeline", required=True)
    ap.add_argument("--traces", required=True)
    ap.add_argument("--values", required=False, help="the paper's generated values.tex")
    ap.add_argument("--release", default="v1.0")
    ap.add_argument("--tau", type=float, default=500.0, help="pause unit: gap factor x tau = pause in seconds")
    ap.add_argument("--machine", default="desktop NVIDIA GB10")
    ap.add_argument("--machine-id", default="gb10", help="short id of the machine, used when several machines are merged")
    ap.add_argument("--verdicts", nargs="*", default=[], help="CSV files of judged outcomes: goal_id or attempt_id, and pass/verdict")
    a = ap.parse_args()
    P, TR = pathlib.Path(a.pipeline), pathlib.Path(a.traces)
    R = yaml.safe_load(open(P / "freeze/rules.yaml"))
    SP = yaml.safe_load(open(P / "freeze/session_plans.yaml")) if (P / "freeze/session_plans.yaml").exists() else {}
    for d in [DATA, DATA / "tables", DATA / "traces"]:
        d.mkdir(parents=True, exist_ok=True)

    ex = pd.read_csv(P / "out/executions.csv")
    ex["has_run"] = ex.has_run.astype(str).str.lower().isin(["true", "1", "1.0"])
    at = pd.read_csv(P / "data/q17_attempt_heat_merged.csv")
    mdl = pd.read_csv(P / "data/q20_attempt_model_power.csv")[["attempt_id", "model_name"]]
    lab = pd.read_csv(P / "data/goal_labels.csv")
    sig = pd.read_csv(TR / "signatures.csv") if (TR / "signatures.csv").exists() else pd.DataFrame(columns=["goal_id"])
    at = at.merge(mdl, on="attempt_id", how="left")

    # per goal: model, outcome
    per = at.groupby("goal_id").agg(model_name=("model_name", "first"),
                                    completed=("success", lambda s: int((s == 1).any())),
                                    assessed=("success_assessed", lambda s: int((s == 1).any())),
                                    passed=("pass_fail", lambda s: int((s == 1).any()))).reset_index()
    g = ex.merge(per, on="goal_id", how="left").merge(lab.rename(columns={"task_id": "task_id", "goal_type": "type"}), on="task_id", how="left").merge(sig, on="goal_id", how="left")
    g["plan"] = g.plan.fillna("none")
    for sid, plan in (SP.get("plan_override") or {}).items():
        g.loc[g.sid == sid, "plan"] = plan
    excl = {int(k): v for k, v in (SP.get("exclude") or {}).items()}
    me = g.model_name.map(split_model)
    g["model"], g["engine"] = me.map(lambda x: x[0]), me.map(lambda x: x[1])

    def reason(r):
        if not pd.isna(r.sid) and int(r.sid) in excl:
            return "session excluded: " + str(excl[int(r.sid)]).split(";")[0][:60]
        if r.engine == "llama.cpp":
            return "llama.cpp setup: kept for the leaderboard, outside this release's results"
        if not bool(r.has_run):
            return "no recorded model run"
        if r.task_id not in set(lab.task_id):
            return "calibration load, not a goal"
        return ""
    g["reason"] = g.apply(reason, axis=1)
    g["correct"] = np.where(g.assessed == 1, g.passed, np.nan)
    # judged outcomes from audit files (rules or judge): a goal passes if any attempt passes
    vk = []
    for f in a.verdicts:
        v = pd.read_csv(f)
        col = next((c for c in ["pass", "passed", "pass_fail", "verdict", "result", "correct"] if c in v.columns), None)
        if col is None:
            log(f"  {f}: no pass/verdict column, skipped"); continue
        v["ok"] = v[col].astype(str).str.lower().map(lambda s: 1 if s in ("1", "1.0", "true", "pass", "passed", "correct", "yes") else 0 if s in ("0", "0.0", "false", "fail", "failed", "wrong", "no") else np.nan)
        if "goal_id" not in v.columns and "attempt_id" in v.columns:
            v = v.merge(at[["attempt_id", "goal_id"]], on="attempt_id", how="left")
        vk.append(v[["goal_id", "ok"]].dropna())
        log(f"  {f}: {v.ok.notna().sum()} verdicts")
    if vk:
        vv = pd.concat(vk).groupby("goal_id").ok.max()
        m = g.goal_id.map(vv)
        g["correct"] = np.where(m.notna(), m, g["correct"])
    g["machine"] = a.machine_id
    g["trace"] = g.goal_id.map(lambda i: int((TR / f"g{int(i)}.json").exists()))

    keys = ["id", "machine", "task", "type", "model", "engine", "wf", "plan", "gap", "completed", "correct", "attempts", "seconds", "energy_j",
            "start", "peak", "rise", "rate", "t80", "t85", "t90", "teg", "teg05", "teg09", "fall", "rexp", "coverage", "reason", "trace"]
    src = {"id": "goal_id", "task": "task_id", "seconds": "run_s"}
    rows = []
    for r in g.itertuples(index=False):
        d = r._asdict()
        rows.append([clean(d.get(src.get(k, k))) if not (k == "correct" and pd.isna(d.get("correct"))) else None for k in keys])
    consts = {"ea_ev": float(R["ea_ev"]), "t0_c": float(R["t0_c"]), "baseline_c": float(R["baseline_c"]),
              "baseline_gpu_c": float(R.get("baseline_gpu_c", R["baseline_c"])), "max_gap_s": float(R["max_gap_s"]),
              "thresholds_c": R.get("thresholds_c", [80, 90]), "recovery_window_s": float(R.get("recovery_window_s", 60)),
              "guard_stop_c": float(R.get("guard_stop_c", 92))}
    built = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    (DATA / "goals.json").write_text(json.dumps({"version": a.release, "built": built, "machine": a.machine, "machines": {a.machine_id: a.machine}, "constants": consts,
                                                 "keys": keys, "goals": rows}, separators=(",", ":")))
    pd.DataFrame(rows, columns=keys).to_csv(DATA / "tables/goals.csv", index=False)
    log(f"  goals.json: {len(rows)} goals ({int((g.reason == '').sum())} kept)")

    # traces
    n = 0
    for f in TR.glob("g*.json"):
        shutil.copy2(f, DATA / "traces" / f.name); n += 1
    log(f"  traces: {n} files")

    # attempts table
    cols = [c for c in ["attempt_id", "goal_id", "attempt_number", "outcome", "success", "success_assessed", "pass_fail", "te_start", "v2_peak", "model_name"] if c in at.columns]
    at[cols].to_csv(DATA / "tables/attempts.csv", index=False)

    # sessions (pause sweep)
    sp = P / "data/sched_sessions.csv"
    if sp.exists():
        s = pd.read_csv(sp)
        s = s[~s.sid.isin(excl.keys())]
        s["pause_s"] = (s.gap * a.tau).round().astype(int)
        s["model"] = s.model.map(lambda m: split_model(m)[0] if isinstance(m, str) and "(" in m else m)
        keep = [c for c in ["sid", "model", "pause_s", "hours", "goals", "done", "succ", "assessed", "peak", "sess_phi", "teg", "teg_judged"] if c in s.columns]
        (DATA / "sessions.json").write_text(json.dumps({"rows": [{k: clean(v) for k, v in r.items()} for r in s[keep].to_dict("records")]}, separators=(",", ":")))
        s[keep].to_csv(DATA / "tables/sessions.csv", index=False)
        log(f"  sessions.json: {len(s)} sessions")

    # physics: per execution mean GPU power and GPU-zone rise
    pq = P / "data/q26_attempt_gpu_area.csv"
    if pq.exists():
        d = pd.read_csv(pq)
        d["cov"] = 1 - np.maximum(d.miss_temp_s, d.miss_power_s) / d.dur_s
        d = d[d["cov"] >= 0.9]
        d["pw"], d["rise"] = d.gpu_energy_j / d.dur_s, d.area_cs / d.dur_s
        pts = [[round(r.pw, 2), round(r.rise, 2), r.wf, round(r.start_c, 1) if "start_c" in d.columns and not pd.isna(r.start_c) else None] for r in d.itertuples()]
        (DATA / "physics.json").write_text(json.dumps({"rate": pts}, separators=(",", ":")))
        d[["attempt_id", "wf", "dur_s", "pw", "rise"] + (["start_c"] if "start_c" in d.columns else [])].to_csv(DATA / "tables/physics.csv", index=False)
        log(f"  physics.json: {len(pts)} executions")

    # paper values
    if a.values and pathlib.Path(a.values).exists():
        tex = pathlib.Path(a.values).read_text()
        vals = {k: v.replace("$-$", "-").strip() for k, v in re.findall(r"\\setval\{([A-Za-z]+)\}\{([^}]*)\}", tex)}
        (DATA / "paper_values.json").write_text(json.dumps(vals, indent=1, sort_keys=True))
        log(f"  paper_values.json: {len(vals)} keys")

    # SQL files of the pipeline, for the repository
    (ROOT / "sql").mkdir(exist_ok=True)
    for f in (P / "sql").glob("*.sql"):
        shutil.copy2(f, ROOT / "sql" / f.name)

    # lessons
    lessons = json.loads((ROOT / "scripts/lessons.json").read_text())
    (DATA / "lessons.json").write_text(json.dumps(lessons, indent=1))

    # manifest
    files = [{"path": str(p.relative_to(SITE)), "bytes": p.stat().st_size, "sha256": hashlib.sha256(p.read_bytes()).hexdigest()}
             for p in sorted(DATA.rglob("*")) if p.is_file() and p.name != "manifest.json"]
    (DATA / "manifest.json").write_text(json.dumps({"release": a.release, "built_utc": built, "files": files}, indent=1))
    log(f"  manifest.json: {len(files)} files")
    log("done; run scripts/check_anonymity.sh before pushing")
    return 0


if __name__ == "__main__":
    sys.exit(main())
