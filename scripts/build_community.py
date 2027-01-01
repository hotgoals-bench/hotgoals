#!/usr/bin/env python3
"""Build the community results for the site from the submissions folder (docs/SUBMISSION.md).

  python3 scripts/build_community.py --submissions submissions --out site/data/community

Every submission is validated again here (the same strict check as on a pull request). Only submissions labeled
"recalculated" are published; "within tolerance" is added when another recalculated submission with the same comparable
method (accelerator, model and revision, precision, engine, suite name, version and workflow, sensor and sampling) and
different recordings (no shared temperature file hash) lies within the tolerance below. This is agreement, not proof of
independence: provenance is not established by different names. A contact field is refused by the validator. Each published
folder is copied with a SHA-256 list so anyone can check what they download.
"""
from __future__ import annotations

import argparse
import datetime
import hashlib
import json
import pathlib
import shutil
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import hotgoals_validate as V  # noqa: E402

TOL = {"tesg": 0.25, "tcsg": 0.25, "success_rate_points": 5.0}


def similar(a, b):
    ra, rb = a["results"], b["results"]
    for k in ("tesg", "tcsg"):
        x, y = ra.get(k), rb.get(k)
        if x is None or y is None or abs(x - y) > TOL[k] * max(abs(x), abs(y)):
            return False
    return abs(100 * (ra["success_rate"] - rb["success_rate"])) <= TOL["success_rate_points"]


ALLOWED_EXT = {".json", ".csv"}
MAX_BYTES = 50_000_000


def sha256(p):
    return hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()


def named_files(S):
    """The only files a submission may carry: submission.json, the verdicts file and each session's three files."""
    n = ["submission.json", str(S.get("verdicts") or "verdicts.csv")]
    for x in S.get("sessions") or []:
        n += [str(x.get(k)) for k in ("temps", "windows", "report") if x.get(k)]
    return list(dict.fromkeys(n))


def safety(d):
    """Refuse links, paths leaving the folder, other file types, oversized files and files the submission does not name."""
    R = []
    for p in d.rglob("*"):
        rel = p.relative_to(d)
        if p.is_symlink():
            R.append(f"{rel}: symbolic links are not accepted")
        elif p.is_dir():
            R.append(f"{rel}: subfolders are not accepted")
        elif p.suffix.lower() not in ALLOWED_EXT:
            R.append(f"{rel}: only .json and .csv files are accepted")
        elif p.stat().st_size > MAX_BYTES:
            R.append(f"{rel}: larger than {MAX_BYTES // 1_000_000} MB")
    if R:
        return R
    try:
        S = json.loads((d / "submission.json").read_text())
    except (OSError, ValueError):
        return []                                           # the validator reports it
    for n in named_files(S):
        q = (d / n)
        if ".." in pathlib.Path(n).parts or pathlib.Path(n).is_absolute() or q.resolve().parent != d.resolve():
            R.append(f"{n}: a named file must sit directly in the submission folder")
    extra = sorted({p.name for p in d.iterdir()} - set(named_files(S)))
    if extra:
        R.append(f"files the submission does not name: {', '.join(extra[:5])}")
    return R


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--submissions", default="submissions")
    ap.add_argument("--out", default="site/data/community")
    a = ap.parse_args()
    src, out = pathlib.Path(a.submissions), pathlib.Path(a.out)
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    pub, refused = [], []
    seen_rec = {}                                           # temperature file hash -> first submission that used it
    for d in sorted(p for p in src.glob("*") if p.is_dir() and not p.is_symlink()) if src.exists() else []:
        bad = safety(d)
        if bad:
            refused.append({"id": d.name, "reasons": bad[:5]})
            continue
        r = V.validate(d)
        if r["label"] != "recalculated":
            refused.append({"id": d.name, "reasons": r["reasons"][:5]})
            continue
        S = json.loads((d / "submission.json").read_text())
        names = named_files(S)
        hashes = [sha256(d / x["temps"]) for x in S["sessions"]]
        dup = [seen_rec[h] for h in hashes if h in seen_rec]
        if dup:
            refused.append({"id": d.name, "reasons": [f"a temperature file identical to one in {dup[0]} was already submitted"]})
            continue
        for x in S["sessions"]:
            seen_rec.setdefault(sha256(d / x["temps"]), d.name)
        dst = out / d.name
        dst.mkdir(parents=True)
        for n in names:                                    # only the files the submission names, never anything else
            shutil.copyfile(d / n, dst / n)
        sha = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(dst.iterdir()) if p.is_file()}
        (dst / "SHA256SUMS.json").write_text(json.dumps(sha, indent=1))
        pub.append({"id": d.name, "label": "recalculated", "contributor": (S.get("contributor") or {}).get("name") or "anonymous",
                    "machine": S["machine"], "software": S["software"], "suite": S["suite"],
                    "measurement": {k: S["measurement"].get(k) for k in ("sensor", "sampling_s", "baseline_c", "heatspan_version")},
                    "results": r["recomputed"], "files": sorted(sha), "warnings": r["warnings"],
                    "recording_sha": sorted(v for k, v in sha.items() if k.endswith("_temps.csv"))})
    key = lambda x: (x["machine"]["accelerator"], x["software"]["model"], x["software"].get("model_revision"), x["software"]["precision"],
                     x["software"]["engine"], x["suite"]["name"], x["suite"].get("version"), x["suite"]["workflow"],
                     x["measurement"].get("sensor"), x["measurement"].get("sampling_s"))
    for x in pub:
        twins = [y for y in pub if y is not x and key(y) == key(x) and not (set(x["recording_sha"]) & set(y["recording_sha"])) and similar(x, y)]
        if twins:
            x["label"], x["within_tolerance_of"] = "within tolerance", [y["id"] for y in twins]
    for x in pub:
        x.pop("recording_sha", None)
    idx = {"built": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M UTC"), "tolerance": TOL,
           "submissions": pub, "not_published": len(refused)}
    (out / "index.json").write_text(json.dumps(idx, indent=1))
    print(f"community: {len(pub)} published ({sum(x['label'] == 'within tolerance' for x in pub)} within tolerance of another), {len(refused)} refused")
    for x in refused:
        print(f"  refused {x['id']}: {'; '.join(x['reasons'])}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
