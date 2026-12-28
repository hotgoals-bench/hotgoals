-- Every task with its goal type, executions and date range (small table; read-only). Used to reconcile the goal count.
SELECT task_id, goal_type, COUNT(*) AS executions, MIN(date(started_at)) AS first, MAX(date(started_at)) AS last
FROM goal_execution GROUP BY task_id, goal_type ORDER BY goal_type, task_id;
