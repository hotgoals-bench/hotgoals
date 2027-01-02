#!/usr/bin/env python3
"""Site data for the Workload Catalog page, read from a released HotGoals workload catalog.

  python3 scripts/build_catalog.py --package /path/to/hotgoals-catalog-1.0.0.tar.gz --site site   (or an extracted folder)

The package is the only source: its manifest gives versions, fingerprint and the sha256 of every file, and each file
the page uses is checked against it before anything is written (a mismatch stops the build). Nothing is typed here.
Writes site/data/catalog/: manifest.json (versions, fingerprint, suites, downloads), index.json (one
light row per task version, for search and filters), tasks/<task_id>@<task_version>.json (the full entry), suites.json
(the package's suite registry, read by the submission validator).
"""
from __future__ import annotations

import argparse
import hashlib
import json
import pathlib
import shutil
import statistics
import sys

SCHEMAS = ("hgwc-task/2",)          # task schemas this page understands; a later one stops the build with a message


def sha(p):
    return hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()


def med(xs):
    xs = [x for x in xs if isinstance(x, (int, float))]
    return round(statistics.median(xs), 3) if xs else None


def light(t):
    """One row of index.json: what the list, the filters and the leaderboard's reproduce panel need."""
    M = t.get("measured") or []
    ck = t.get("checker") or {}
    turns = (t.get("input") or {}).get("turns") or []
    first = str(turns[0]) if turns else ""
    shares = [m.get("success_share") for m in M if m.get("success_share") is not None]
    return {
        "id": t["task_id"], "v": t["task_version"], "title": t.get("title"), "family": t.get("family"),
        "execution": t.get("execution"), "verification": t.get("verification"),
        "compat": t.get("campaign_compatibility"), "note": t.get("note") or "", "supersedes": t.get("supersedes"),
        "workflows": t.get("workflows") or [], "tools": t.get("tools") or [], "checker": ck.get("type") if ck else None,
        "turns": len(turns), "start": first[:160] + ("…" if len(first) > 160 else ""),
        "budget": t.get("budget") or {}, "source": (t.get("source") or {}).get("name"), "license": (t.get("source") or {}).get("license"),
        "setups": len(M), "goals": sum(int(m.get("goals") or 0) for m in M),
        "teg": med([m.get("teg") for m in M]), "tcg": med([m.get("tcg") for m in M]), "peak": med([m.get("peak_c") for m in M]),
        "energy": med([m.get("energy_j") for m in M]), "seconds": med([m.get("seconds") for m in M]),
        "share_lo": min(shares) if shares else None, "share_hi": max(shares) if shares else None,
        "m": [{k: m.get(k) for k in ("population", "machine_key", "machine", "setup", "engine", "workflow", "goals", "with_verdict",
                                      "successful", "success_share", "teg", "teg_p25", "teg_p75", "tcg", "peak_c", "energy_j",
                                      "seconds", "site_goals", "boundary")} for m in M],
    }


DOWNLOADS = (("The whole catalog (tar.gz)", None), ("catalog.jsonl", "catalog"), ("RULES.md", "RULES.md"),
             ("methods.json", "data/methods.json"))


