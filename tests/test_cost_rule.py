"""Leaderboard by the rule of Dec 29, 2026 (which goals count), on a small hand made campaign."""
import pathlib
import sys

import numpy as np
import pandas as pd
import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "scripts"))
import build_campaign_data as bcd   # noqa: E402

CFG = {"bootstrap": {"B": 50, "seed": 1}, "coverage_floor": 0.9, "excluded_models": {}}


def goals():
    """One model and suite, 8 goals: 3 correct, 2 wrong, 1 crash on a scorable task, 1 tool task without tools (case 4),
    1 harness fault (case 5); one below the floor, one overlapping a guard stop."""
    rows = []
    spec = [("t_ok", "linear", True, True, 1.0, False), ("t_ok", "linear", True, True, 1.0, False),
            ("t_ok", "linear", True, True, 0.80, False),                 # correct, below the floor
            ("t_ok", "linear", True, False, 1.0, True),                  # wrong, overlaps a guard stop
            ("t_ok", "linear", True, False, 1.0, False),                 # wrong
            ("t_ok", "linear", False, False, 1.0, False),                # crash, no verdict (case 3)
            ("t_tool", "linear", True, False, 1.0, False),               # case 4: out of scope for B
            ("t_fault", "linear", False, False, 1.0, False)]             # case 5: out of scope for B
    for i, (task, wf, done, ok, cov, stop) in enumerate(spec):
        rows.append(dict(id=100 + i, session=1, round=1, model="M", model_token="m-raw", precision="bf16", size_b=7,
                         engine="e", suite="common linear", wf=wf, task=task, completed=done, verified=ok,
                         has_verdict=done, coverage=cov, reliable=True, guard_overlap=stop, population="campaign",
                         teg=10.0 * (i + 1), tcg=1.0, teg_runs=np.nan, tcg_runs=np.nan, energy_j=100.0, peak=60.0 + i,
                         start=50.0, t85=float(i), baseline_c=43.6, loaded_idle_c=np.nan))
    return pd.DataFrame(rows)


def scope_file(tmp_path, per_model=False):
    rows = [("campaign", "t_ok", "linear", 1, 1, "", 6, 2, 5, 3), ("campaign", "t_tool", "linear", 0, 4, "tool task without tools", 1, 0, 1, 0),
            ("campaign", "t_fault", "linear", 0, 5, "harness fault", 1, 0, 0, 0)]
    cols = ["population", "task_id", "workflow", "in_b", "case", "reason", "submitted", "never_started", "with_verdict", "verified_successes"]
    df = pd.DataFrame(rows, columns=cols)
    if per_model:
        df["model"] = "m-raw"
    p = tmp_path / "scope.csv"
    df.to_csv(p, index=False)
    return str(p)


def test_cost_per_success_rule(tmp_path):
    sc = bcd.read_scope(scope_file(tmp_path, per_model=True))
    g = bcd.apply_scope(goals(), sc, {103})
    rows, _, left = bcd.leaderboard(g, CFG, scope=sc)
    (r,) = rows
    assert r["goals_run"] == 8 and r["in_scope_n"] == 6                     # cases 4 and 5 out of B
    assert r["verified_n"] == 3 and r["with_verdict_n"] == 5                 # crash has no verdict
    assert r["tesg"] == pytest.approx((10 + 20 + 30 + 40 + 50 + 60) / 3)    # below floor and interrupted goals kept
    assert r["below_floor_n"] == 1 and r["interrupted_n"] == 1 and r["stop_reached_n"] == 1
    assert r["never_started_n"] == 2
    assert r["peak_p50"] == pytest.approx(np.median([60 + i for i in range(8)]))   # A: every goal that ran
    assert r["teg_per_goal_a"] == pytest.approx(np.mean([10 * (i + 1) for i in range(8) if i != 2]))
    assert left["out_of_scope"] == 2 and left["unscoped"] == 0 and left["below_floor"] == 1


