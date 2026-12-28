#!/usr/bin/env bash
# Publish site/ to the gh-pages branch (GitHub Pages serves that branch). Run from the repo root after committing main.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
python3 scripts/check_release.py
git push origin main
git push --force origin "$(git subtree split --prefix site main)":refs/heads/gh-pages
