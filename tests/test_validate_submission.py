"""The strict validator: a bundle assembled by hotgoals_bundle.py is recalculated; any tampering or gap is refused."""
import csv, json, os, shutil, subprocess, sys
from pathlib import Path
import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
hs = pytest.importorskip("heatspan")
if getattr(hs, "__version__", None) != "1.2.1":
    pytest.skip("needs HeatSpan 1.2.1", allow_module_level=True)
import hotgoals_validate as V  # noqa: E402

EX = ROOT / "site/data/reproduce"
# the example readings use their own small suite; the real list is site/data/campaign/suites.json
GOAL_IDS = [r["id"] for r in csv.DictReader(open(EX / "example_windows.csv")) if r["kind"] == "goal"]
TASKS = sorted("t-" + i for i in GOAL_IDS)
SUITES = {"quick agentic": {"workflow": "agentic", "tasks": TASKS, "fingerprint": "example"}}


@pytest.fixture(scope="module")
def good(tmp_path_factory):
    d = tmp_path_factory.mktemp("sub")
    with open(d / "verdicts.csv", "w", newline="") as f:
        w = csv.writer(f); w.writerow(["goal_id", "task_id", "verdict", "verifier", "evidence"])
        for r in csv.DictReader(open(EX / "example_windows.csv")):
            if r["kind"] == "goal":
                w.writerow([r["id"], "t-" + r["id"], "pass" if r["success"] == "1" else "fail", "tests", "unit tests passed, exit code 0 in tests.log"])
    (d / "info.json").write_text(json.dumps({"machine": {"name": "m", "accelerator": "GB10", "cpu": "arm", "memory_gb": 128, "cooling": "air", "os": "linux"},
        "software": {"engine": "vLLM", "engine_version": "x", "model": "Qwen3 4B", "precision": "FP8", "runner": "manual"},
        "suite": {"name": "quick", "version": "1", "workflow": "agentic", "fingerprint": "example"}, "measurement": {"sensor": "hottest valid sensor", "sampling_s": 1.0}}))
    out = d / "bundle"
    reg = d / "suites.json"; reg.write_text(json.dumps(SUITES))      # the bundle tool validates too: give it the example suite
    p = subprocess.run([sys.executable, str(ROOT / "scripts/hotgoals_bundle.py"), "--out", str(out), "--info", str(d / "info.json"),
                        "--session", "s1", str(EX / "example_temps.csv"), str(EX / "example_windows.csv"), "--verdicts", str(d / "verdicts.csv")],
                       capture_output=True, text=True, env={**os.environ, "HOTGOALS_SUITES": str(reg)})
    assert p.returncode == 0, p.stdout + p.stderr
    return out


def copy(good, tmp_path):
    d = tmp_path / "b"; shutil.copytree(good, d); return d


def test_good_is_recalculated(good):
    r = V.validate(good, SUITES)
    assert r["label"] == "recalculated", r["reasons"]
    assert r["recomputed"]["goals"] == 6 and r["recomputed"]["successes"] == 5


def test_empty_is_refused(tmp_path):
    (tmp_path / "submission.json").write_text("{}")
    r = V.validate(tmp_path, SUITES)
    assert r["label"] == "refused" and len(r["reasons"]) >= 5


@pytest.mark.parametrize("case", ["report", "results", "baseline", "verdict_missing", "success_column", "hash", "evidence"])
def test_tampering_is_refused(good, tmp_path, case):
    d = copy(good, tmp_path); S = json.loads((d / "submission.json").read_text())
    if case == "report":
        rep = json.loads((d / "s1_report.json").read_text())
        next(w for w in rep["windows"] if w["kind"] == "goal")["exposure"] *= 0.9
        (d / "s1_report.json").write_text(json.dumps(rep))
    elif case == "results":
        S["results"]["tesg"] *= 0.8
    elif case == "baseline":
        S["measurement"]["baseline_c"] += 1.0
    elif case == "hash":
        S["measurement"]["params_hash"] = "0" * 64
    elif case in ("verdict_missing", "evidence"):
        L = list(csv.reader(open(d / "verdicts.csv")))
        if case == "verdict_missing":
            L = L[:-1]
        else:
            L[1][3] = ""
        with open(d / "verdicts.csv", "w", newline="") as f:
            csv.writer(f).writerows(L)
    elif case == "success_column":
        L = list(csv.reader(open(d / "s1_windows.csv")))
        i = next(k for k, r in enumerate(L) if k and r[3] == "goal")
        L[i][4] = "0" if L[i][4] == "1" else "1"
        with open(d / "s1_windows.csv", "w", newline="") as f:
            csv.writer(f).writerows(L)
    (d / "submission.json").write_text(json.dumps(S))
    r = V.validate(d, SUITES)
    assert r["label"] == "refused", f"{case} was not refused"


