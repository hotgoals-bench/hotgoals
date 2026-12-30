#!/usr/bin/env bash
# One command from the measurement exports to the website data. Run from the repository root.
# Earlier studies (unchanged):  export BENCH_STORE=/path/to/store.db PIPELINE=/path/to/analysis/pipeline VALUES_TEX=/path/to/values.tex
# Campaign (review release):    export CAMPAIGN_GOALS="/path/to/export/goals_*.csv" CAMPAIGN_REPLAYS=/path/to/export/replays
#                               optional: CAMPAIGN_BENCH=/path/to/benchmark_table.csv CAMPAIGN_RAMP=... CAMPAIGN_BOUNDS=... THERMAL_SRC="DIR:gb10 DIR:x86 DIR:m4"
#                               cost per success (rule of Dec 29): CAMPAIGN_SCOPE=/path/to/cost_scope.csv CAMPAIGN_INTERRUPTED=/path/to/interrupted.csv
set -euo pipefail
RELEASE=${RELEASE:-v1.0-review}
if [ -n "${BENCH_STORE:-}" ] && [ -n "${PIPELINE:-}" ]; then
  echo "== earlier studies: exporting traces and signatures (read only)"
  python3 scripts/export_traces.py --store "$BENCH_STORE" --pipeline "$PIPELINE" --out release/traces
  echo "== earlier studies: building site data"
  python3 scripts/build_site_data.py --pipeline "$PIPELINE" --traces release/traces ${VALUES_TEX:+--values "$VALUES_TEX"} --release "$RELEASE"
fi
if [ -n "${TASKS_YAML:-}" ] && [ -n "${MODELS_YAML:-}" ]; then
  echo "== generating the suite"
  python3 scripts/make_suite.py --tasks "$TASKS_YAML" --models "$MODELS_YAML" ${RULES_JSON:+--rules "$RULES_JSON"} --store "$BENCH_STORE" --pipeline "$PIPELINE"
fi
if [ -n "${CAMPAIGN_GOALS:-}" ]; then
  echo "== campaign: building site/data/campaign"
  python3 scripts/build_campaign_data.py --goals $CAMPAIGN_GOALS ${CAMPAIGN_REPLAYS:+--replays "$CAMPAIGN_REPLAYS"} ${VALUES_TEX:+--values "$VALUES_TEX"} \
    ${CAMPAIGN_BENCH:+--bench "$CAMPAIGN_BENCH"} ${CAMPAIGN_RAMP:+--ramp "$CAMPAIGN_RAMP"} ${CAMPAIGN_BOUNDS:+--boundaries "$CAMPAIGN_BOUNDS"} \
    ${CAMPAIGN_SCOPE:+--scope "$CAMPAIGN_SCOPE"} ${CAMPAIGN_INTERRUPTED:+--interrupted "$CAMPAIGN_INTERRUPTED"}
fi
if [ -n "${THERMAL_SRC:-}" ]; then
  echo "== thermal pages"
  python3 scripts/import_thermal_pages.py --src $THERMAL_SRC
fi
echo "== anonymity check (files, media metadata, git history)"
python3 scripts/check_release.py
echo "== done: serve with  python3 -m http.server -d site 8000"
