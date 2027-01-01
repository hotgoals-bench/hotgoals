#!/usr/bin/env python3
"""Replace internal machine and store names in the published pages with their public names.

  python3 scripts/sanitize_public.py --site site [--dry-run]

Runs in the release command before the build, so every manifest is written after it. The thermal pages, the suite files
and any other text file under site/ may carry the measurement machine's host or product code and the name of the
internal store the data was exported from; readers see "Desktop NVIDIA GB10" and "release store" instead. Values and
numbers are never touched. The campaign data folder is rebuilt by the release command and is left alone here.
"""
from __future__ import annotations

import argparse
import hashlib
import pathlib
import re

# the internal names are matched by hash (SHA-256, first 20 hex digits), so this public script does not spell them:
# MACHINE is the product code of the measurement machine, STORE the prefix of the internal store name
MACHINE, STORE = "a8dc14d7e273eeac3128", "96b19ea3513e06019bcc"
TOKEN = re.compile(r"(?:(?:Acer\s+Veriton|GB10\s*\(|store)\s*)?\b([A-Za-z0-9]+(?:-[A-Za-z0-9]+)*)\)?")


def _h(x):
    return hashlib.sha256(x.lower().encode()).hexdigest()[:20]


def _sub(m):
    w = m.group(1); parts = w.split("-")
    if _h(parts[0]) == MACHINE:
        return "Desktop NVIDIA GB10"
    if len(parts) >= 2 and _h("-".join(parts[:2])) == STORE:
        return "release store"
    return m.group(0)


def public(text):
    return TOKEN.sub(_sub, text)

TEXT = {".html", ".json", ".csv", ".txt", ".md", ".svg", ".js"}
SKIP = ("data/campaign/", "data/community/")


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--site", default="site")
    ap.add_argument("--extra", nargs="*", default=[], help="other public folders of the repository (e.g. suite)")
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    site = pathlib.Path(a.site)
    files = changed = 0
    paths = [(site, p) for p in sorted(site.rglob("*"))] + [(pathlib.Path(x), p) for x in a.extra if pathlib.Path(x).is_dir() for p in sorted(pathlib.Path(x).rglob("*"))]
    for base, p in paths:
        rel = p.relative_to(base).as_posix() if base == site else "extra/" + p.relative_to(base).as_posix()
        if not p.is_file() or p.suffix.lower() not in TEXT or rel.startswith(SKIP) or rel.startswith("assets/"):
            continue
        files += 1
        t = p.read_text(errors="surrogateescape")
        new = public(t)
        if new != t:
            changed += 1
            if not a.dry_run:
                p.write_text(new, errors="surrogateescape")
    print(f"public names: {changed} of {files} files {'would change' if a.dry_run else 'changed'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
