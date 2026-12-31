"""Every command on the Reproduce page, run as written (levels 2 to 4). Levels 3 and 4 need HeatSpan installed;
without it they are skipped, never passed silently."""
import json, pathlib, shutil, subprocess, sys
import pytest

ROOT = pathlib.Path(__file__).resolve().parents[1]
SITE = ROOT / "site"


def run(*a, **kw):
    return subprocess.run([str(x) for x in a], capture_output=True, text=True, cwd=ROOT, **kw)


def heatspan():
    try:
        import heatspan  # noqa: F401
        return [sys.executable, "-m", "heatspan.cli"]
    except ImportError:
        pytest.skip("HeatSpan not installed")


def test_level2_recompute_cell():
    lb = json.loads((SITE / "data/campaign/leaderboard.json").read_text())["rows"]
    r = next(x for x in lb if x.get("tesg") is not None)
    cfg = f"{r['model']}|{r['precision']}|{r['suite']}"
    p = run(sys.executable, "scripts/recompute_cell.py", "--site", "site", "--metric", "tesg", "--config", cfg)
    if "no scope column" in p.stdout + p.stderr:
        pytest.skip("site data built without the scope column")
    assert "MATCH" in p.stdout, p.stdout + p.stderr


def test_level3_replay_through_heatspan(tmp_path):
    hs = heatspan()
    sid = 497 if (SITE / "data/campaign/replay/s497.json.gz").exists() else None
    if sid is None:
        pytest.skip("session 497 replay not in this build")
    assert run(sys.executable, "scripts/replay_to_heatspan.py", "--session", sid, "--out", tmp_path).returncode == 0
    man = json.loads((SITE / "data/campaign/manifest.json").read_text())
    base = 43.6 if 43.6 in (man.get("baselines_observed_c") or [43.6]) else man["baselines_observed_c"][0]
    p = subprocess.run(hs + ["report", "--temps", tmp_path / "temps.csv", "--windows", tmp_path / "windows.csv", "--baseline-c", str(base), "--json", tmp_path / "report.json", "--no-color"], capture_output=True, text=True)
    assert p.returncode == 0, p.stderr
    c = run(sys.executable, "scripts/replay_to_heatspan.py", "--session", sid, "--out", tmp_path, "--check", tmp_path / "report.json")
    assert "MATCH" in c.stdout, c.stdout


def test_level4_example_log(tmp_path):
    hs = heatspan()
    d = SITE / "data/reproduce"
    p = subprocess.run(hs + ["report", "--temps", d / "example_temps.csv", "--windows", d / "example_windows.csv", "--baseline-c", "43.6", "--json", tmp_path / "r.json", "--no-color"], capture_output=True, text=True)
    assert p.returncode == 0, p.stderr
    got, want = json.loads((tmp_path / "r.json").read_text()), json.loads((d / "expected.json").read_text())
    for k in ("n_goals", "n_success", "exposure", "cycling", "cycling_goals_isolated"):
        assert got[k] == pytest.approx(want[k], rel=1e-9, abs=1e-9), k


def test_level1_integrity_command():
    cmd = "import json,hashlib,pathlib;m=json.load(open('site/data/campaign/manifest.json'));bad=[f for f,h in m['files'].items() if hashlib.sha256((pathlib.Path('site/data/campaign')/f).read_bytes()).hexdigest()!=h];print('all files match' if not bad else bad)"
    page = (SITE / "assets/js/phase3.js").read_text()
    assert cmd.replace("'", "\\'") in page, "the page shows a different command than the one tested"
    p = run(sys.executable, "-c", cmd)
    assert "all files match" in p.stdout, p.stdout + p.stderr
