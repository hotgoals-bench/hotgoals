#!/usr/bin/env python3
"""Bring the characterization manifest (site/data/manifest.json) back in line with its files, only when no value changed.

A file may differ from the manifest only because a later commit rewrote its bytes without changing a value (for
example NaN written as null so browsers can parse it). This script proves that before it rehashes anything:
for each file whose SHA-256 differs, it finds in the git history the version whose bytes match the manifest, parses
both (NaN accepted in the old one), and compares every value, treating NaN and null as the same missing value.
Only when they are identical does it write the new hash and a note of the reason into the manifest.

  python3 scripts/characterisation_manifest.py            # report only
  python3 scripts/characterisation_manifest.py --write    # rehash the files proven unchanged
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import pathlib
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
MAN = ROOT / "site/data/manifest.json"


def norm(x):
    if isinstance(x, float) and math.isnan(x):
        return None
    if isinstance(x, list):
        return [norm(v) for v in x]
    if isinstance(x, dict):
        return {k: norm(v) for k, v in x.items()}
    return x


def history_version(rel, sha):
    revs = subprocess.run(["git", "-C", str(ROOT), "log", "--format=%H", "--", rel], capture_output=True, text=True).stdout.split()
    for r in revs:
        b = subprocess.run(["git", "-C", str(ROOT), "show", f"{r}:{rel}"], capture_output=True).stdout
        if b and hashlib.sha256(b).hexdigest() == sha:
            return r, b
    return None, None


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--write", action="store_true")
    a = ap.parse_args()
    m = json.loads(MAN.read_text())
    changed, proven, unproven = 0, [], []
    for f in m["files"]:
        p = ROOT / "site" / f["path"]
        if not p.exists():
            unproven.append((f["path"], "missing"))
            continue
        now = p.read_bytes()
        if hashlib.sha256(now).hexdigest() == f["sha256"]:
            continue
        changed += 1
        rel = str(p.relative_to(ROOT))
        rev, old = history_version(rel, f["sha256"])
        if old is None:
            unproven.append((f["path"], "no version in the history matches the manifest"))
            continue
        if not f["path"].endswith(".json"):
            unproven.append((f["path"], "not JSON: values cannot be compared"))
            continue
        same = norm(json.loads(old)) == norm(json.loads(now))
        (proven if same else unproven).append((f["path"], f"matches commit {rev[:7]} value for value" if same else f"values differ from commit {rev[:7]}"))
        if same and a.write:
            f["sha256"] = hashlib.sha256(now).hexdigest()
            m.setdefault("rehashed", []).append({"path": f["path"], "reason": "bytes rewritten without changing a value (missing values written as null); proven against the hashed version", "from_commit": rev[:7]})
    for x, why in proven:
        print(f"  unchanged values: {x} ({why})")
    for x, why in unproven:
        print(f"  NOT PROVEN: {x} ({why})")
    if a.write and proven and not unproven:
        MAN.write_text(json.dumps(m, indent=1))
        print(f"rehashed {len(proven)} file(s) in {MAN.relative_to(ROOT)}")
    elif a.write and unproven:
        print("nothing written: at least one file differs in value or cannot be proven")
    print(f"{changed} file(s) differ from the manifest; {len(proven)} proven unchanged in value")
    return 1 if unproven else 0


if __name__ == "__main__":
    sys.exit(main())
