# What the Verify page checks

1. File integrity: SHA-256 of every data file against manifest.json.
2. The acceleration factor is 1 at the reference temperature.
3. TEG recomputed from the full-resolution trace of each sampled goal, with the trapezoid and gap rules, equals the stored TEG within 2% or 10 eq. s.
4. Signature entries agree: peak ≥ start, rise = peak − start, time above 90 °C ≤ above 85 °C ≤ above 80 °C.
5. Outcome logic: a goal judged successful has completed.
6. Coverage: at most 5% of goals below 90% coverage.
7. Every excluded goal carries a reason.
8. TESG is never below exposure per goal unless every judged goal succeeded.
9. Pause sessions: successful ≤ completed ≤ goals.
10. Published counts reproduce from the goal data.
