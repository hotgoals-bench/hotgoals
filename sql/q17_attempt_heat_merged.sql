-- Aborted sessions (no end_ns) end at the next session's start (Dec 9: E2A session 76 -> 77).
-- Copied unchanged from paper3_queries.sql (Q17). Read-only.
-- Q17 (export -csv to pipeline/data/q17_attempt_heat_merged.csv) merged per-attempt heat: te before/after, v2 during the run
WITH att AS (
 SELECT a.attempt_id, a.goal_id, a.run_id, g.task_id, g.goal_type, g.workflow_type wf, a.attempt_number, a.is_retry,
  a.outcome, a.pass_fail, g.success, g.success_assessed, a.task_energy_uj AS energy_uj, a.started_at_ns st, a.finished_at_ns en,
  (SELECT s.session_id FROM (SELECT session_id, start_ns, COALESCE(end_ns, LEAD(start_ns) OVER (ORDER BY start_ns)) AS end_ns, pacing_plugin, pacing_params_json, status FROM te_session) s WHERE a.started_at_ns BETWEEN s.start_ns AND s.end_ns ORDER BY s.start_ns DESC LIMIT 1) sid
 FROM goal_attempt a JOIN goal_execution g ON g.goal_id=a.goal_id WHERE a.finished_at_ns IS NOT NULL)
SELECT att.*, s.pacing_plugin plan, json_extract(s.pacing_params_json,'$.gap_factor') gap,
 (SELECT median_value FROM te_idle_window w WHERE w.session_id=att.sid AND w.phase='pre' AND w.sensor_name='zone:1') idle_c,
 (SELECT temp_celsius FROM te_thermal_samples t WHERE t.session_id=att.sid AND t.zone_id=1 AND t.timestamp_ns BETWEEN att.st-10e9 AND att.st ORDER BY t.timestamp_ns DESC LIMIT 1) te_start,
 (SELECT MAX(temp_celsius) FROM te_thermal_samples t WHERE t.session_id=att.sid AND t.zone_id=1 AND t.timestamp_ns BETWEEN att.st AND att.en) te_in_max,
 (SELECT AVG(temp_celsius) FROM te_thermal_samples t WHERE t.session_id=att.sid AND t.zone_id=1 AND t.timestamp_ns BETWEEN att.st AND att.en) te_in_mean,
 (SELECT COUNT(*) FROM te_thermal_samples t WHERE t.session_id=att.sid AND t.zone_id=1 AND t.timestamp_ns BETWEEN att.st AND att.en) te_in_n,
 (SELECT MIN(timestamp_ns) FROM thermal_samples_v2 v WHERE v.run_id=att.run_id AND v.zone_id=1 AND v.timestamp_ns BETWEEN att.st AND att.en) v2_first_ns,
 (SELECT MAX(timestamp_ns) FROM thermal_samples_v2 v WHERE v.run_id=att.run_id AND v.zone_id=1 AND v.timestamp_ns BETWEEN att.st AND att.en) v2_last_ns,
 (SELECT temp_celsius FROM thermal_samples_v2 v WHERE v.run_id=att.run_id AND v.zone_id=1 AND v.timestamp_ns BETWEEN att.st AND att.en ORDER BY v.timestamp_ns LIMIT 1) v2_start,
 (SELECT MAX(temp_celsius) FROM thermal_samples_v2 v WHERE v.run_id=att.run_id AND v.zone_id=1 AND v.timestamp_ns BETWEEN att.st AND att.en) v2_peak,
 (SELECT AVG(temp_celsius) FROM thermal_samples_v2 v WHERE v.run_id=att.run_id AND v.zone_id=1 AND v.timestamp_ns BETWEEN att.st AND att.en) v2_mean,
 (SELECT COUNT(*) FROM thermal_samples_v2 v WHERE v.run_id=att.run_id AND v.zone_id=1 AND v.timestamp_ns BETWEEN att.st AND att.en) v2_n,
 (SELECT MAX(temp_celsius) FROM te_thermal_samples t WHERE t.session_id=att.sid AND t.zone_id=1 AND t.timestamp_ns BETWEEN att.en AND att.en+10e9) post10_max,
 (SELECT AVG(temp_celsius) FROM te_thermal_samples t WHERE t.session_id=att.sid AND t.zone_id=1 AND t.timestamp_ns BETWEEN att.en AND att.en+60e9) post60_mean,
 (SELECT temp_celsius FROM te_thermal_samples t WHERE t.session_id=att.sid AND t.zone_id=1 AND t.timestamp_ns BETWEEN att.en+55e9 AND att.en+65e9 ORDER BY t.timestamp_ns LIMIT 1) post60_c
FROM att LEFT JOIN te_session s ON s.session_id=att.sid ORDER BY att.st;
