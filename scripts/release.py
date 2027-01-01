#!/usr/bin/env python3
"""One command for a release: export, build with every gate, anonymity, tests, headless check, report.

  python3 scripts/release.py                      # uses ~/hotgoals_release.yaml
  python3 scripts/release.py --config FILE --skip-headless

The configuration lives outside the repository (it holds machine paths, which never enter the public repo):

  store_db: /path/to/store.db           # optional: re-export the observation levels from the store (read only)
  levels_dir: /path/to/levels            # written by the export, read by the build
  goals: /path/to/goals_campaign.csv
  replays: /path/to/replays
  values: /path/to/values.tex
  bench: /path/to/campaign_bench_table.csv
  scope: /path/to/cost_scope.csv
  interrupted: /path/to/guard_stopped_goals.csv
  characterisation: /path/to/char_export        # the analysis export of the characterization studies (final method)
  catalog_categories: /path/to/catalog_categories.csv   # task categories for the page that explains the benchmark
  workloads: /path/to/hotgoals-workloads         # the extracted workload package, for the Workload Catalog page
  workloads_url: https://github.com/...          # optional: set only once the package repository is public (turns the download buttons on)
  headless_python: /path/to/venv/bin/python   # a Python with playwright, for the 2 theme check of every route

Stops at the first failure. Publishing is automatic: a push to main runs the submissions workflow, which rebuilds the
community results and publishes site/ to the gh-pages branch. Writes the release report to ~/hotgoals_release_report.md, outside the repository, so it is never committed.
"""
from __future__ import annotations

import argparse
import datetime
import json
import pathlib
import subprocess
import sys

import yaml

ROOT = pathlib.Path(__file__).resolve().parent.parent
REPORT = pathlib.Path.home() / "hotgoals_release_report.md"


def run(step, cmd, log):
    print(f"\n== {step}\n$ {' '.join(str(c) for c in cmd)}", flush=True)
    p = subprocess.run([str(c) for c in cmd], cwd=ROOT, capture_output=True, text=True)
    out = (p.stdout + p.stderr).strip()
    print(out[-4000:])
    tail = [l for l in out.splitlines() if l.strip()][-3:]
    log.append({"step": step, "ok": p.returncode == 0, "tail": tail})
    if p.returncode != 0:
        report(log, failed=step)
        sys.exit(f"\nRELEASE STOPPED at: {step}")
    return out


def report(log, failed=None):
    man = ROOT / "site/data/campaign/manifest.json"
    m = json.loads(man.read_text()) if man.exists() else {}
    lines = ["# Release report", "", f"- built: {datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%d %H:%M UTC')}",
             f"- release: {m.get('release')}", f"- HeatSpan: {m.get('heatspan_version')} (parameters {str(m.get('heatspan_param_hash') or '')[:12]})",
             f"- files in the manifest: {len(m.get('files') or {})}", f"- result: {'STOPPED at ' + failed if failed else 'all steps passed'}", "", "## Gates written by the build", ""]
    for g in m.get("gates") or []:
        lines.append(f"- **{g['id']} {g['name']}**: {'passed' if g.get('pass') else ('not in this build' if g.get('optional') else 'FAILED')} ({g.get('detail', '')})")
    lines += ["", "## Steps", ""]
    for s in log:
        lines.append(f"- {'passed' if s['ok'] else 'FAILED'}: {s['step']}")      # step names only: tool output can hold paths
    REPORT.write_text("\n".join(lines) + "\n")
    print(f"\nwrote {REPORT} (outside the repository, never committed)")


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--config", default=str(pathlib.Path.home() / "hotgoals_release.yaml"))
    ap.add_argument("--skip-headless", action="store_true")
    ap.add_argument("--no-git", action="store_true", help="skip the git history part of the anonymity check")
    a = ap.parse_args()
    cfg = yaml.safe_load(pathlib.Path(a.config).read_text())
    py, log = sys.executable, []
    run("public names in the published pages (machine and store codes)", [py, "scripts/sanitize_public.py", "--site", "site", "--extra", "suite", "conformance", "docs"], log)
    if cfg.get("store_db"):
        run("export the observation levels (read only)", [py, "scripts/export_calls.py", "--db", cfg["store_db"], "--site", "site", "--out", cfg["levels_dir"]], log)
    build = [py, "scripts/build_campaign_data.py", "--goals", cfg["goals"], "--replays", cfg["replays"], "--values", cfg["values"], "--bench", cfg["bench"],
             "--scope", cfg["scope"], "--interrupted", cfg["interrupted"]]
    if cfg.get("levels_dir"):
        build += ["--levels", cfg["levels_dir"]]
    if cfg.get("characterisation"):
        build += ["--boundaries", str(pathlib.Path(cfg["characterisation"]) / "boundaries.json")]
    run("build the site data with every gate", build, log)
    if cfg.get("characterisation"):
        run("characterization studies from the final export (its parity refuses on any difference)", [py, "scripts/build_characterisation.py", "--export", cfg["characterisation"], "--site", "site"], log)
    if cfg.get("catalog_categories"):
        run("task categories for the benchmark page", [py, "scripts/build_categories.py", "--csv", cfg["catalog_categories"], "--site", "site"], log)
    if cfg.get("workloads"):
        run("workload catalog from the package (every file checked against its manifest)", [py, "scripts/build_catalog.py", "--package", cfg["workloads"], "--site", "site"]
            + (["--url", cfg["workloads_url"]] if cfg.get("workloads_url") else []) + (["--ref", cfg["workloads_ref"]] if cfg.get("workloads_ref") else []), log)
    run("anonymity and gate check", [py, "scripts/check_release.py"] + (["--no-git"] if a.no_git else []), log)
    run("tests", [py, "-m", "pytest", "-q", "tests/test_site_static.py", "tests/test_reproduce.py", "tests/test_run_local.py", "tests/test_export_calls.py", "tests/test_validate_submission.py", "tests/test_characterisation.py", "tests/test_suite_fingerprint.py", "tests/test_catalog.py", "tests/test_categories.py"], log)
    if not a.skip_headless and cfg.get("headless_python"):
        run("every route in both themes (headless)", [cfg["headless_python"], "tests/test_site.py", "site"], log)
    if pathlib.Path(ROOT / "submissions").exists():
        run("community results (every submission re-validated)", [py, "scripts/build_community.py", "--submissions", "submissions", "--out", "site/data/community"], log)
    report(log)
    print("\nRELEASE READY: commit and push to main; the publishing job puts site/ on GitHub Pages by itself.")


if __name__ == "__main__":
    main()
