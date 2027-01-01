"""Task categories on the benchmark page: three columns published, totals summed from the file, a broken file refused."""
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
HEAD = "category_label,n_tasks,workflows,verification,n_common_suite,example\n"


def run(tmp, text):
    (tmp / "c.csv").write_text(text)
    return subprocess.run([sys.executable, str(ROOT / "scripts/build_categories.py"), "--csv", str(tmp / "c.csv"), "--site", str(tmp / "site")],
                          capture_output=True, text=True)


def test_only_three_columns_and_summed_totals(tmp_path):
    p = run(tmp_path, HEAD + "Reasoning,7,both,verified,5,Solve a word problem\nCode,9,both,\"verified (7); none (2)\",5,\"Fix a function, then test it\"\n")
    assert p.returncode == 0, p.stderr
    d = json.loads((tmp_path / "site/data/benchmark/categories.json").read_text())
    assert d["tasks"] == 16 and d["common_suite"] == 10
    assert d["categories"][1] == {"label": "Code", "n": 9, "example": "Fix a function, then test it"}
    assert all(set(c) == {"label", "n", "example"} for c in d["categories"])      # workflows and verification are not published


def test_missing_column_or_bad_count_stops(tmp_path):
    assert run(tmp_path, "category_label,n_tasks,example\nA,1,x\n").returncode != 0
    assert run(tmp_path, HEAD + "A,many,both,x,0,y\n").returncode != 0
