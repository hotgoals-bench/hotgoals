"""Package A: one verdict rule, per goal parity, baseline gate."""
import pathlib
import sqlite3
import sys

import pandas as pd
import pytest

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import parity_goals as pg   # noqa: E402
import verdicts as vd       # noqa: E402


def _store():
    c = sqlite3.connect(":memory:")
    c.execute("CREATE TABLE goal_execution (goal_id INTEGER, success INTEGER, success_assessed INTEGER, success_assessed_by TEXT)")
    c.executemany("INSERT INTO goal_execution VALUES (?, ?, ?, ?)", [
        (3092, 1, 1, "rescore:v1:0d0d527"),                          # verified
        (3118, 1, None, None),                                       # success 1, no assessment: no verdict
        (3614, 1, 1, "manual:verdict_corrections_for_store.csv"),    # reviewed correction in the store
        (63, 0, 0, "rescore:v1"),                                    # corrected only in the file
        (70, 0, 0, "rescore:v1")])                                   # wrong answer
    return c


def test_precedence(tmp_path):
    f = tmp_path / "corr.csv"
    f.write_text("goal_id,study,task_id,workflow,installed,corrected,reason\n63,s,t,linear,fail,pass,r\n")
    v = vd.resolve_verdicts(_store(), str(f))
    assert v.row(3092)["resolved_verdict"] == "pass" and v.row(3092)["verified"] == 1
    assert v.row(3118) == {"stored_verdict": "", "reviewed_verdict": "", "resolved_verdict": "no_verdict",
                           "verdict_source": "none", "with_verdict": 0, "verified": 0}
    assert v.row(3614)["verdict_source"] == "reviewed correction (store)" and v.row(3614)["verified"] == 1
    assert v.row(63)["resolved_verdict"] == "pass" and v.row(63)["stored_verdict"] == "fail"
    assert v.row(70)["resolved_verdict"] == "fail" and v.row(70)["with_verdict"] == 1
    assert v.row(9999)["resolved_verdict"] == "no_verdict"


def test_success_flag_is_never_read():
    src = (ROOT / "scripts/verdicts.py").read_text()
    assert "SELECT goal_id, success_assessed, success_assessed_by" in src
    assert "success," not in src.split("def resolve_verdicts")[1]


def _parity():
    return pd.DataFrame({"goal_id": [2061, 3092], "group": ["frozen", "campaign"], "teg": [454.17953, 7.1327809405727347],
                         "tcg_isolated": [7.3805, 0.9248], "tcg_allocated": [9.96175, 3.1098], "peak_c": [88.7, 58.4],
                         "params_hash": ["88e8c800ec02c1a5", "8aeac671e926be51"]})


def test_parity_pass_and_pending():
    goals = pd.DataFrame({"goal": [3092, 4000], "teg": [7.1327809405727347, 1.0], "tcg_isolated": [0.9248, 1.0],
                          "peak_c": [58.4, 50.0]})
    rep = pg.compare(goals, _parity(), "8aeac671e926be51")
    assert rep["compared"] == 1 and not rep["mismatch"] and rep["pending_reference"] == [4000] and rep["not_exported"] == []


def test_parity_catches_a_difference():
    goals = pd.DataFrame({"goal": [3092], "teg": [6.97], "tcg_isolated": [1.051], "peak_c": [59.3]})
    rep = pg.compare(goals, _parity(), "8aeac671e926be51")
    assert set(rep["mismatch"]) == {"teg", "tcg_isolated", "peak_c"}


def test_other_hash_is_not_compared():
    goals = pd.DataFrame({"goal": [2061], "teg": [1.0]})
    assert pg.compare(goals, _parity(), "8aeac671e926be51")["compared"] == 0


def test_baseline_gate():
    import build_campaign_data as bcd
    cfg = {"machines": [{"baselines_c": {"new firmware": 43.6, "old firmware": 49.8}}]}
    assert bcd.check_baselines(pd.DataFrame({"baseline_c": [43.6, 49.8]}), cfg) == [43.6, 49.8]
    with pytest.raises(SystemExit):
        bcd.check_baselines(pd.DataFrame({"baseline_c": [49.3]}), cfg)


def test_never_started_are_not_expected():
    par = _parity().assign(group=["campaign", "campaign"])
    goals = pd.DataFrame({"goal": [3092], "teg": [7.1327809405727347]})
    rep = pg.compare(goals, par, "8aeac671e926be51", skip=frozenset({2061}))
    assert rep["never_started"] == [2061] and rep["not_exported"] == []
    assert pg.compare(goals, par, "8aeac671e926be51")["not_exported"] == [2061]


def test_never_started_sql(tmp_path):
    db = tmp_path / "s.db"
    c = sqlite3.connect(db)
    c.execute("CREATE TABLE goal_attempt (goal_id INTEGER, run_id INTEGER, failure_type TEXT)")
    c.executemany("INSERT INTO goal_attempt VALUES (?, ?, ?)", [(1, -1, "crashed"), (2, -1, None), (3, -1, "crashed"), (3, 55, None)])
    c.commit()
    assert pg.never_started(str(db)) == {1}       # 2: heat stopped (NULL), 3: retried with a run
