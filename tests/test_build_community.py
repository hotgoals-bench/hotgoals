"""Community build safety: only named .json and .csv files are published; links, extra pages and subfolders are refused."""
import json, os, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def run(src, out):
    p = subprocess.run([sys.executable, str(ROOT / "scripts/build_community.py"), "--submissions", str(src), "--out", str(out)], capture_output=True, text=True)
    assert p.returncode == 0, p.stdout + p.stderr
    return json.loads((out / "index.json").read_text())


def folder(base, name):
    d = base / name; d.mkdir(parents=True)
    (d / "submission.json").write_text(json.dumps({"schema": "hotgoals-submission/1", "sessions": [{"id": "s1", "temps": "s1_temps.csv", "windows": "s1_windows.csv", "report": "s1_report.json"}]}))
    for n in ("s1_temps.csv", "s1_windows.csv", "verdicts.csv"):
        (d / n).write_text("a,b\n1,2\n")
    (d / "s1_report.json").write_text("{}")
    return d


def test_extra_page_link_and_subfolder_are_refused(tmp_path):
    src = tmp_path / "submissions"
    (folder(src, "page") / "index.html").write_text("<script>alert(1)</script>")
    secret = tmp_path / "outside.csv"; secret.write_text("private\n")
    os.symlink(secret, folder(src, "link") / "extra.csv")
    (folder(src, "sub") / "nested").mkdir()
    idx = run(src, tmp_path / "out")
    assert idx["submissions"] == [] and idx["not_published"] == 3
    assert not (tmp_path / "out" / "page").exists() and not (tmp_path / "out" / "link").exists()
