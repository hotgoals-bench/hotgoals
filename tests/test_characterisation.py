"""build_characterisation.py: reads the analysis export, writes the site files, refuses when the export's parity differs."""
import csv, gzip, json, shutil, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
H = ("id,session,trace_key,start_s,end_s,machine,firmware,study,in_population,reason,task,type,ranking_type,model,precision,engine,workflow,"
     "pause_s,completed,verdict,in_cost_scope,out_of_scope_reason,attempts,seconds,energy_j,gpu_power_w,start_c,peak_c,rise_c,heating_rate_c_s,"
     "above_85_s,above_92_s,teg,tcg,largest_swing_c,recovery_fall_c,recovery_exposure,teg_05ev,teg_09ev,observed_s,coverage,reliable,baseline_c,params_hash").split(",")


def export(d, match="1"):
    d.mkdir()
    with open(d / "goals.csv", "w", newline="") as f:
        w = csv.DictWriter(f, H); w.writeheader()
        for i, v in ((1, "pass"), (2, "fail"), (3, "none")):
            w.writerow({**{k: "" for k in H}, "id": i, "session": 9, "trace_key": "s9", "start_s": 10 * i, "end_s": 10 * i + 8, "machine": "GB10", "firmware": "before update",
                        "study": "pause sweep", "in_population": 1, "task": "t", "type": "x", "ranking_type": "x", "model": "M", "precision": "BF16", "engine": "vLLM",
                        "workflow": "agentic", "pause_s": 150, "completed": 1, "verdict": v, "in_cost_scope": 1, "attempts": 1, "seconds": 8, "energy_j": 100,
                        "start_c": 50, "peak_c": 60, "rise_c": 10, "heating_rate_c_s": 1, "above_85_s": 0, "above_92_s": 0, "teg": 5, "tcg": 1, "largest_swing_c": 10,
                        "coverage": 1, "reliable": 1, "baseline_c": 49.8, "params_hash": "h"})
    with open(d / "attempts.csv", "w", newline="") as f:
        f.write("goal_id,attempt,start_s,end_s,outcome\n1,1,10,18,success\n")
    with gzip.open(d / "traces_1s.csv.gz", "wt") as f:
        f.write("trace_key,time_s,temp_c\n" + "".join(f"s9,{k},{50 + k % 7}\n" for k in range(80)))
    (d / "session_accounts.csv").write_text("session,goals,session_cycling_C,goals_alone_G,all_pieces_P,allocated_to_goals_A,residual_before_first_goal,residual_between_goals,residual_after_last_goal,residual_unlabelled,shortfall_pct,exposure,observed_s,duration_s,mean_goal_coverage,baseline_c\n9,3,10,6,8,7,0,3,0,0,40,100,80,80,1,49.8\n")
    (d / "session_goal_accounts.csv").write_text("session,goal_id,cycling_alone,cycling_own_piece,cycling_allocated,exposure\n9,1,1,1,2,5\n")
    (d / "boundaries.json").write_text(json.dumps({"schedules": [], "pairs": []}))
    (d / "parity.csv").write_text(f"key,used_in_text,paper,from_files,match,status,file,how\nabsCycMissMedPct,1,40.0,40.0,{match},recomputed,session_accounts.csv,x\n")


def site(tmp):
    s = tmp / "site"; (s / "data/campaign").mkdir(parents=True); return s


def test_builds(tmp_path):
    export(tmp_path / "x"); s = site(tmp_path)
    p = subprocess.run([sys.executable, str(ROOT / "scripts/build_characterisation.py"), "--export", str(tmp_path / "x"), "--site", str(s)], capture_output=True, text=True)
    assert p.returncode == 0, p.stdout + p.stderr
    g = json.loads((s / "data/goals.json").read_text())
    assert g["constants"]["export"] == "final" and g["constants"]["thresholds_c"] == [85, 92] and len(g["goals"]) == 3
    row = dict(zip(g["keys"], g["goals"][0])); assert row["correct"] == 1 and row["t85"] == 0 and row["plan"] == "fixed_pause"
    assert (s / "data/traces/g1.json").exists() and json.loads((s / "data/manifest.json").read_text())["files"]


def test_refuses_on_parity(tmp_path):
    export(tmp_path / "x", match="0"); s = site(tmp_path)
    p = subprocess.run([sys.executable, str(ROOT / "scripts/build_characterisation.py"), "--export", str(tmp_path / "x"), "--site", str(s)], capture_output=True, text=True)
    assert p.returncode != 0 and not (s / "data/goals.json").exists()
