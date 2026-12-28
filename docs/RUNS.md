# The runs

| Runs | Question | Used for |
| --- | --- | --- |
| Calibration | How much does the GPU zone heat per watt, and how fast does it cool? | R and the time scales |
| Continuous | How do goals heat the chip in long normal operation? | Leaderboard, heat map, signatures |
| Back-to-back pilots | How hot does the chip get with no pause between goals? | Schedules (reference) |
| Pause sweep | How do pauses between goals change heat and exposure for the same goals? | Schedules |
| Retry | What does each added attempt cost, on otherwise identical goals? | Attempts entry of the signature |
| Matched throughput | How do the workflows compare at the same rate of successful goals? | Workflow comparison |
| Isolated goals | Is per-goal attribution right? Each goal followed by a full cool-down | Physics validation |

Pauses are expressed as a factor of a planning time scale τ = 500 s: 0, 0.3τ, τ and 3τ (0, 150, 500 and 1500 s). Before each goal the guard also waits until the chip is below its start limit, so the real gap can exceed the policy.
