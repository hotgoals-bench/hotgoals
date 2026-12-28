-- q20: model and run-level power per attempt.
-- goal_attempt.run_id -> runs.exp_id -> experiments.model_name/provider.
-- power_rail_samples (run recorder): rail 8 = gpu, 3 = soc_pkg, 5 = cpu_p; mW -> W.
-- room_c: the store has no room-temperature column; kept empty for column compatibility.
SELECT ga.attempt_id,
       e.model_name,
       e.provider,
       AVG(CASE WHEN prs.rail_id = 8 THEN prs.power_mw END) / 1000.0 AS gpu_w_mean,
       MAX(CASE WHEN prs.rail_id = 8 THEN prs.power_mw END) / 1000.0 AS gpu_w_max,
       AVG(CASE WHEN prs.rail_id = 3 THEN prs.power_mw END) / 1000.0 AS soc_w_mean,
       AVG(CASE WHEN prs.rail_id = 5 THEN prs.power_mw END) / 1000.0 AS cpu_p_w_mean,
       NULL AS room_c
FROM goal_attempt ga
JOIN runs r        ON r.run_id = ga.run_id
JOIN experiments e ON e.exp_id = r.exp_id
LEFT JOIN power_rail_samples prs ON prs.run_id = ga.run_id AND prs.rail_id IN (3, 5, 8)
GROUP BY ga.attempt_id;
