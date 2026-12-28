-- Figure 1: two executions of the same agentic task with matched chip-package energy (goals 200 and 300).
-- Package maximum (zone 1) from both recorders, 30 s before to 60 s after each goal; goal end and energy. Read-only.
WITH a AS (SELECT ga.goal_id gid, ga.started_at_ns st, ga.finished_at_ns en, ga.run_id rid, ga.task_energy_uj e,
  (SELECT s.session_id FROM te_session s WHERE ga.started_at_ns BETWEEN s.start_ns AND s.end_ns) sid
  FROM goal_attempt ga WHERE ga.goal_id IN (200, 300))
SELECT a.gid goal, 'temp_pkg_c' signal, 'session' recorder, (t.timestamp_ns-a.st)/1e9 t_s, t.temp_celsius value
  FROM a JOIN te_thermal_samples t ON t.session_id=a.sid AND t.zone_id=1 AND t.timestamp_ns BETWEEN a.st-30e9 AND a.en+60e9
UNION ALL SELECT a.gid,'temp_pkg_c','run',(t.timestamp_ns-a.st)/1e9,t.temp_celsius
  FROM a JOIN thermal_samples_v2 t ON t.run_id=a.rid AND t.zone_id=1 AND t.timestamp_ns BETWEEN a.st-30e9 AND a.en+60e9
UNION ALL SELECT a.gid,'event_goal_end','',(a.en-a.st)/1e9,NULL FROM a
UNION ALL SELECT a.gid,'energy_j','',0,a.e/1e6 FROM a
ORDER BY 1,2,4;
