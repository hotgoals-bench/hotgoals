-- Figure 1: one goal (attempt 1373, a single-attempt goal), both recorders, 60 s before to 90 s after. Read-only.
-- zone_id 1 = tj_max (package maximum), zone_id 6 = GPU zone, rail_id 8 = GPU rail.
WITH a AS (SELECT ga.started_at_ns st, ga.finished_at_ns en, ga.run_id rid,
  (SELECT s.session_id FROM te_session s WHERE ga.started_at_ns BETWEEN s.start_ns AND s.end_ns) sid
  FROM goal_attempt ga WHERE ga.attempt_id=1373)
SELECT 'temp_pkg_c' signal, 'session' recorder, (t.timestamp_ns-a.st)/1e9 t_s, t.temp_celsius value
  FROM a JOIN te_thermal_samples t ON t.session_id=a.sid AND t.zone_id=1 AND t.timestamp_ns BETWEEN a.st-60e9 AND a.en+90e9
UNION ALL SELECT 'temp_pkg_c','run',(t.timestamp_ns-a.st)/1e9,t.temp_celsius
  FROM a JOIN thermal_samples_v2 t ON t.run_id=a.rid AND t.zone_id=1 AND t.timestamp_ns BETWEEN a.st-60e9 AND a.en+90e9
UNION ALL SELECT 'temp_gpu_c','session',(t.timestamp_ns-a.st)/1e9,t.temp_celsius
  FROM a JOIN te_thermal_samples t ON t.session_id=a.sid AND t.zone_id=6 AND t.timestamp_ns BETWEEN a.st-60e9 AND a.en+90e9
UNION ALL SELECT 'temp_gpu_c','run',(t.timestamp_ns-a.st)/1e9,t.temp_celsius
  FROM a JOIN thermal_samples_v2 t ON t.run_id=a.rid AND t.zone_id=6 AND t.timestamp_ns BETWEEN a.st-60e9 AND a.en+90e9
UNION ALL SELECT 'gpu_w','session',(p.timestamp_ns-a.st)/1e9,p.power_mw/1000.0
  FROM a JOIN te_power_rail_samples p ON p.session_id=a.sid AND p.rail_id=8 AND p.timestamp_ns BETWEEN a.st-60e9 AND a.en+90e9
UNION ALL SELECT 'gpu_w','run',(p.timestamp_ns-a.st)/1e9,p.power_mw/1000.0
  FROM a JOIN power_rail_samples p ON p.run_id=a.rid AND p.rail_id=8 AND p.timestamp_ns BETWEEN a.st-60e9 AND a.en+90e9
UNION ALL SELECT 'event_goal_end','',(a.en-a.st)/1e9,NULL FROM a
UNION ALL SELECT 'event_generation_start','',(MIN(v.timestamp_ns)-a.st)/1e9,NULL
  FROM a JOIN thermal_samples_v2 v ON v.run_id=a.rid AND v.zone_id=1 AND v.timestamp_ns BETWEEN a.st AND a.en
UNION ALL SELECT 'event_generation_end','',(MAX(v.timestamp_ns)-a.st)/1e9,NULL
  FROM a JOIN thermal_samples_v2 v ON v.run_id=a.rid AND v.zone_id=1 AND v.timestamp_ns BETWEEN a.st AND a.en
ORDER BY 1,3;
