#!/usr/bin/env python3
"""The workload's breadth for the page that explains the benchmark: one row per task category, from the analysis file.

  python3 scripts/build_categories.py --csv /path/to/catalog_categories.csv --site site

Publishes only the category, its number of tasks and one example (workflows and verification stay in the catalog); the
totals under the table are sums of the file's columns, never typed. Stops if a column is missing or a count is not a
whole number.
"""
import argparse
import csv
import json
import pathlib
import sys

NEED = ("category_label", "n_tasks", "example", "n_common_suite")


def build(src, site):
    with open(src, newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    if not rows or any(k not in rows[0] for k in NEED):
        sys.exit(f"STOP: {src} needs the columns {', '.join(NEED)}")
    try:
        out = [{"label": r["category_label"].strip(), "n": int(r["n_tasks"]), "example": r["example"].strip()} for r in rows]
        common = sum(int(r["n_common_suite"]) for r in rows)
    except ValueError as e:
        sys.exit(f"STOP: a count is not a whole number ({e})")
    if any(not r["label"] or r["n"] <= 0 for r in out):
        sys.exit("STOP: every category needs a label and at least one task")
    doc = {"categories": out, "tasks": sum(r["n"] for r in out), "common_suite": common}
    p = pathlib.Path(site) / "data" / "benchmark" / "categories.json"
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(doc, indent=1, ensure_ascii=False))
    print(f"categories: {len(out)} categories, {doc['tasks']} tasks, {common} in the common suite")
    return doc


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--csv", required=True)
    ap.add_argument("--site", default="site")
    a = ap.parse_args()
    build(a.csv, a.site)
