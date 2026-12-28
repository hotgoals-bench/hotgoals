-- Aborted sessions (no end_ns) end at the next session's start (Dec 9: E2A session 76 -> 77).
-- Copied unchanged from paper3_queries.sql (Q19). Read-only.
-- Q19 (export -csv to pipeline/data/q19_pause_traces_5s.csv) pause-sweep sessions, merged zone-1 trace in 5 s buckets
WITH fs AS (SELECT session_id sid, start_ns, end_ns, json_extract(pacing_params_json,'$.gap_factor') gap
  FROM (SELECT session_id, start_ns, COALESCE(end_ns, LEAD(start_ns) OVER (ORDER BY start_ns)) AS end_ns, pacing_plugin, pacing_params_json, status FROM te_session) WHERE pacing_plugin='fixed_pause' AND status IN ('closed','aborted')),
 runs_in AS (SELECT DISTINCT fs.sid, a.run_id FROM fs JOIN goal_attempt a ON a.started_at_ns BETWEEN fs.start_ns AND fs.end_ns),
 pts AS (SELECT fs.sid, t.timestamp_ns ts, t.temp_celsius c FROM fs JOIN te_thermal_samples t ON t.session_id=fs.sid AND t.zone_id=1
  UNION ALL SELECT r.sid, v.timestamp_ns, v.temp_celsius FROM runs_in r JOIN thermal_samples_v2 v ON v.run_id=r.run_id AND v.zone_id=1)
SELECT pts.sid, fs.gap, CAST((pts.ts-fs.start_ns)/5e9 AS INT)*5 sec, ROUND(MAX(pts.c),1) mx, ROUND(AVG(pts.c),2) av, COUNT(*) n
FROM pts JOIN fs ON fs.sid=pts.sid GROUP BY pts.sid, sec ORDER BY pts.sid, sec;
