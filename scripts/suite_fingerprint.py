"""Suite fingerprint: the first 12 hex digits of the SHA-256 of the canonical JSON of the five suite files, computed
exactly as make_suite.py computes it.

  python3 scripts/suite_fingerprint.py                      check: suite/VERSION and site/data/suite/version.json
                                                            match the files, and the site copies equal suite/
  python3 scripts/suite_fingerprint.py --git REV            fingerprint of the suite files at a past commit
  python3 scripts/suite_fingerprint.py --write --version V --note TEXT
                                                            write VERSION, version.json and one CHANGELOG line
"""
import argparse
import datetime
import hashlib
import json
import pathlib
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
PARTS = ("tasks.json", "setups.json", "harness.json", "rules.json", "rubrics.json")


def fingerprint(load):
    """load(name) -> parsed file or None; the same canonical form as make_suite.py."""
    parts = {k: load(k) for k in PARTS}
    canon = json.dumps(parts, sort_keys=True, separators=(",", ":")).encode()
    return hashlib.sha256(canon).hexdigest()[:12], parts


def from_folder(folder):
    folder = pathlib.Path(folder)
    return lambda k: json.loads((folder / k).read_text()) if (folder / k).exists() else None


def from_git(rev, root=ROOT):
    def load(k):
        p = subprocess.run(["git", "-C", str(root), "show", "%s:suite/%s" % (rev, k)], capture_output=True, text=True)
        return json.loads(p.stdout) if p.returncode == 0 else None
    return load


def read_version(folder):
    out = {}
    for line in (pathlib.Path(folder) / "VERSION").read_text().splitlines():
        if line.startswith("HotGoals Suite v"):
            out["suite"] = line.split("Suite ", 1)[1].strip()
        elif " " in line:
            k, v = line.split(" ", 1)
            out[k] = v.strip()
    return out


def check(root=ROOT):
    """Problems as text; empty when the published fingerprint, the files and the site copies agree."""
    root = pathlib.Path(root)
    suite, site = root / "suite", root / "site/data/suite"
    fp, parts = fingerprint(from_folder(suite))
    errs = []
    v = read_version(suite)
    if v.get("fingerprint") != fp:
        errs.append("suite/VERSION says %s, the files give %s" % (v.get("fingerprint"), fp))
    if (site / "version.json").exists():
        sv = json.loads((site / "version.json").read_text())
        if sv.get("fingerprint") != fp:
            errs.append("site/data/suite/version.json says %s, the files give %s" % (sv.get("fingerprint"), fp))
        if sv.get("suite") != v.get("suite"):
            errs.append("site version %s differs from suite/VERSION %s" % (sv.get("suite"), v.get("suite")))
    for k in PARTS:
        a, b = suite / k, site / k
        if a.exists() and (not b.exists() or json.loads(a.read_text()) != json.loads(b.read_text())):
            errs.append("site/data/suite/%s differs from suite/%s" % (k, k))
    return errs


def write(root, version, note):
    root = pathlib.Path(root)
    suite, site = root / "suite", root / "site/data/suite"
    fp, parts = fingerprint(from_folder(suite))
    nt, ns = len(parts["tasks.json"] or []), len(parts["setups.json"] or [])
    (suite / "VERSION").write_text("HotGoals Suite v%s\nfingerprint %s\ntasks %d\nsetups %d\n" % (version, fp, nt, ns))
    site.mkdir(parents=True, exist_ok=True)
    for k in PARTS:
        if (suite / k).exists():
            (site / k).write_text((suite / k).read_text())
    (site / "version.json").write_text(json.dumps({"suite": "v%s" % version, "fingerprint": fp, "tasks": nt, "setups": ns}))
    log = suite / "CHANGELOG.md"
    head = "" if log.exists() else "# HotGoals Suite changelog\n\n"
    with open(log, "a", encoding="utf-8") as fh:
        fh.write(head + "- v%s · fingerprint %s · %s: %s\n" % (version, fp, datetime.date.today().isoformat(), note))
    return fp


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--git", help="print the fingerprint of the suite files at this commit")
    ap.add_argument("--write", action="store_true")
    ap.add_argument("--version")
    ap.add_argument("--note")
    a = ap.parse_args()
    if a.git:
        print("%s %s" % (a.git, fingerprint(from_git(a.git))[0]))
        return 0
    if a.write:
        if not (a.version and a.note):
            sys.exit("--write needs --version and --note")
        print("HotGoals Suite v%s · fingerprint %s" % (a.version, write(ROOT, a.version, a.note)))
    errs = check(ROOT)
    for e in errs:
        print("FAIL: " + e)
    print("suite fingerprint: %s" % ("ok" if not errs else "%d problem(s)" % len(errs)))
    return 1 if errs else 0


if __name__ == "__main__":
    sys.exit(main())
