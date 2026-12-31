#!/usr/bin/env python3
"""Export the lower observation levels of the released campaign goals from an experiment store (read only).

Levels 3 to 6 of the measurement protocol, for every goal in the released goal file:
  attempts.csv           attempt id, number, outcome, start and end
  agent_phases.csv       planning, execution, waiting and synthesis spans, and tool events, as the harness recorded them
  model_calls.csv        one row per model call: start, first and last token, tokens, TTFT, TPOT, decode time, status
  inference_phases.csv   queue, prefill and decode spans per call where engine timings were recorded

Every time is given twice: in seconds on the session replay clock (the clock of the released 1 s traces and goal
windows), and in seconds from the goal's dispatch. The replay clock is anchored per goal: the first attempt's start in
the store equals the goal window start in the released goal file.

Nothing private leaves the store: no prompts, responses, tool arguments, tool results, payload hashes, paths, host
names or run identifiers. Run, interaction and span ids are replaced by sequence numbers within each goal.

The store is opened read only and immutable (no lock files), so a frozen snapshot is never touched:
  python3 scripts/export_calls.py --db /path/to/store.db --site site --out /tmp/levels
"""
from __future__ import annotations

import argparse
import csv
import json
import pathlib
import sqlite3
import sys

COLS = {
    "attempts.csv": ["session", "goal_id", "attempt", "outcome", "t0", "t1", "rel_t0", "rel_t1"],
    "agent_phases.csv": ["session", "goal_id", "attempt", "seq", "phase", "event_type", "tool_name", "tool_success", "t0", "t1", "rel_t0", "rel_t1"],
    "model_calls.csv": ["session", "goal_id", "attempt", "call", "step_index", "t0", "t_first_token", "t1", "rel_t0", "rel_t1",
                        "prompt_tokens", "completion_tokens", "cached_tokens", "ttft_ms", "tpot_ms", "decode_ms", "total_time_ms",
                        "engine_queue_ms", "engine_prefill_active_ms", "engine_decode_active_ms", "status", "finish_reason", "ttft_null_reason"],
    "inference_phases.csv": ["session", "goal_id", "attempt", "call", "phase", "t0", "t1", "rel_t0", "rel_t1", "active_ms", "source"],
}


def connect(db):
    uri = f"file:{pathlib.Path(db).resolve()}?mode=ro&immutable=1"
    con = sqlite3.connect(uri, uri=True)
    con.row_factory = sqlite3.Row
    return con


def cols_of(con, table):
    return {r[1] for r in con.execute(f"PRAGMA table_info({table})")}


def r3(x):
    return None if x is None else round(float(x), 3)


