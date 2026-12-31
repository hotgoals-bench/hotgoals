#!/usr/bin/env python3
"""Check a contribution bundle (JSON) for the mandatory evidence sections before opening a pull request.

Usage: python3 scripts/validate_submission.py bundle.json
Exit 0 when valid; otherwise each problem is printed and the exit code is 1. The same rules run on the Contribute page.
"""
import json, sys

SECTIONS = ["identity", "ai_configuration", "workload", "environment", "measurement", "outcomes", "accounting", "results",
            "integrity", "repetition"]
TRACKS = ["Reference", "Open", "Exploratory"]


def validate(b):
    if not isinstance(b, dict):
        return ["not a JSON object"]
    out = [f"missing section: {k}" for k in SECTIONS if k not in b]
    t = (b.get("identity") or {}).get("track")
    if t and t not in TRACKS:
        out.append("identity.track must be one of " + ", ".join(TRACKS))
    if "measurement" in b and not (b["measurement"] or {}).get("parameter_hash"):
        out.append("measurement.parameter_hash is empty")
    outs = b.get("outcomes") if isinstance(b.get("outcomes"), list) else []
    for i, o in enumerate(outs):
        if o.get("verdict") is not None and not o.get("source"):
            out.append(f"outcomes[{i}]: a verdict needs its source")
    ids = {o.get("goal") for o in outs}
    if isinstance(b.get("results"), list) and outs:
        for i, r in enumerate(b["results"]):
            if r.get("goal") not in ids:
                out.append(f"results[{i}]: goal {r.get('goal')} has no outcome")
    return out


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    errs = validate(json.load(open(sys.argv[1])))
    print("\n".join(errs) if errs else "valid: every mandatory section is present")
    return 1 if errs else 0


if __name__ == "__main__":
    sys.exit(main())
