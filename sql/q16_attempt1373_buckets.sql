-- Copied unchanged from paper3_queries.sql (Q16). Read-only.
-- Q16 one attempt, both recorders, 5 s buckets (shows the two recorders filling each other's gaps)
WITH a AS (SELECT ga.run_id, ga.started_at_ns st, ga.finished_at_ns en,
 (SELECT s.session_id FROM te_session s WHERE ga.started_at_ns BETWEEN s.start_ns AND s.end_ns) sid FROM goal_attempt ga WHERE ga.attempt_id=1373)
SELECT 'te' src, CAST((t.timestamp_ns-a.st)/5e9 AS INT)*5 sec, COUNT(*) n, ROUND(MIN(t.temp_celsius),1) mn, ROUND(MAX(t.temp_celsius),1) mx
 FROM a JOIN te_thermal_samples t ON t.session_id=a.sid AND t.zone_id=1 AND t.timestamp_ns BETWEEN a.st-60e9 AND a.en+60e9 GROUP BY 2
UNION ALL
SELECT 'v2', CAST((t.timestamp_ns-a.st)/5e9 AS INT)*5, COUNT(*), ROUND(MIN(t.temp_celsius),1), ROUND(MAX(t.temp_celsius),1)
 FROM a JOIN thermal_samples_v2 t ON t.run_id=a.run_id AND t.zone_id=1 AND t.timestamp_ns BETWEEN a.st-60e9 AND a.en+60e9 GROUP BY 2
ORDER BY 1, 2;
