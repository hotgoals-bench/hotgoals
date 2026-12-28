# SQL lessons

Every lesson runs in the browser on the site's Learn SQL page, on the tables in `site/data/tables/`. Empty cells load as NULL, so `reason IS NULL` selects kept goals.

## 1. Look at one goal (One goal)

What does a single goal record?

```sql
SELECT * FROM goals WHERE reason IS NULL ORDER BY teg DESC LIMIT 1;
```

*What it teaches:* Every goal carries its setup, task, outcome, the ten signature entries and its energy.

## 2. Its attempts (One goal)

How many attempts did the hottest goal need, and how did each end?

```sql
SELECT a.* FROM attempts a JOIN (SELECT id FROM goals WHERE reason IS NULL ORDER BY teg DESC LIMIT 1) g ON a.goal_id = g.id ORDER BY attempt_number;
```

*What it teaches:* A goal is the sum of its attempts; failed attempts count.

## 3. Start, peak and rise (One goal)

Is rise always peak minus start?

```sql
SELECT count(*) AS goals, max(abs(peak - start - rise)) AS largest_gap_C FROM goals WHERE reason IS NULL;
```

*What it teaches:* Signature entries are defined from each other; a check like this is part of the Verify page.

## 4. Goals per setup (Counting)

How many kept goals does each setup have, per workflow?

```sql
SELECT model, engine, wf, count(*) AS goals FROM goals WHERE reason IS NULL GROUP BY ALL ORDER BY model, engine, wf;
```

*What it teaches:* GROUP BY ALL groups by every non-aggregated column.

## 5. Goals by type (Counting)

Which goal types are in the benchmark, and how often?

```sql
SELECT type, count(*) AS goals, count(DISTINCT task) AS tasks FROM goals WHERE reason IS NULL GROUP BY type ORDER BY goals DESC;
```

*What it teaches:* Tasks repeat across setups; count distinct tasks separately from goals.

## 6. Why goals were excluded (Counting)

Which goals are left out, and why?

```sql
SELECT reason, count(*) AS goals FROM goals WHERE reason IS NOT NULL GROUP BY reason ORDER BY goals DESC;
```

*What it teaches:* Excluded goals stay in the data with their reason; results never use them.

## 7. The hottest setups (Heat)

Which setup and workflow has the highest median peak?

```sql
SELECT model, engine, wf, median(peak) AS median_peak_C, count(*) AS goals FROM goals WHERE reason IS NULL AND plan = 'none' GROUP BY ALL ORDER BY median_peak_C DESC;
```

*What it teaches:* Continuous runs only, so that pause schedules do not colour the comparison.

## 8. Goals over 85 C (Heat)

What share of goals spent any time above 85 C, per workflow?

```sql
SELECT wf, round(100 * avg(CASE WHEN t85 > 0 THEN 1 ELSE 0 END), 1) AS pct_over_85 FROM goals WHERE reason IS NULL GROUP BY wf;
```

*What it teaches:* A CASE expression turns a condition into a count.

## 9. Heating rate (Heat)

How fast do goals heat the chip, at the median and at the top?

```sql
SELECT wf, median(rate) AS median_C_per_s, quantile_cont(rate, 0.95) AS p95_C_per_s, max(rate) AS max_C_per_s FROM goals WHERE reason IS NULL GROUP BY wf;
```

*What it teaches:* quantile_cont gives any percentile.

## 10. Exposure per goal (Exposure)

What is the thermal exposure per goal for each setup and workflow, each task counted once?

```sql
WITH t AS (SELECT model, engine, wf, task, avg(teg) AS teg FROM goals WHERE reason IS NULL GROUP BY ALL) SELECT model, engine, wf, round(avg(teg)) AS teg_per_goal, count(*) AS tasks FROM t GROUP BY ALL ORDER BY teg_per_goal DESC;
```

*What it teaches:* Average each task first, so a task that ran more often weighs no more.

## 11. Exposure per successful goal (Exposure)

What is TESG for each setup and workflow?

```sql
WITH t AS (SELECT model, engine, wf, task, avg(teg) AS teg, avg(correct) AS ok FROM goals WHERE reason IS NULL AND correct IS NOT NULL GROUP BY ALL) SELECT model, engine, wf, round(sum(teg) / nullif(sum(ok), 0)) AS tesg, round(100 * avg(ok)) AS success_pct FROM t GROUP BY ALL ORDER BY tesg;
```

*What it teaches:* Failures add exposure to the numerator and nothing to the denominator.