def export(con, goals, out):
    """goals: dicts with id, session, t0 (replay seconds of the goal window start)."""
    out = pathlib.Path(out)
    out.mkdir(parents=True, exist_ok=True)
    li_cols, ps_ok = cols_of(con, "llm_interactions"), "engine_phase_spans" in {r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    opt = lambda c: f"li.{c}" if c in li_cols else f"NULL AS {c}"
    rows = {k: [] for k in COLS}
    counts = {"goals": 0, "goals_without_attempts": 0, "attempts": 0, "agent_phases": 0, "model_calls": 0, "inference_phases": 0, "calls_without_start": 0}
    for g in goals:
        at = con.execute("SELECT attempt_id, run_id, attempt_number, outcome, started_at_ns, finished_at_ns FROM goal_attempt WHERE goal_id=? ORDER BY attempt_number", (g["id"],)).fetchall()
        if not at or at[0]["started_at_ns"] is None:
            counts["goals_without_attempts"] += 1
            continue
        counts["goals"] += 1
        a0 = at[0]["started_at_ns"]
        T = lambda ns: None if ns is None else round(g["t0"] + (ns - a0) / 1e9, 3)      # replay clock
        R = lambda ns: None if ns is None else round((ns - a0) / 1e9, 3)                # from dispatch
        base = {"session": g["session"], "goal_id": g["id"]}
        call_no = 0
        for a in at:
            an = a["attempt_number"]
            rows["attempts.csv"].append({**base, "attempt": an, "outcome": a["outcome"], "t0": T(a["started_at_ns"]), "t1": T(a["finished_at_ns"]),
                                         "rel_t0": R(a["started_at_ns"]), "rel_t1": R(a["finished_at_ns"])})
            counts["attempts"] += 1
            ev = con.execute("SELECT phase, event_type, tool_name, tool_success, start_time_ns, end_time_ns FROM orchestration_events "
                             "WHERE run_id=? ORDER BY start_time_ns, event_id", (a["run_id"],)).fetchall()
            for i, e in enumerate(ev, 1):
                rows["agent_phases.csv"].append({**base, "attempt": an, "seq": i, "phase": e["phase"], "event_type": e["event_type"], "tool_name": e["tool_name"],
                                                 "tool_success": e["tool_success"], "t0": T(e["start_time_ns"]), "t1": T(e["end_time_ns"]),
                                                 "rel_t0": R(e["start_time_ns"]), "rel_t1": R(e["end_time_ns"])})
                counts["agent_phases"] += 1
            calls = con.execute(f"SELECT li.interaction_id, li.step_index, li.request_start_ns, li.first_token_time_ns, li.last_token_time_ns, li.prompt_tokens, li.completion_tokens, "
                                f"{opt('prompt_cached_tokens')}, li.ttft_ms, li.tpot_ms, {opt('decode_ms')}, li.total_time_ms, {opt('engine_queue_ms')}, {opt('engine_prefill_active_ms')}, "
                                f"{opt('engine_decode_active_ms')}, li.status, {opt('finish_reason')}, {opt('ttft_null_reason')} "
                                f"FROM llm_interactions li WHERE li.run_id=? ORDER BY COALESCE(li.request_start_ns, 0), li.interaction_id", (a["run_id"],)).fetchall()
            for c in calls:
                call_no += 1
                st = c["request_start_ns"]
                end = c["last_token_time_ns"] or (st + int(c["total_time_ms"] * 1e6) if st is not None and c["total_time_ms"] is not None else None)
                if st is None:
                    counts["calls_without_start"] += 1
                rows["model_calls.csv"].append({**base, "attempt": an, "call": call_no, "step_index": c["step_index"], "t0": T(st), "t_first_token": T(c["first_token_time_ns"]),
                                                "t1": T(end), "rel_t0": R(st), "rel_t1": R(end), "prompt_tokens": c["prompt_tokens"], "completion_tokens": c["completion_tokens"],
                                                "cached_tokens": c["prompt_cached_tokens"], "ttft_ms": r3(c["ttft_ms"]), "tpot_ms": r3(c["tpot_ms"]), "decode_ms": r3(c["decode_ms"]),
                                                "total_time_ms": r3(c["total_time_ms"]), "engine_queue_ms": r3(c["engine_queue_ms"]),
                                                "engine_prefill_active_ms": r3(c["engine_prefill_active_ms"]), "engine_decode_active_ms": r3(c["engine_decode_active_ms"]),
                                                "status": c["status"], "finish_reason": c["finish_reason"], "ttft_null_reason": c["ttft_null_reason"]})
                counts["model_calls"] += 1
                if ps_ok:
                    for p in con.execute("SELECT phase, start_ns, end_ns, active_compute_ns, source FROM engine_phase_spans WHERE interaction_id=? ORDER BY start_ns", (c["interaction_id"],)):
                        rows["inference_phases.csv"].append({**base, "attempt": an, "call": call_no, "phase": p["phase"], "t0": T(p["start_ns"]), "t1": T(p["end_ns"]),
                                                             "rel_t0": R(p["start_ns"]), "rel_t1": R(p["end_ns"]),
                                                             "active_ms": None if p["active_compute_ns"] is None else round(p["active_compute_ns"] / 1e6, 3), "source": p["source"]})
                        counts["inference_phases"] += 1
    for name, cols in COLS.items():
        with open(out / name, "w", newline="") as f:
            w = csv.DictWriter(f, fieldnames=cols)
            w.writeheader()
            w.writerows(rows[name])
    (out / "levels_meta.json").write_text(json.dumps({"counts": counts, "columns": COLS,
        "clock": "t0/t1: seconds on the session replay clock; rel_t0/rel_t1: seconds from the goal's dispatch (first attempt start)"}, indent=1))
    return counts


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--db", required=True)
    ap.add_argument("--site", default="site")
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    g = json.loads((pathlib.Path(a.site) / "data/campaign/goals.json").read_text())
    goals = [dict(zip(g["keys"], x)) for x in g["goals"]]
    goals = [x for x in goals if x.get("t0") is not None]
    counts = export(connect(a.db), goals, a.out)
    print(json.dumps(counts))
    print(f"wrote {', '.join(COLS)} and levels_meta.json to {a.out}")
    return 0 if counts["goals"] else 1


if __name__ == "__main__":
    sys.exit(main())
