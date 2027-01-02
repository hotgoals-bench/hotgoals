"""Workload Catalog page data: built only from a package whose files match its manifest; statuses, versions and suites kept
as the package states them. A small package is made here, so the test needs no download."""
import hashlib
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import build_catalog as bc  # noqa: E402
import hotgoals_validate as hv  # noqa: E402


def entry(tid, v, execution, verification, compat, checker, measured=(), note=""):
    return {"schema": "hgwc-task/2", "task_id": tid, "task_version": v, "title": tid.replace("_", " "), "family": "reasoning",
            "execution": execution, "verification": verification, "campaign_compatibility": compat, "note": note,
            "supersedes": None, "workflows": ["single_call", "agent"], "input": {"turns": ["What is 2 + 2?"]}, "tools": [],
            "budget": {"max_output_tokens": 256, "attempts": 1}, "checker": checker,
            "source": {"name": "test", "item": tid, "license": "MIT"}, "measured": list(measured)}


M1 = {"population": "campaign", "machine_key": "gb10", "machine": "GB10", "setup": "Model A FP8", "engine": "vLLM", "workflow": "agent",
      "goals": 3, "with_verdict": 3, "successful": 2, "success_share": 2 / 3, "site_goals": [11, 12, 13], "teg": 10.0, "teg_p25": 8.0,
      "teg_p75": 12.0, "tcg": 1.0, "peak_c": 70.0, "energy_j": 900.0, "seconds": 60.0, "boundary": "whole goal"}
M0 = dict(M1, with_verdict=0, successful=0, success_share=None, site_goals=[14])


def package(tmp, tamper=False, schema="hgwc-task/2", suite_tasks=("add@1", "add@2")):
    root = tmp / "pkg"
    d = root / "hotgoals_workloads" / "data"
    (d / "suites").mkdir(parents=True)
    rows = [entry("add", 1, "runnable", "automatic", "matched", {"type": "number", "params": {"expected": 4}}, [M1]),
            entry("add", 2, "runnable", "unavailable", "unestablished", None, [M0], note="no rule yet"),
            entry("old_study", 1, "historical", "unavailable", "modified", {"type": "future_kind", "params": {}}, [], note="not public")]
    rows[0]["schema"] = schema
    (d / "catalog.jsonl").write_text("\n".join(json.dumps(r) for r in rows) + "\n")
    (d / "catalog.schema.json").write_text("{}")
    (d / "suites" / "tiny.yaml").write_text("suite: tiny\n")
    (d / "suites.json").write_text(json.dumps({"tiny agent": {"workflow": "agent", "tasks": list(suite_tasks), "fingerprint": "abc"}}))
    files = [f"hotgoals_workloads/data/{n}" for n in ("catalog.jsonl", "catalog.schema.json", "suites/tiny.yaml")]
    man = {"package": "hotgoals-workloads", "version": "9.9.9", "task_schema": "hgwc-task/2", "fingerprint": "f" * 64,
           "catalog": files[0], "schema": files[1], "suite_registry": "hotgoals_workloads/data/suites.json",
           "suites": {"tiny": {"file": files[2], "fingerprint": "abc"}},
           "files": [{"path": p, "sha256": hashlib.sha256((root / p).read_bytes()).hexdigest(), "part": "work"} for p in files]}
    (d / "manifest.json").write_text(json.dumps(man))
    if tamper:
        (d / "catalog.schema.json").write_text('{"changed": true}')
    return root


def run(pkg, site, *extra):
    return subprocess.run([sys.executable, str(ROOT / "scripts/build_catalog.py"), "--package", str(pkg), "--site", str(site), *extra],
                          capture_output=True, text=True)


def test_build_keeps_statuses_versions_and_counts(tmp_path):
    site = tmp_path / "site"
    p = run(package(tmp_path), site)
    assert p.returncode == 0, p.stdout + p.stderr
    out = site / "data" / "catalog"
    man = json.loads((out / "manifest.json").read_text())
    idx = json.loads((out / "index.json").read_text())
    assert man["version"] == "9.9.9" and man["counts"] == {"entries": 3, "runnable_checked": 1, "runnable_heat_only": 1, "historical": 1,
                                                           "matched": 1, "modified": 1, "unestablished": 1}
    assert [d["label"] for d in man["downloads"]] == ["catalog.jsonl", "Suite file tiny.yaml"] and all((out / d["file"]).exists() for d in man["downloads"])   # served here
    assert sorted(f.name for f in (out / "tasks").iterdir()) == ["add@1.json", "add@2.json", "old_study@1.json"]
    by = {f"{r['id']}@{r['v']}": r for r in idx}
    assert by["add@1"]["m"][0]["site_goals"] == [11, 12, 13] and by["add@2"]["m"][0]["success_share"] is None   # never 0
    assert by["add@2"]["note"] == "no rule yet" and by["old_study@1"]["checker"] == "future_kind"             # unknown type kept by name
    assert all(m["setup"] for r in idx for m in r["m"])


