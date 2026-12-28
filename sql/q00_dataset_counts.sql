-- Dataset counts for the paper (small tables only; read-only). One row per measure.
SELECT 'nExec' AS measure, COUNT(*) AS value FROM goal_execution
UNION ALL SELECT 'nGoals', COUNT(DISTINCT task_id) FROM goal_execution
UNION ALL SELECT 'nGoalTypes', COUNT(DISTINCT goal_type) FROM goal_execution
UNION ALL SELECT 'nExecUnassessed', SUM(success_assessed IS NULL) FROM goal_execution
UNION ALL SELECT 'nSessions', COUNT(*) FROM te_session
UNION ALL SELECT 'nSessContinuous', SUM(pacing_plugin = 'none') FROM te_session
UNION ALL SELECT 'nSessPilot', SUM(pacing_plugin = 'back_to_back') FROM te_session
UNION ALL SELECT 'nSessPause', SUM(pacing_plugin = 'fixed_pause' AND status = 'closed') FROM te_session
UNION ALL SELECT 'nSessCal', SUM(pacing_plugin = 'calibration_steps') FROM te_session
UNION ALL SELECT 'nSessIdleWindows', COUNT(DISTINCT session_id) FROM te_idle_window;