def test_contact_and_identifying_strings_are_refused(good, tmp_path):
    # a pull request is public: contact details and home paths are refused before anything is pushed
    d = copy(good, tmp_path); S = json.loads((d / "submission.json").read_text())
    S["contributor"] = {"name": "a handle", "contact": "someone@example.org"}
    (d / "submission.json").write_text(json.dumps(S))
    (d / "notes.txt").write_text("recorded under " + "/" + "home" + "/someone/runs\n")
    r = V.validate(d, SUITES)
    assert r["label"] == "refused"
    assert any("contributor.contact" in x for x in r["reasons"])
    assert any("notes.txt" in x and "identifying" in x for x in r["reasons"])


def test_good_bundle_has_no_identifying_strings(good):
    assert not any("identifying" in x for x in V.validate(good, SUITES)["reasons"])


def _verdicts(d, rows):
    with open(d / "verdicts.csv", "w", newline="") as f:
        w = csv.writer(f); w.writerow(["goal_id", "task_id", "verdict", "verifier", "evidence"]); w.writerows(rows)


def test_invented_suite_and_tasks_are_refused(good, tmp_path):
    # one goal, a task that does not exist, evidence "yes": refused for an unknown suite and for a published one
    d = copy(good, tmp_path); S = json.loads((d / "submission.json").read_text())
    S["suite"]["name"] = "common"; (d / "submission.json").write_text(json.dumps(S))
    _verdicts(d, [[GOAL_IDS[0], "no_such_task", "pass", "me", "yes"]])
    r = V.validate(d, SUITES)
    assert r["label"] == "refused" and any("not a published suite" in x for x in r["reasons"])
    r = V.validate(d, {**SUITES, "common agentic": {"workflow": "agentic", "tasks": ["a", "b"], "fingerprint": "example"}})
    assert any("not in suite" in x for x in r["reasons"]) and any("missing" in x for x in r["reasons"])
    assert any("evidence must say" in x for x in r["reasons"])


def test_same_recording_under_two_names_is_refused_once(good, tmp_path, monkeypatch):
    # the identical recording sent twice: the first is published, the second refused, and neither is labelled as agreeing
    reg = tmp_path / "suites.json"; reg.write_text(json.dumps(SUITES)); monkeypatch.setenv("HOTGOALS_SUITES", str(reg))
    src = tmp_path / "submissions"; shutil.copytree(good, src / "a"); shutil.copytree(good, src / "b")
    out = tmp_path / "out"
    p = subprocess.run([sys.executable, str(ROOT / "scripts/build_community.py"), "--submissions", str(src), "--out", str(out)], capture_output=True, text=True)
    assert p.returncode == 0, p.stdout + p.stderr
    idx = json.loads((out / "index.json").read_text())
    assert [x["id"] for x in idx["submissions"]] == ["a"] and idx["not_published"] == 1
    assert idx["submissions"][0]["label"] == "recalculated"


def test_versioned_package_suite(good, tmp_path):
    """The workload package names tasks with their version (bug_fixing@1) and the workflow agent: accepted as published."""
    d = copy(good, tmp_path)
    rows = list(csv.DictReader(open(d / "verdicts.csv")))
    for r in rows:
        r["task_id"] = r["task_id"] + "@1"
    with open(d / "verdicts.csv", "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0])); w.writeheader(); w.writerows(rows)
    s = json.loads((d / "submission.json").read_text())
    s["suite"].update(name="quick", workflow="agent", fingerprint="pkg")
    (d / "submission.json").write_text(json.dumps(s))
    reg = {"quick agent": {"workflow": "agent", "tasks": [t + "@1" for t in TASKS], "fingerprint": "pkg"}}
    assert not any("suite" in x or "tasks" in x for x in V.validate(d, reg)["reasons"])
    bare = {"quick agent": {"workflow": "agent", "tasks": TASKS, "fingerprint": "pkg"}}          # a version is part of the task
    assert any("tasks not in suite" in x for x in V.validate(d, bare)["reasons"])


def test_fingerprint_is_required(good, tmp_path):
    d = copy(good, tmp_path)
    s = json.loads((d / "submission.json").read_text()); s["suite"].pop("fingerprint", None)
    (d / "submission.json").write_text(json.dumps(s))
    assert any("suite.fingerprint is missing" in x for x in V.validate(d, SUITES)["reasons"])


def test_published_registries_and_the_documented_example():
    """The real published suite lists: one name in both (common linear) stays as two entries told apart by fingerprint,
    and the example in docs/SUBMISSION.md names a published suite with its fingerprint."""
    camp, cat = ROOT / "site/data/campaign/suites.json", ROOT / "site/data/catalog/suites.json"
    if not (camp.exists() and cat.exists()):
        return
    regs = V.load_suites()
    both = set(json.loads(camp.read_text())) & set(json.loads(cat.read_text()))
    assert all(len(regs[k]) == 2 and len({c["fingerprint"] for c in regs[k]}) == 2 for k in both)
    doc = (ROOT / "docs/SUBMISSION.md").read_text()
    ex = json.loads(doc.split("```json", 1)[1].split("```", 1)[0])
    su = ex["suite"]
    assert f"{su['name']} {su['workflow']}" in regs and su.get("fingerprint")
