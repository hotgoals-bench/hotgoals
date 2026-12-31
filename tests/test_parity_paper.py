import pathlib, sys
import pandas as pd
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "scripts"))
import build_campaign_data as b

CFG = {"parity_bench": {"labels": {"M|bf16": "M"}, "suites": {"common": "Common"}}, "excluded_models": {}}


def goals():
    return pd.DataFrame({"model": ["M"] * 4, "precision": ["bf16"] * 4, "suite": ["common agentic", "common agentic", "common single", "common agentic"],
                         "population": ["campaign"] * 4, "reliable": [True] * 4, "in_b": [True, True, True, False],
                         "with_verdict": [1, 1, 0, 1], "verified": [True, False, False, True], "completed": [True, True, False, True],
                         "energy_j": [100.0, 200.0, 300.0, 999.0], "teg": [1.0, 2.0, 3.0, 9.0], "tcg": [.1, .2, .3, .9],
                         "peak": [80.0, 86.0, 70.0, 99.0], "t85": [0.0, 5.0, 0.0, 9.0]})


def table(tmp, rate="33.3", epsg="600.0"):
    p = tmp / "t.csv"
    p.write_text("model_label,suite_label,submitted,with_verdict,verified,rate_pct,epsg_j,tesg_eqs\n"
                 f"M,Common,3,2,1,{rate},{epsg},6.0\n")
    return p


def test_paper_table_matches(tmp_path):
    r = b.parity_paper(goals(), table(tmp_path), CFG)
    assert r["fails"] == [] and r["cells_checked"] == 6


def test_paper_table_mismatch_is_named(tmp_path):
    r = b.parity_paper(goals(), table(tmp_path, epsg="601.0"), CFG)
    assert len(r["fails"]) == 1 and "epsg_j" in r["fails"][0]


def test_costs_are_the_median_of_rounds():
    # three rounds: TESG per round 10/1, 30/2, 8/1 -> 10, 15, 8 -> median 10 (the pooled value 48/4 = 12 is not used)
    g = pd.DataFrame({"round": [1, 2, 2, 3], "verified": [True, True, True, True], "teg": [10.0, 15.0, 15.0, 8.0]})
    assert b.per_success(g, "teg") == 10.0
    g.loc[3, "verified"] = False                                     # a round without a success: undefined
    assert b.per_success(g, "teg") is None
