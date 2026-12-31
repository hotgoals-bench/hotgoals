"""One public verdict rule for every page and count (package A).

Precedence: reviewed correction, then the stored verifier assessment, then no verdict.
- A reviewed correction is either in the store (success_assessed_by starts with "manual:") or in a corrections file
  (goal_id, corrected pass or fail) for goals whose correction never reached the store.
- The stored assessment is goal_execution.success_assessed (1 pass, 0 fail, NULL none).
- goal_execution.success and the attempt outcome never establish correctness: a goal can carry success 1 and no
  assessment (no verdict).
"""
import csv

PASS, FAIL, NONE = "pass", "fail", "no_verdict"


def _word(v):
    """1, 0 or None (or 'pass'/'fail' text) as pass, fail or None."""
    if v is None or v == "":
        return None
    if isinstance(v, str):
        v = v.strip().lower()
        return PASS if v in ("pass", "1", "true") else FAIL if v in ("fail", "0", "false") else None
    return PASS if int(v) == 1 else FAIL


class Verdicts:
    """Resolved verdict per goal id."""

    def __init__(self, stored, reviewed):
        self.stored = stored        # goal_id -> (success_assessed, success_assessed_by)
        self.reviewed = reviewed    # goal_id -> pass or fail, from a corrections file

    def row(self, gid):
        """Public verdict columns of one goal."""
        value, by = self.stored.get(gid, (None, None))
        stored = _word(value)
        if gid in self.reviewed:
            reviewed, source = self.reviewed[gid], "reviewed correction (file)"
        elif (by or "").startswith("manual:"):
            reviewed, source = stored, "reviewed correction (store)"
        else:
            reviewed, source = None, "verifier"
        resolved = reviewed if reviewed is not None else stored
        return {"stored_verdict": stored or "", "reviewed_verdict": reviewed or "", "resolved_verdict": resolved or NONE,
                "verdict_source": source if resolved else "none", "with_verdict": 1 if resolved else 0,
                "verified": 1 if resolved == PASS else 0}


def read_corrections(path):
    """goal_id -> pass or fail from a corrections CSV (columns goal_id and corrected)."""
    out = {}
    if not path:
        return out
    with open(path, newline="") as fh:
        for r in csv.DictReader(fh):
            w = _word(r.get("corrected"))
            if w:
                out[int(r["goal_id"])] = w
    return out


def resolve_verdicts(conn, corrections=None):
    """Verdicts from a read only store connection and an optional corrections file."""
    stored = {int(g): (v, by) for g, v, by in
              conn.execute("SELECT goal_id, success_assessed, success_assessed_by FROM goal_execution")}
    return Verdicts(stored, read_corrections(corrections))
