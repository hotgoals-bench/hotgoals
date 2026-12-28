-- Aborted sessions (no end_ns) end at the next session's start (Dec 9: E2A session 76 -> 77).
-- Pause sessions with their start and end, used to cut equal windows and count goals completed. Read-only.
SELECT session_id AS sid, start_ns, end_ns, json_extract(pacing_params_json,'$.gap_factor') AS gap
FROM (SELECT session_id, start_ns, COALESCE(end_ns, LEAD(start_ns) OVER (ORDER BY start_ns)) AS end_ns, pacing_plugin, pacing_params_json, status FROM te_session) WHERE pacing_plugin='fixed_pause' AND status IN ('closed','aborted') ORDER BY start_ns;
