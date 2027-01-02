"""The 'Run it on your machine' path: record, mark goals, baseline, HeatSpan report. Runs on a fake sensor."""
import csv, json, os, shutil, subprocess, sys, time
from pathlib import Path
import pytest

ROOT = Path(__file__).resolve().parents[1]
REC = ROOT / "scripts" / "hotgoals_record.py"
sys.path.insert(0, str(ROOT / "scripts"))
import hotgoals_record as H  # noqa: E402


def run(*a, **k):
    return subprocess.run([sys.executable, str(REC), *a], capture_output=True, text=True, check=True, **k)


def test_record_reads_hottest_zone(tmp_path):
    for i, (v, t) in enumerate([(41000, "cpu"), (55500, "gpu"), (0, "off")]):
        d = tmp_path / f"thermal_zone{i}"; d.mkdir()
        (d / "temp").write_text(str(v)); (d / "type").write_text(t)
    out = tmp_path / "temps.csv"
    run("record", "--out", str(out), "--seconds", "2.2", "--interval", "1", "--source", "sysfs", "--pattern", str(tmp_path / "thermal_zone*/temp"))
    rows = list(csv.DictReader(open(out)))
    assert len(rows) >= 2 and rows[0]["temp_c"] == "55.50" and rows[0]["zone"] == "gpu"


def test_goal_windows(tmp_path):
    w = tmp_path / "windows.csv"
    run("goal", "start", "g1", "--windows", str(w)); time.sleep(0.05)
    run("goal", "end", "g1", "--success", "1", "--windows", str(w))
    r = list(csv.DictReader(open(w)))[0]
    assert r["id"] == "g1" and float(r["end_s"]) > float(r["start_s"]) and r["kind"] == "goal" and r["success"] == "1"
    with pytest.raises(subprocess.CalledProcessError):
        run("goal", "end", "never", "--windows", str(w))


def test_baseline_matches_numpy_rule(tmp_path):
    np = pytest.importorskip("numpy")
    t = tmp_path / "temps.csv"; w = tmp_path / "windows.csv"
    vals = [44 + (i * 37 % 11) / 10 for i in range(700)]
    with open(t, "w") as f:
        f.write("time_s,temp_c\n" + "".join(f"{i},{v:.2f}\n" for i, v in enumerate(vals)))
    w.write_text("id,start_s,end_s,kind,success\ng1,600,650,goal,1\n")
    b, n = H.baseline(str(t), str(w))
    assert n == 600 and abs(b - float(np.percentile([round(v, 2) for v in vals[:600]], 25))) < 1e-9


def test_end_to_end_with_heatspan(tmp_path):
    hs = shutil.which("heatspan")
    if not hs:
        pytest.skip("HeatSpan not installed (pip install git+https://github.com/hotgoals-bench/heatspan@dc4b48c)")
    src = ROOT / "site" / "data" / "reproduce"
    exp = json.loads((src / "expected.json").read_text())
    b, _ = H.baseline(str(src / "example_temps.csv"), str(src / "example_windows.csv"))
    out = tmp_path / "r.json"
    subprocess.run([hs, "report", "--temps", str(src / "example_temps.csv"), "--windows", str(src / "example_windows.csv"),
                    "--baseline-c", f"{b:.2f}", "--json", str(out)], check=True, capture_output=True)
    assert json.loads(out.read_text())["n_goals"] == exp["n_goals"]


def test_site_copy_is_the_tested_script():
    assert (ROOT / "site/data/reproduce/hotgoals_record.py").read_bytes() == REC.read_bytes()


def test_page_commands_match_cli():
    page = (ROOT / "site/assets/js/phase3.js").read_text()
    # the page names the file formats and the pinned HeatSpan, and no recorder commands (no temperature readers are published)
    for c in ["time_s,temp_c", "id,start_s,end_s,kind,success", "25th percentile", "dc4b48c", "heatspan report"]:
        assert c in page, c
    assert "hotgoals_record.py" not in page