## 12. Energy is not exposure (Exposure)

Among goals of the same task and setup, how much does exposure vary at similar energy?

```sql
WITH b AS (SELECT task, model, engine, wf, round(energy_j / 5000) AS energy_bin, teg FROM goals WHERE reason IS NULL) SELECT task, model, wf, energy_bin * 5 AS energy_kJ, count(*) AS goals, round(min(teg)) AS teg_min, round(max(teg)) AS teg_max FROM b GROUP BY ALL HAVING count(*) >= 3 ORDER BY teg_max / nullif(teg_min, 0) DESC LIMIT 15;
```

*What it teaches:* The same energy can leave very different exposure; the curve decides.

## 13. Pause policies (Schedules)

Completed goals and exposure per scheduled hour, for each model and pause.

```sql
SELECT model, pause_s, count(*) AS sessions, round(sum(done) / sum(hours), 1) AS completed_per_h, round(sum(sess_phi) / sum(hours)) AS exposure_per_h, round(sum(sess_phi) / sum(done)) AS exposure_per_completed FROM sessions GROUP BY ALL ORDER BY model, pause_s;
```

*What it teaches:* Divide totals by totals; averaging per-session ratios would weigh short sessions too much.

## 14. Heat follows power (Physics)

How well does the mean GPU-zone rise follow the mean GPU power?

```sql
SELECT count(*) AS executions, round(regr_slope(rise, pw), 3) AS slope_C_per_W, round(regr_r2(rise, pw), 2) AS r2 FROM physics;
```

*What it teaches:* regr_slope and regr_r2 fit a straight line inside SQL.

## 15. Does a hot start change the slope? (Physics)

Fit the same line within bands of start temperature.

```sql
SELECT CASE WHEN start_c < 55 THEN 'below 55' WHEN start_c < 60 THEN '55-60' WHEN start_c < 65 THEN '60-65' WHEN start_c < 70 THEN '65-70' ELSE '70 and above' END AS start_band, count(*) AS n, round(regr_slope(rise, pw), 3) AS slope_C_per_W FROM physics GROUP BY start_band ORDER BY start_band;
```

*What it teaches:* A flat slope across bands means one thermal regime over that range.

## 16. Agents against single calls (Physics)

Do agent executions sit closer to the steady state?

```sql
SELECT wf, count(*) AS n, round(regr_slope(rise, pw), 3) AS slope_C_per_W FROM physics GROUP BY wf;
```

*What it teaches:* Longer executions keep more of their heat inside the window.

## 17. Sensitivity to the activation energy (Exposure)

Does the ranking of setups change between 0.5, 0.7 and 0.9 eV?

```sql
WITH t AS (SELECT model, engine, wf, task, avg(teg05) AS e5, avg(teg) AS e7, avg(teg09) AS e9 FROM goals WHERE reason IS NULL GROUP BY ALL) SELECT model, engine, wf, round(avg(e5)) AS teg_05, round(avg(e7)) AS teg_07, round(avg(e9)) AS teg_09 FROM t GROUP BY ALL ORDER BY teg_07 DESC;
```

*What it teaches:* The ranking, not the absolute value, is what the acceleration factor supports.

## 18. Recovery exposure (Exposure)

How much exposure comes after a goal ends, compared with during it?

```sql
SELECT wf, round(median(rexp)) AS median_recovery, round(median(teg)) AS median_during, round(100 * sum(rexp) / sum(teg + rexp), 1) AS pct_after FROM goals WHERE reason IS NULL GROUP BY wf;
```

*What it teaches:* Part of a goal's heat leaves after its window closes.

## 19. Exposure per second (Exposure)

Which goal types heat the chip hardest per second of work?

```sql
SELECT type, count(*) AS goals, round(sum(teg) / sum(seconds), 2) AS teg_per_second FROM goals WHERE reason IS NULL AND seconds > 0 GROUP BY type ORDER BY teg_per_second DESC;
```

*What it teaches:* Dividing by time separates intensity from duration.

## 20. Start temperature matters (Heat)

Do goals that start hotter peak hotter?

```sql
SELECT CASE WHEN start < 55 THEN 'below 55' WHEN start < 60 THEN '55-60' WHEN start < 65 THEN '60-65' ELSE '65 and above' END AS start_band, count(*) AS goals, round(median(peak), 1) AS median_peak, round(median(rise), 1) AS median_rise FROM goals WHERE reason IS NULL GROUP BY start_band ORDER BY start_band;
```

*What it teaches:* A warm start raises the peak even when the goal adds the same rise.

