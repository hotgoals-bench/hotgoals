"""export_calls.py on a small store with the real column names: replay clock anchoring, no private columns, all levels."""
import csv, json, sqlite3, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import export_calls as X  # noqa: E402

A0 = 1797819359462433397


def make_db(p):
    c = sqlite3.connect(p)
    c.executescript("""
    CREATE TABLE goal_attempt (attempt_id INTEGER, goal_id INTEGER, run_id INTEGER, attempt_number INTEGER, outcome TEXT, started_at_ns INTEGER, finished_at_ns INTEGER);
    CREATE TABLE orchestration_events (event_id INTEGER, run_id INTEGER, phase TEXT, event_type TEXT, tool_name TEXT, tool_success INTEGER, start_time_ns INTEGER, end_time_ns INTEGER, tool_args_json TEXT);
    CREATE TABLE llm_interactions (interaction_id INTEGER, run_id INTEGER, step_index INTEGER, prompt TEXT, response TEXT, request_start_ns INTEGER, first_token_time_ns INTEGER, last_token_time_ns INTEGER,
      prompt_tokens INTEGER, completion_tokens INTEGER, prompt_cached_tokens INTEGER, ttft_ms REAL, tpot_ms REAL, decode_ms REAL, total_time_ms REAL, engine_queue_ms REAL, engine_prefill_active_ms REAL,
      engine_decode_active_ms REAL, status TEXT, finish_reason TEXT, ttft_null_reason TEXT);
    CREATE TABLE engine_phase_spans (interaction_id INTEGER, phase TEXT, start_ns INTEGER, end_ns INTEGER, active_compute_ns INTEGER, source TEXT);
    """)
    c.execute("INSERT INTO goal_attempt VALUES (1,3212,3767,1,'success',?,?)", (A0, A0 + 443_704_437_000))
    c.execute("INSERT INTO orchestration_events VALUES (1,3767,'planning','planning',NULL,NULL,?,?,'secret args')", (A0 + 57_512_032_907, A0 + 93_307_673_483))
    c.execute("INSERT INTO llm_interactions VALUES (9,3767,0,'SECRET PROMPT','SECRET ANSWER',?,?,?,120,40,0,210.5,22.1,880.0,1100.0,1.2,180.0,860.0,'success','stop',NULL)",
              (A0 + 60_000_000_000, A0 + 60_210_500_000, A0 + 61_100_000_000))
    for ph, a, b in (("queue", 0, 1_200_000), ("prefill", 1_200_000, 181_200_000), ("decode", 181_200_000, 1_041_200_000)):
        c.execute("INSERT INTO engine_phase_spans VALUES (9,?,?,?,?,'otel')", (ph, A0 + 60_000_000_000 + a, A0 + 60_000_000_000 + b, b - a))
    c.commit(); c.close()


def test_export(tmp_path):
    db = tmp_path / "s.db"; make_db(db)
    counts = X.export(X.connect(db), [{"id": 3212, "session": 509, "t0": 100.0}], tmp_path / "out")
    assert counts["goals"] == 1 and counts["model_calls"] == 1 and counts["inference_phases"] == 3 and counts["agent_phases"] == 1
    call = list(csv.DictReader(open(tmp_path / "out/model_calls.csv")))[0]
    assert float(call["t0"]) == 160.0 and float(call["rel_t0"]) == 60.0 and float(call["t1"]) == 161.1 and call["ttft_ms"] == "210.5"
    ph = list(csv.DictReader(open(tmp_path / "out/inference_phases.csv")))
    assert [p["phase"] for p in ph] == ["queue", "prefill", "decode"] and float(ph[1]["active_ms"]) == 180.0
    text = "".join(p.read_text() for p in (tmp_path / "out").iterdir())
    for bad in ("SECRET", "secret args", "3767", str(A0)):
        assert bad not in text, bad
    assert json.loads((tmp_path / "out/levels_meta.json").read_text())["counts"]["attempts"] == 1
