#!/usr/bin/env python3
"""Per goal thermal values of every session named in one or more parity files, for the parity check (gates G1 to G3).

Runs in the measurement platform's environment and opens the store read only. Values come from the platform's own
thermal accounting (the same goal rows the campaign export uses); this script only selects sessions and writes them.

Usage (from the site repository, platform on PYTHONPATH):
  PYTHONPATH=<platform> python3 scripts/export_goal_values.py --store STORE.db --parity P1.csv [P2.csv] --out goals.csv
         [--origin-with-fraction]
--origin-with-fraction counts times from the session start with its fraction of a second (the behaviour before the
whole UTC second origin), to measure how much a goal depends on where the 1 s cells start; no new run is needed.
"""
import argparse, csv, sys, time

import pandas as pd

from core.validation import thermal_account as ta
from core.validation import thermal_laws as tl


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--store", required=True)
    ap.add_argument("--parity", nargs="+", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--origin-with-fraction", action="store_true")
    a = ap.parse_args()
    if a.origin_with_fraction:
        ta._session = lambda conn, sid: ta.session_bounds(conn, sid)[:4]      # the origin before the UTC second grid
    keys = pd.concat([pd.read_csv(p, usecols=["trace_key", "goal_id"]) for p in a.parity], ignore_index=True)
    num = pd.to_numeric(keys["trace_key"], errors="coerce")
    sessions = sorted({int(s) for s in num.dropna()})
    other = keys[num.isna()]                         # traces keyed by goal (for example g1): no thermal session to account
    if len(other):
        print("goals with a goal keyed trace (no thermal session), not exported here: %d (keys like %s)"
              % (len(other), ", ".join(map(str, other["trace_key"].head(3)))))
    conn = tl.open_ro(a.store)
    rows, skipped, t0 = [], [], time.time()
    for sid in sessions:
        try:
            acc, info = ta.account(conn, sid, tl.runs_of_session(conn, sid), "goal")
        except ValueError as e:                     # a session the platform cannot bound is reported, never guessed
            skipped.append((sid, str(e)))
            continue
        for r in ta.goal_rows(acc, info, sid):
            rows.append(dict({k: (int(v) if isinstance(v, bool) else v) for k, v in r.items()}, session=sid))
    cols = list(dict.fromkeys(k for r in rows for k in r))
    with open(a.out, "w", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=cols)
        w.writeheader()
        for r in rows:
            w.writerow({k: ("" if r.get(k) is None else r.get(k)) for k in cols})
    print("sessions %d, goals %d, skipped %d, %.0f s" % (len(sessions), len(rows), len(skipped), time.time() - t0))
    for sid, why in skipped:
        print("  skipped session %s: %s" % (sid, why))
    return 0


if __name__ == "__main__":
    sys.exit(main())