def build(package, site):
    package, site = pathlib.Path(package), pathlib.Path(site)
    tarball = None
    if package.is_file():                          # the released tar.gz: read from a private copy, offered as it is
        import tarfile, tempfile
        tarball, tmp = package, pathlib.Path(tempfile.mkdtemp(prefix="hgcat_"))
        with tarfile.open(package) as tf:
            bad = [m.name for m in tf.getmembers() if not (m.isfile() or m.isdir()) or m.name.startswith("/") or ".." in pathlib.PurePosixPath(m.name).parts]
            if bad:
                sys.exit("STOP: the tar.gz holds entries that are not plain files inside it: %s" % ", ".join(bad[:4]))
            tf.extractall(tmp)
        tops = [d for d in tmp.iterdir() if d.is_dir()]
        package = tops[0] if len(tops) == 1 else tmp
    mp = next((p for p in (package / "hotgoals_workloads/data/manifest.json", package / "data/manifest.json") if p.exists()), None)
    if mp is None:
        sys.exit(f"STOP: no manifest.json in {package}")
    root = mp.parents[2] if mp.parent.parent.name == "hotgoals_workloads" else mp.parents[1]
    man = json.loads(mp.read_text())
    if man.get("task_schema") not in SCHEMAS:
        sys.exit(f"STOP: task schema {man.get('task_schema')!r} is not one this page reads ({', '.join(SCHEMAS)})")
    # every file the manifest lists must match its sha256 (the page uses catalog, schema and suites; all are checked)
    listed = {f["path"]: f["sha256"] for f in man.get("files") or []}
    bad = [p for p, h in listed.items() if not (root / p).exists() or sha(root / p) != h]
    if bad:
        sys.exit("STOP: %d package files differ from their manifest sha256, for example %s" % (len(bad), ", ".join(bad[:4])))
    for key in ("catalog", "schema"):
        if man.get(key) not in listed:
            sys.exit(f"STOP: manifest {key} {man.get(key)!r} is not among its checked files")
    rows = [json.loads(l) for l in (root / man["catalog"]).read_text(encoding="utf-8").splitlines() if l.strip()]
    seen, R = set(), []
    for t in rows:
        if t.get("schema") not in SCHEMAS:
            sys.exit(f"STOP: entry {t.get('task_id')} has schema {t.get('schema')!r}")
        k = f"{t['task_id']}@{t['task_version']}"
        if k in seen:
            sys.exit(f"STOP: {k} appears twice")
        seen.add(k)
        R.append(t)
    suites = json.loads((root / man["suite_registry"]).read_text())
    # the registry is written from the suite files, which the manifest checks; each entry must carry its suite's fingerprint
    fps = {k: (v or {}).get("fingerprint") for k, v in (man.get("suites") or {}).items()} if isinstance(man.get("suites"), dict) else {}
    for name, s in suites.items():
        if fps and fps.get(name.split(" ")[0]) != s.get("fingerprint"):
            sys.exit(f"STOP: suite {name!r} fingerprint {s.get('fingerprint')!r} differs from the manifest's {fps.get(name.split(' ')[0])!r}")
        missing = [x for x in s.get("tasks") or [] if x not in seen]
        if missing:
            sys.exit(f"STOP: suite {name!r} names tasks that are not in the catalog: {', '.join(missing[:5])}")
    out = site / "data" / "catalog"
    if out.exists():
        shutil.rmtree(out)
    (out / "tasks").mkdir(parents=True)
    for t in R:
        (out / "tasks" / f"{t['task_id']}@{t['task_version']}.json").write_text(json.dumps(t, ensure_ascii=False, separators=(",", ":")))
    index = [light(t) for t in R]
    (out / "index.json").write_text(json.dumps(index, ensure_ascii=False, separators=(",", ":")))
    (out / "suites.json").write_text(json.dumps(suites, indent=1))
    # downloads, served from this site: the tar.gz as released and the files it holds, each with its sha256
    dl, dd = [], out / "download"
    dd.mkdir()
    picks = [(label, tarball if path is None else root / (man["catalog"] if path == "catalog" else path)) for label, path in DOWNLOADS]
    picks += [("Suite file", root / v["file"]) for v in (man.get("suites") or {}).values() if isinstance(v, dict) and v.get("file")]
    for label, src in picks:
        if src is None or not pathlib.Path(src).exists():
            continue
        src = pathlib.Path(src)
        shutil.copyfile(src, dd / src.name)
        dl.append({"label": label if not label.startswith("Suite file") else "Suite file " + src.name, "file": "download/" + src.name,
                   "bytes": src.stat().st_size, "sha256": sha(src)})
    count = lambda k, v: sum(1 for t in R if t.get(k) == v)
    public = {
        "package": man.get("package"), "version": man.get("version"), "task_schema": man.get("task_schema"),
        "fingerprint": man.get("fingerprint"), "suites": fps or man.get("suites"), "catalog_path": man.get("catalog"),
        "downloads": dl,
        "counts": {"entries": len(R), "runnable_checked": sum(1 for t in R if t.get("execution") == "runnable" and t.get("verification") == "automatic"),
                   "runnable_heat_only": sum(1 for t in R if t.get("execution") == "runnable" and t.get("verification") != "automatic"),
                   "historical": count("execution", "historical"),
                   "matched": count("campaign_compatibility", "matched"), "modified": count("campaign_compatibility", "modified"),
                   "unestablished": count("campaign_compatibility", "unestablished")},
        "files_checked": len(listed),
    }
    (out / "manifest.json").write_text(json.dumps(public, indent=1))
    c = public["counts"]
    print(f"catalog {public['version']} ({public['task_schema']}): {c['entries']} entries, {c['runnable_checked']} run and check, "
          f"{c['runnable_heat_only']} run for heat only, {c['historical']} historical; {len(listed)} files match the manifest; "
          f"{len(suites)} suites; {len(dl)} downloads served from the site")
    return public


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--package", required=True, help="the released catalog tar.gz, or its extracted folder")
    ap.add_argument("--site", default="site")
    a = ap.parse_args()
    build(a.package, a.site)


if __name__ == "__main__":
    main()
