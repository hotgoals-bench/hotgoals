# The science behind HotGoals

Every formula here is the one the site and the paper use. Constants live in the analysis rules file and are copied into `site/data/goals.json` (`constants`).

## 1. Wear speeds up with temperature

Many wear-out processes in chips follow the Arrhenius law. The acceleration factor compares the rate at temperature T with the rate at a reference T₀ = 50 °C:

    AF(T) = exp[ (Ea / k) · (1/T₀ − 1/T) ]

T in kelvin, k = 8.617×10⁻⁵ eV/K, Ea = 0.7 eV (sensitivity 0.5 and 0.9 eV). AF(T₀) = 1. One second at 90 °C counts as AF(90 °C) seconds at 50 °C.

## 2. Thermal exposure of one goal (TEG)

    TEG(g) = ∫ over W_g of [ AF(T(t)) − AF(T_b) ] dt

W_g is the execution window of goal g, from the start of its first attempt to the end of its last. T is the hottest reported sensor (the package maximum). T_b is its settled idle temperature with the model loaded. Unit: equivalent seconds at 50 °C. The same integral over the 60 s after the goal is the recovery exposure; over a whole session, the session exposure. Exposure can be slightly negative when a chip spends a window below its idle temperature; such values are kept.

## 3. Exposure per successful goal (TESG)

    TESG(S) = Σ_{g ∈ S} TEG(g) / (number of successful goals in S)

A failed goal adds its exposure to the numerator and nothing to the denominator. TESG is undefined when no goal in S succeeds. On the leaderboard each task counts once: TEG is first averaged over the repeated goals of a task.

## 4. Adding up between samples

Between neighbouring samples the integrand is the average of its two ends times the time between them (trapezoid rule). An interval longer than 2 s is left out and reported as missing coverage. The session recorder and the run recorder share one monotonic clock; their samples are merged before integrating.

## 5. The thermal signature

| Entry | Definition | Question it answers |
| --- | --- | --- |
| Start | first temperature in the window | How hot was the chip when the goal began? |
| Peak | highest temperature in the window | How hot did it get? |
| Rise | peak − start | How much heat did the goal itself add? |
| Heating rate | largest rise over any 5 s, divided by 5 s | How fast did it heat? |
| Time above 80 °C, 90 °C | time with both neighbouring samples above the threshold | How long did it run hot? |
| TEG | Section 2 | How much wear did it add? |
| Attempts | number of attempts | Did retries add heat? |
| Recovery fall | peak − mean temperature in the last 5 s of the 60 s recovery window | How quickly did it cool? |
| Recovery exposure | Section 2 over the recovery window | How much wear came after the goal? |

## 6. Heat follows power

For a linear thermal system the area under the temperature rise over a window relates to the energy above idle:

    ∫_W ΔT dt = R · E_W + ε_W

R was calibrated for the GPU zone against the GPU rail at one power level (about 35 W). Because a joule per second is a watt, the same number is the steady temperature rise per watt. ε_W collects a warm start, cooling that falls outside the window and heat from other sources; it cannot tell them apart. Across executions, the mean GPU-zone rise follows the mean GPU power with a slope below the calibrated R, consistent with executions that end before the chip reaches its steady temperature.

## 7. How fast it cools

The chip cools with a fast and a slow time scale. If cooling were one exponential towards T_b, the wait to fall from T_end to a start limit T_s would be

    gap = τ · ln[ (T_end − T_b) / (T_s − T_b) ]

This is a prediction to test against recorded pauses, not a rule the benchmark relies on.

## 8. Exposure and energy to second order

With ΔT = T − T_b and β = Ea / (k T_b²), expanding AF around T_b gives

    Φ_W ≈ AF(T_b) [ β ∫ ΔT dt + ½ (β² − 2β/T_b) ∫ ΔT² dt ]

The first term depends only on the area under the rise, and so, through R, on the energy. The second grows with the square of the rise: two goals with the same area can differ in exposure if one spends more of that area at higher temperatures. That is why HotGoals reports the curve, not only the energy.

## 9. What this does not claim

The acceleration factor ranks exposure; it does not predict when a chip fails. R was measured at one power level. Exposure is computed at the reported sensors, not at every point of the die. Room temperature was not recorded (air conditioning set to 75 °F).
