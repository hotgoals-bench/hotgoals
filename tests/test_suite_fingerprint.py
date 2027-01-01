"""The published suite fingerprint must follow its files: a changed suite file without a new fingerprint fails."""
import json
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import suite_fingerprint as sf  # noqa: E402


def test_published_fingerprint_matches_the_files():
    assert sf.check(ROOT) == []


def _copy(tmp_path):
    for sub in ("suite", "site/data/suite"):
        shutil.copytree(ROOT / sub, tmp_path / sub)
    return tmp_path


def test_changed_file_without_new_fingerprint_fails(tmp_path):
    root = _copy(tmp_path)
    h = json.loads((root / "suite/harness.json").read_text())
    h["workflows"]["linear"] += " (edited)"
    (root / "suite/harness.json").write_text(json.dumps(h))
    errs = sf.check(root)
    assert any("suite/VERSION says" in e for e in errs) and any("differs from suite/harness.json" in e for e in errs)


def test_write_restores_agreement(tmp_path):
    root = _copy(tmp_path)
    (root / "suite/rules.json").write_text(json.dumps({"x": {"type": "contains", "expected": "y"}}))
    fp = sf.write(root, "9.9.9", "test")
    assert sf.check(root) == [] and sf.read_version(root / "suite")["fingerprint"] == fp
    assert "v9.9.9 · fingerprint %s" % fp in (root / "suite/CHANGELOG.md").read_text()
