#!/usr/bin/env bash
# Kept for build.sh compatibility: the check lives in scripts/check_release.py, and the private terms in a file outside the repository.
set -euo pipefail
cd "$(dirname "$0")/.."
python3 scripts/check_release.py "$@"
