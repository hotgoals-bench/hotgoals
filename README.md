# HotGoals

An open benchmark for the thermal sustainability of AI workloads. HotGoals measures how many verified goals an AI system completes per hour, and the thermal exposure and cycling it takes per successful goal. Failed work counts toward each success. Continuous temperature traces show what happens between goals, which counting goal windows alone misses.

Site: https://hotgoals-bench.github.io/hotgoals/

This repository is the anonymous companion to a paper under double blind review.

## What is measured

- **Successful goals per hour**: verified goals over elapsed time.
- **TESG**, thermal exposure per successful goal (equivalent seconds): the Arrhenius weighted time above the idle baseline, AF(T) minus AF(baseline), summed over every goal in scope (wrong answers and goals without a verdict included) and divided by the successful goals. The reported value is the median of three rounds.
- **TCSG**, thermal cycling per successful goal (equivalent cycles): weighted rainflow cycling, with the same cost rule.
- **The 12-entry thermal signature** describes observed temperature, exposure and cycling during a goal and its recovery: start, peak, rise, heating rate, time at or above 85 °C, time at or above 92 °C, exposure, cycling, swing, attempts, fall and recovery exposure. These stress indicators do not quantify damage or lifetime.

Exposure and cycling are computed by HeatSpan 1.2.1 with a fixed parameter hash. An interval belongs to a goal when its midpoint lies in the goal window; intervals longer than the gap limit are left out.

## Populations

- **Campaign** (22 sessions, 640 goals): the leaderboard. Goals in accounting scope, the part that contributes to ranked rows and the part belonging to the configuration stopped by the thermal policy are reconciled on the Dataset page from the released files.
- **Characterization** (81 session accounts in the cycling analysis): the studies behind the paper's cycling and schedule results, released as their own population with a build parity check (C1).

Different populations give different medians; each page names the population it shows.

## Check the results

1. **Integrity**: every released file has its SHA-256 in `site/data/campaign/manifest.json` or `site/data/manifest.json`. The Verify page checks them in the browser.
2. **Recalculation**: `python3 scripts/recompute_cell.py` recalculates any leaderboard cell from the goal records.
3. **Recomputation**: the Verify page integrates the released traces again with the rule above and reports tested, skipped and failed counts with the exact tolerance.
4. **Reproduce**: the Reproduce page gives a small script and example readings.

Build checks (paper table parity, session accounts against HeatSpan, landscape parity, characterization parity) are written into the manifests; a release with a failed check is refused by `scripts/check_release.py`.

## Repository

- `site/`: the static site and its data files (published to GitHub Pages by `.github/workflows/submissions.yml`).
- `scripts/`: the build (`build_campaign_data.py`, `build_accounts.py`, `build_characterisation.py`), the release command (`release.py`), the checks (`check_release.py`) and the participation tools (`hotgoals_record.py`, `hotgoals_bundle.py`, `hotgoals_validate.py`, `build_community.py`).
- `tests/`: static checks, reproduction tests, validator tests and a headless browser test of every route in both themes and at phone widths.
- `docs/SUBMISSION.md`: how to add your own result.
- `submissions/`: contributed results.

## Contribute a result

Record a session with `scripts/hotgoals_record.py`, assemble a bundle with `scripts/hotgoals_bundle.py`, and check it locally with `scripts/hotgoals_validate.py` before opening a pull request. Public submissions are visible in repository history: omit contact details, identifying paths, host names and private workload content. The validator refuses a contact field, e-mail addresses and home paths.

Labels: **submitted** (the pull request exists), **recalculated** (the validator recomputes every reported metric from the supplied recordings), **within tolerance** (another submission with the same comparable method and different recordings agrees within the stated tolerance). Hardware identity, workload execution and verdict provenance require separate evidence.

## License

Code MIT, data CC BY 4.0.
