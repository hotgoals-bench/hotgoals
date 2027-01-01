"""The strict validator: a bundle assembled by hotgoals_bundle.py is recalculated; any tampering or gap is refused."""
import csv, json, shutil, subprocess, sys
from pathlib import Path
import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
hs = pytest.importorskip("heatspan")
if getattr(hs, "__version__", None) != "1.2.1":
    pytest.skip("needs HeatSpan 1.2.1", allow_module_level=True)
import hotgoals_validate as V  # noqa: E402

EX = ROOT / "site/data/reproduce"


@pytest.fixture(scope="module")
def good(tmp_path_factory):
    d = tmp_path_factory.mktemp("sub")
    with open(d / "verdicts.csv", "w", newline="") as f:
        w = csv.writer(f); w.writerow(["goal_id", "task_id", "verdict", "verifier", "evidence"])
        for r in csv.DictReader(open(EX / "example_windows.csv")):
            if r["kind"] == "goal":
                w.writerow([r["id"], "t-" + r["id"], "pass" if r["success"] == "1" else "fail", "tests", "log"])
    (d / "info.json").write_text(json.dumps({"machine": {"name": "m", "accelerator": "GB10", "cpu": "arm", "memory_gb": 128, "cooling": "air", "os": "linux"},
        "software": {"engine": "vLLM", "engine_version": "x", "model": "Qwen3 4B", "precision": "FP8", "runner": "manual"},
        "suite": {"name": "quick", "version": "1", "workflow": "agentic"}, "measurement": {"sensor": "hottest valid sensor", "sampling_s": 1.0}}))
    out = d / "bundle"
    p = subprocess.run([sys.executable, str(ROOT / "scripts/hotgoals_bundle.py"), "--out", str(out), "--info", str(d / "info.json"),
                        "--session", "s1", str(EX / "example_temps.csv"), str(EX / "example_windows.csv"), "--verdicts", str(d / "verdicts.csv")],
                       capture_output=True, text=True)
    assert p.returncode == 0, p.stdout + p.stderr
    return out


def copy(good, tmp_path):
    d = tmp_path / "b"; shutil.copytree(good, d); return d


def test_good_is_recalculated(good):
    r = V.validate(good)
    assert r["label"] == "recalculated", r["reasons"]
    assert r["recomputed"]["goals"] == 6 and r["recomputed"]["successes"] == 5


def test_empty_is_refused(tmp_path):
    (tmp_path / "submission.json").write_text("{}")
    r = V.validate(tmp_path)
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
    r = V.validate(d)
    assert r["label"] == "refused", f"{case} was not refused"


def test_contact_and_identifying_strings_are_refused(good, tmp_path):
    # a pull request is public: contact details and home paths are refused before anything is pushed
    d = copy(good, tmp_path); S = json.loads((d / "submission.json").read_text())
    S["contributor"] = {"name": "a handle", "contact": "someone@example.org"}
    (d / "submission.json").write_text(json.dumps(S))
    (d / "notes.txt").write_text("recorded under " + "/" + "home" + "/someone/runs\n")
    r = V.validate(d)
    assert r["label"] == "refused"
    assert any("contributor.contact" in x for x in r["reasons"])
    assert any("notes.txt" in x and "identifying" in x for x in r["reasons"])


def test_good_bundle_has_no_identifying_strings(good):
    assert not any("identifying" in x for x in V.validate(good)["reasons"])
