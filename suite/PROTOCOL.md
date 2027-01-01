# HotGoals measurement protocol (Suite v1.0)

A HotGoals number is comparable only between results produced with the same suite fingerprint (see `VERSION`).

1. **Workload.** The tasks in `tasks.json`, each run in both workflows defined in `harness.json`, on a setup from
   `setups.json` (one request at a time). A goal is one task given to one setup; it includes every attempt.
2. **Temperature.** The hottest reported sensor of the machine, sampled continuously by a session recorder and a
   per-run recorder on one monotonic clock and merged. The machine card names the sensor.
3. **Windows.** Execution window: start of the first attempt to end of the last. Recovery window: the 60 s after.
   Session window: the whole recording session, pauses included.
4. **Exposure.** TEG = ∫ [AF(T) − AF(T_b)] dt over the execution window, AF the Arrhenius factor with Ea 0.7 eV
   (also 0.5 and 0.9 eV) and AF(50 °C) = 1, T_b the machine's settled idle temperature with the model loaded. Trapezoid
   rule; intervals longer than 2 s are left out and reported as missing coverage.
5. **Success.** The task's rule (`rules.json`, `expectation` in `tasks.json`); where no rule applies, an LLM judge with
   the category rubric (`rubrics.json`); a judge never grades its own model family. A tool task run in a workflow with
   no tools is excluded; an agent goal whose check needs a tool call and that never called a tool has no verdict, so it counts for heat but not for cost per success; a goal with no captured answer is excluded.
6. **Signature.** Start, peak, rise, heating rate (largest 5 s rise / 5 s), time above 80 °C and 90 °C, TEG, attempts,
   recovery fall, recovery exposure.
7. **Report.** For each setup and workflow: goals, completed, judged, successful, TEG per goal, TEG per successful goal
   (TESG), the signature medians, and the machine card. Each task counts once in a comparison.