def test_tampered_file_stops_the_build(tmp_path):
    p = run(package(tmp_path, tamper=True), tmp_path / "site")
    assert p.returncode != 0 and "differ from their manifest" in (p.stdout + p.stderr)
    assert not (tmp_path / "site" / "data" / "catalog").exists()


def test_unknown_schema_and_unknown_suite_task_stop_the_build(tmp_path):
    p = run(package(tmp_path / "a", schema="hgwc-task/9"), tmp_path / "a" / "site")
    assert p.returncode != 0 and "schema" in (p.stdout + p.stderr)
    p = run(package(tmp_path / "b", suite_tasks=("add@1", "missing@1")), tmp_path / "b" / "site")
    assert p.returncode != 0 and "not in the catalog" in (p.stdout + p.stderr)


def test_tar_gz_is_read_and_offered_with_its_sha256(tmp_path):
    import tarfile
    pkg = package(tmp_path)
    tgz = tmp_path / "hotgoals-catalog-9.9.9.tar.gz"
    with tarfile.open(tgz, "w:gz") as tf:
        tf.add(pkg, arcname="hotgoals-catalog-9.9.9")
    p = run(tgz, tmp_path / "site")
    assert p.returncode == 0, p.stdout + p.stderr
    out = tmp_path / "site" / "data" / "catalog"
    man = json.loads((out / "manifest.json").read_text())
    d = {x["label"]: x for x in man["downloads"]}
    assert d["The whole catalog (tar.gz)"]["sha256"] == hashlib.sha256(tgz.read_bytes()).hexdigest()
    assert all((out / x["file"]).exists() for x in man["downloads"]) and "url" not in man


def test_pages_offer_no_runner_commands():
    """The site publishes the catalog, not a runner: no hotgoals commands and no package repository on any page."""
    import re
    bad = re.compile(r"hotgoals (run|suite|show|check|submission)\b|package repository|Run it on your machine")
    hits = [f"{p.name}:{i}" for p in [*(ROOT / "site/assets/js").glob("*.js"), ROOT / "site/index.html"]
            for i, line in enumerate(p.read_text().splitlines(), 1) if bad.search(line)]
    assert not hits, hits


def test_validator_reads_the_package_suites(tmp_path, monkeypatch):
    camp, cat = tmp_path / "campaign.json", tmp_path / "catalog.json"
    camp.write_text(json.dumps({"common agent": {"workflow": "agentic", "tasks": ["a", "b"], "fingerprint": "old"}, "extended agentic": {"workflow": "agentic", "tasks": ["x"], "fingerprint": "e"}}))
    cat.write_text(json.dumps({"common agent": {"workflow": "agent", "tasks": ["bug_fixing@1"], "fingerprint": "new"}}))
    monkeypatch.delenv("HOTGOALS_SUITES", raising=False)
    monkeypatch.setattr(hv, "SUITES_FILE", camp)
    monkeypatch.setattr(hv, "CATALOG_SUITES", cat)
    s = hv.load_suites()
    # both registrations of the same name are kept; the submission's fingerprint chooses between them
    assert [c["fingerprint"] for c in s["common agent"]] == ["old", "new"] and "extended agentic" in s
    assert next(c for c in s["common agent"] if c["fingerprint"] == "new")["tasks"] == ["bug_fixing@1"]


def test_published_catalog_matches_its_manifest():
    """On a release build: the index, the task files and the manifest counts agree (numbers read, never typed)."""
    out = ROOT / "site" / "data" / "catalog"
    if not (out / "manifest.json").exists():
        return
    man, idx = json.loads((out / "manifest.json").read_text()), json.loads((out / "index.json").read_text())
    c = man["counts"]
    assert c["entries"] == len(idx) == len(list((out / "tasks").iterdir()))
    assert c["runnable_checked"] == sum(r["execution"] == "runnable" and r["verification"] == "automatic" for r in idx)
    assert c["historical"] == sum(r["execution"] == "historical" for r in idx)
    reg = json.loads((out / "suites.json").read_text())
    keys = {f"{r['id']}@{r['v']}" for r in idx}
    assert all(t in keys for s in reg.values() for t in s["tasks"])
