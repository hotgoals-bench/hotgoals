#!/usr/bin/env python3
"""Build the community results for the site from the submissions folder (docs/SUBMISSION.md).

  python3 scripts/build_community.py --submissions submissions --out site/data/community

Every submission is validated again here (the same strict check as on a pull request). Only submissions labelled
"recalculated" are published; "reproduced" is added when a second contributor, on the same accelerator, configuration
and suite, has a recalculated result within the tolerance below. Contact details are never published. Each published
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
    for d in sorted(p for p in src.glob("*") if p.is_dir()) if src.exists() else []:
        r = V.validate(d)
        if r["label"] != "recalculated":
            refused.append({"id": d.name, "reasons": r["reasons"][:5]})
            continue
        S = json.loads((d / "submission.json").read_text())
        S.get("contributor", {}).pop("contact", None)
        dst = out / d.name
        shutil.copytree(d, dst)
        (dst / "submission.json").write_text(json.dumps(S, indent=1))
        sha = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(dst.iterdir()) if p.is_file()}
        (dst / "SHA256SUMS.json").write_text(json.dumps(sha, indent=1))
        pub.append({"id": d.name, "label": "recalculated", "contributor": (S.get("contributor") or {}).get("name") or "anonymous",
                    "machine": S["machine"], "software": S["software"], "suite": S["suite"],
                    "measurement": {k: S["measurement"].get(k) for k in ("sensor", "sampling_s", "baseline_c", "heatspan_version")},
                    "results": r["recomputed"], "files": sorted(sha), "warnings": r["warnings"]})
    key = lambda x: (x["machine"]["accelerator"], x["software"]["model"], x["software"]["precision"], x["suite"]["name"], x["suite"]["workflow"])
    for x in pub:
        twins = [y for y in pub if y is not x and key(y) == key(x) and y["contributor"] != x["contributor"] and similar(x, y)]
        if twins:
            x["label"], x["reproduced_by"] = "reproduced", [y["id"] for y in twins]
    idx = {"built": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M UTC"), "tolerance": TOL,
           "submissions": pub, "not_published": len(refused)}
    (out / "index.json").write_text(json.dumps(idx, indent=1))
    print(f"community: {len(pub)} published ({sum(x['label'] == 'reproduced' for x in pub)} reproduced), {len(refused)} refused")
    for x in refused:
        print(f"  refused {x['id']}: {'; '.join(x['reasons'])}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
