#!/usr/bin/env python3
"""Replaced by the strict validator. A submission is now a folder (docs/SUBMISSION.md) and is checked by
recalculating it from its raw readings:

  python3 scripts/hotgoals_validate.py submissions/<id>
"""
import pathlib, subprocess, sys

if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    sys.exit(subprocess.call([sys.executable, str(pathlib.Path(__file__).with_name("hotgoals_validate.py")), sys.argv[1]]))