def test_undefined_without_success(tmp_path):
    g = goals()
    g["verified"] = False
    sc = bcd.read_scope(scope_file(tmp_path))
    rows, _, _ = bcd.leaderboard(bcd.apply_scope(g, sc, None), CFG, scope=sc)
    assert rows[0]["tesg"] is None and rows[0]["verified_n"] == 0            # shown as "undefined"
    assert rows[0]["interrupted_n"] is None and rows[0]["never_started_n"] is None


def test_unscoped_goals_count_for_heat_only(tmp_path):
    g = goals()
    g.loc[0, "task"] = "t_new"
    sc = bcd.read_scope(scope_file(tmp_path))
    rows, _, left = bcd.leaderboard(bcd.apply_scope(g, sc, None), CFG, scope=sc)
    assert left["unscoped"] == 1 and rows[0]["goals_run"] == 8 and rows[0]["in_scope_n"] == 5


def test_without_scope_everything_in_b():
    rows, _, left = bcd.leaderboard(bcd.apply_scope(goals(), None, None), CFG)
    assert rows[0]["in_scope_n"] == 8 and left["scope_file"] is False


def test_counts_file_layout(tmp_path):
    """The analysis window's freeze/cost_counts_by_model.csv: per model counts, complete models only."""
    rows = [("campaign", "m-raw", 1, "common", "t_ok", "linear", 1, 6, 2, 5, 3),
            ("campaign", "m-raw", 1, "common", "t_tool", "linear", 0, 1, 0, 1, 0),
            ("campaign", "m-raw", 1, "common", "t_fault", "linear", 0, 1, 0, 0, 0),
            ("campaign", "other", 0, "common", "t_ok", "linear", 1, 9, 9, 9, 9)]        # incomplete model: ignored
    cols = ["population", "model", "model_complete", "suite", "task_id", "workflow", "in_b", "submitted",
            "never_started", "with_verdict", "verified_successes"]
    p = tmp_path / "counts.csv"
    pd.DataFrame(rows, columns=cols).to_csv(p, index=False)
    sc = bcd.read_scope(str(p))
    assert sc["per_model"] and all(k[2] == "m-raw" for k in sc["rows"])
    rows_, _, left = bcd.leaderboard(bcd.apply_scope(goals(), sc, {103}), CFG, scope=sc)
    r = rows_[0]
    assert (r["in_scope_n"], r["with_verdict_n"], r["never_started_n"], r["scope_verified_n"], r["verified_n"]) == (6, 5, 2, 3, 3)
    assert left["verified_mismatch"] == 0


def test_missing_readings_never_count_as_zero(tmp_path):
    g = goals()
    g.loc[1, "teg"] = np.nan                                   # a goal without readings (reason no_valid_samples)
    sc = bcd.read_scope(scope_file(tmp_path))
    rows, _, _ = bcd.leaderboard(bcd.apply_scope(g, sc, None), CFG, scope=sc)
    r = rows[0]
    assert r["tesg"] is None and r["missing_readings_n"] == 1 and r["verified_n"] == 3   # incomplete, shown as such
    assert r["tcsg"] is not None                                # cycling of that goal is present here


def test_heat_only_suite(tmp_path):
    # a suite reported for heat only: no success, no cost per success, no ranking; heat over the goals whose scope reason
    # names the fault (the paper row's tasks), energy per submitted goal as the median of rounds
    sc = bcd.read_scope(scope_file(tmp_path, per_model=True))
    cfg = {**CFG, "heat_only": {"common linear": "reason"}, "heat_only_scope_reason": "harness fault"}
    rows, _, _ = bcd.leaderboard(bcd.apply_scope(goals(), sc, None), cfg, scope=sc)
    (r,) = rows
    assert r["heat_only"] is True and r["heat_goals_n"] == 1
    for k in ("success_rate", "tesg", "tcsg", "epsg_j", "verified_n", "with_verdict_n", "rounds_agree", "verified_per_h"):
        assert r[k] is None, k
    assert r["peak_p50"] == pytest.approx(67.0) and r["epg_j"] == pytest.approx(100.0)