## 21. Time above 90 C (Heat)

Which setups spend the most time above 90 C?

```sql
SELECT model, engine, wf, round(sum(t90)) AS seconds_above_90, round(100 * avg(CASE WHEN t90 > 0 THEN 1 ELSE 0 END), 1) AS pct_goals FROM goals WHERE reason IS NULL GROUP BY ALL ORDER BY seconds_above_90 DESC;
```

*What it teaches:* Totals show where the hot time accumulates.

## 22. Cooling after a goal (Heat)

How far does the chip cool in the 60 s after a goal, by workflow?

```sql
SELECT wf, round(median(fall), 1) AS median_fall_C, round(quantile_cont(fall, 0.9), 1) AS p90_fall_C FROM goals WHERE reason IS NULL GROUP BY wf;
```

*What it teaches:* The recovery fall measures how quickly heat leaves.

## 23. Coverage (Counting)

How complete are the recorded curves?

```sql
SELECT round(100 * median(coverage), 2) AS median_pct, sum(CASE WHEN coverage < 0.9 THEN 1 ELSE 0 END) AS goals_below_90 FROM goals WHERE reason IS NULL;
```

*What it teaches:* Missing intervals are left out of the integral and reported.

## 24. Workflows side by side (Counting)

For each setup, how do single calls and agents compare on the tasks both ran?

```sql
WITH t AS (SELECT model, engine, task, wf, avg(teg) AS teg FROM goals WHERE reason IS NULL GROUP BY ALL), p AS (SELECT a.model, a.engine, a.task, a.teg AS lin, b.teg AS ag FROM t a JOIN t b USING (model, engine, task) WHERE a.wf = 'linear' AND b.wf = 'agentic') SELECT model, engine, count(*) AS shared_tasks, round(avg(ag) / avg(lin), 2) AS agent_over_single FROM p GROUP BY ALL ORDER BY agent_over_single DESC;
```

*What it teaches:* A self join pairs the same task across workflows.

## 25. Exposure by attempts (Retries)

How does exposure grow with the number of attempts?

```sql
SELECT attempts, count(*) AS goals, round(median(teg)) AS median_teg, round(median(energy_j)) AS median_energy_J FROM goals WHERE reason IS NULL AND wf = 'agentic' GROUP BY attempts ORDER BY attempts;
```

*What it teaches:* A goal carries every attempt; retries are never free.

## 26. Controlled retry runs (Retries)

On the same tasks, what did two, three and four attempts cost?

```sql
SELECT plan, count(*) AS goals, round(avg(attempts), 1) AS attempts, round(median(teg)) AS median_teg, round(median(start), 1) AS median_start FROM goals WHERE plan LIKE 'retry%' AND wf = 'agentic' GROUP BY plan ORDER BY plan;
```

*What it teaches:* Each level ran once; the start temperature shows whether later runs started warmer.

## 27. Peak by pause (Schedules)

Does a pause lower the peak of the goals that follow?

```sql
SELECT model, pause_s, round(median(peak), 1) AS median_session_peak FROM sessions GROUP BY ALL ORDER BY model, pause_s;
```

*What it teaches:* A pause lowers the start, but the goal's own burst sets the peak.

## 28. Successful goals per hour (Schedules)

When goals are judged, what does each pause cost in successful goals?

```sql
SELECT model, pause_s, round(sum(succ) / sum(hours), 2) AS successful_per_h, sum(assessed) AS judged FROM sessions GROUP BY ALL ORDER BY model, pause_s;
```

*What it teaches:* Read it with the number judged: few judged goals make this uncertain.

## 29. Residual heat (Physics)

Which executions sit furthest above the fitted line?

```sql
WITH f AS (SELECT regr_slope(rise, pw) AS k, regr_intercept(rise, pw) AS c FROM physics) SELECT p.attempt_id, p.wf, round(p.pw, 1) AS power_W, round(p.rise, 1) AS rise_C, round(p.rise - (f.k * p.pw + f.c), 1) AS above_fit_C FROM physics p, f ORDER BY above_fit_C DESC LIMIT 10;
```

*What it teaches:* Executions far above the line started warm or carried heat from earlier work.

## 30. Find a goal by its curve (One goal)

Find the goals that heated fastest.

```sql
SELECT id, task, model, wf, rate AS C_per_s, peak FROM goals WHERE reason IS NULL ORDER BY rate DESC LIMIT 10;
```

*What it teaches:* Open any of them on the Goals page to see its curve.
