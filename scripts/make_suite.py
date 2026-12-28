"""Generate the HotGoals suite: the exact definition of what the benchmark measures.

Inputs (paths given on the command line, never stored in the repository):
  --tasks   the task catalogue (YAML with a top-level 'tasks' list: id, prompt, expectation, ...)
  --models  the model and generation settings (YAML)
  --rules   the rescore rules used for the verdicts (JSON)
  --store   the measurement store (read only), for the judge rubrics in task_quality_config
  --pipeline the analysis pipeline folder, for the goal list and the setups that ran
Writes suite/ (tasks.json, setups.json, harness.json, rules.json, rubrics.json, PROTOCOL.md, VERSION) and a copy in
site/data/suite/. Every task field is copied as it is; strings that look like local paths or secrets are blanked.
The fingerprint is the SHA-256 of the canonical JSON of tasks, setups, harness, rules and rubrics.
"""
import argparse, hashlib, json, pathlib, re, shutil, sqlite3, sys
import pandas as pd
import yaml

ROOT = pathlib.Path(__file__).resolve().parent.parent
SECRET = re.compile(r"(key|token|secret|password|passwd|credential|api_base|base_url|endpoint|host|script|launcher|command)", re.I)
LOCAL = re.compile(r"(/h[o]me/|/m[n]t/|/Users/|C:\\\\|~/|\$[A-Z_]*STACK|a[l]ems|h[e]atguard)", re.I)


def clean(x, key=""):
    if isinstance(x, dict):
        return {k: clean(v, k) for k, v in x.items() if not SECRET.search(str(k))}
    if isinstance(x, list):
        return [clean(v, key) for v in x]
    if isinstance(x, str) and LOCAL.search(x):
        return "(internal value removed)"
    return x


def split_model(name):
    base, _, tail = str(name).partition("(")
    t = tail.lower()
    engine = "SGLang" if "sglang" in t else "llama.cpp" if "llama" in t else "vLLM" if "vllm" in t else tail.strip(") ")
    return re.sub(r"\s+", " ", re.sub(r"\bInstruct\b", "", base)).strip(), engine


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tasks", required=True); ap.add_argument("--models", required=True)
    ap.add_argument("--rules"); ap.add_argument("--store"); ap.add_argument("--pipeline", required=True)
    ap.add_argument("--version", default="1.0")
    a = ap.parse_args()
    P = pathlib.Path(a.pipeline)
    keep = set(pd.read_csv(P / "data/goal_labels.csv").task_id)
    types = dict(pd.read_csv(P / "data/goal_labels.csv").values)
    cat = yaml.safe_load(open(a.tasks))
    allt = cat.get("tasks", cat) if isinstance(cat, dict) else cat
    tasks = []
    for t in allt:
        if isinstance(t, dict) and t.get("id") in keep:
            d = clean(t); d["goal_type"] = types.get(t["id"]); tasks.append(d)
    missing = sorted(keep - {t["id"] for t in tasks})
    tasks.sort(key=lambda t: t["id"])

    q20 = pd.read_csv(P / "data/q20_attempt_model_power.csv")
    setups = []
    for name, g in q20.groupby("model_name"):
        m, e = split_model(name)
        if e == "llama.cpp":
            continue
        setups.append({"setup": f"{m} · {e}", "model": m, "engine": e, "label_in_store": name,
                       "provider": str(g.provider.iloc[0]) if "provider" in g else None, "requests": "one request at a time"})
    models_cfg = clean(yaml.safe_load(open(a.models)))

    harness = {
        "workflows": {
            "linear": "single call: the task prompt is sent to the model once; its answer is scored",
            "agentic": "agent: the model plans, may call the task's tools, and writes a final answer (planning, execution, synthesis)"},
        "generation": {k: v for k, v in (models_cfg.items() if isinstance(models_cfg, dict) else []) if not isinstance(v, (dict, list))},
        "model_settings_file": models_cfg,
        "to_confirm": ["agent step limit", "attempt limit and retry rule", "per-attempt timeout", "engine versions and launch flags"]}

    rules = clean(json.load(open(a.rules))) if a.rules else None
    rubrics = None
    if a.store:
        con = sqlite3.connect(f"file:{a.store}?mode=ro", uri=True)
        rubrics = clean(pd.read_sql("SELECT task_category, metric_type, judge_method, threshold, rubric, success_threshold FROM task_quality_config", con).to_dict("records"))

    out = ROOT / "suite"; out.mkdir(exist_ok=True)
    parts = {"tasks.json": tasks, "setups.json": setups, "harness.json": harness, "rules.json": rules, "rubrics.json": rubrics}
    canon = json.dumps({k: v for k, v in parts.items()}, sort_keys=True, separators=(",", ":")).encode()
    fp = hashlib.sha256(canon).hexdigest()[:12]
    for k, v in parts.items():
        if v is not None:
            (out / k).write_text(json.dumps(v, indent=1, ensure_ascii=False))
    shutil.copy2(ROOT / "scripts/PROTOCOL_template.md", out / "PROTOCOL.md")
    (out / "VERSION").write_text(f"HotGoals Suite v{a.version}\nfingerprint {fp}\ntasks {len(tasks)}\nsetups {len(setups)}\n")
    site = ROOT / "site/data/suite"; site.mkdir(parents=True, exist_ok=True)
    for f in out.glob("*.json"):
        shutil.copy2(f, site / f.name)
    (site / "version.json").write_text(json.dumps({"suite": f"v{a.version}", "fingerprint": fp, "tasks": len(tasks), "setups": len(setups)}))
    print(f"HotGoals Suite v{a.version} · fingerprint {fp} · {len(tasks)} tasks · {len(setups)} setups", flush=True)
    if missing:
        print(f"WARNING: {len(missing)} benchmark tasks not found in the catalogue: {missing[:12]}", flush=True)
    print("to confirm in harness.json:", ", ".join(harness["to_confirm"]), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
