#!/usr/bin/env python3
"""Record your own AI workload in the HotGoals input format, with no measurement platform.

Three commands, all writing plain CSV that HeatSpan reads:

  record    sample the hottest temperature sensor once a second into temps.csv
  goal      append one goal window (start, end, success) to windows.csv
  baseline  settled idle temperature: the 25th percentile of the idle samples
            recorded before the first goal (the rule used for every published baseline)

Temperature sources, in order of preference (override with --source):
  sysfs   Linux thermal zones, /sys/class/thermal/thermal_zone*/temp (millidegrees);
          the hottest zone at each sample, which matches the package maximum on most SoCs
  nvidia  nvidia-smi GPU temperature
  hwmon   Linux hwmon sensors, /sys/class/hwmon/hwmon*/temp*_input

Times are seconds on the system clock (time.time), so goal windows written by any
process on the same machine line up with the temperature log.
"""
from __future__ import annotations

import argparse
import csv
import glob
import os
import shutil
import subprocess
import sys
import time


def _read_milli(paths):
    vals = {}
    for p in paths:
        try:
            with open(p) as f:
                v = float(f.read().strip())
        except (OSError, ValueError):
            continue
        if v > 1000:          # millidegrees
            v /= 1000.0
        if -40.0 < v < 150.0:  # drop disconnected or placeholder channels
            vals[p] = v
    return vals


def sysfs_reader(pattern="/sys/class/thermal/thermal_zone*/temp"):
    paths = sorted(glob.glob(pattern))
    if not paths:
        return None

    def read():
        v = _read_milli(paths)
        if not v:
            return None
        p = max(v, key=v.get)
        zone = os.path.basename(os.path.dirname(p))
        try:
            with open(os.path.join(os.path.dirname(p), "type")) as f:
                zone = f.read().strip() or zone
        except OSError:
            pass
        return v[p], zone
    return read


def hwmon_reader(pattern="/sys/class/hwmon/hwmon*/temp*_input"):
    return sysfs_reader(pattern) if glob.glob(pattern) else None


def nvidia_reader():
    if not shutil.which("nvidia-smi"):
        return None

    def read():
        try:
            out = subprocess.run(["nvidia-smi", "--query-gpu=temperature.gpu", "--format=csv,noheader,nounits"],
                                 capture_output=True, text=True, timeout=5).stdout.split()
            vals = [float(x) for x in out if x.replace(".", "", 1).isdigit()]
        except (OSError, subprocess.SubprocessError, ValueError):
            return None
        return (max(vals), "gpu") if vals else None
    return read


SOURCES = {"sysfs": sysfs_reader, "nvidia": nvidia_reader, "hwmon": hwmon_reader}


def pick_reader(source, pattern=None):
    order = [source] if source != "auto" else ["sysfs", "nvidia", "hwmon"]
    for name in order:
        r = SOURCES[name](pattern) if (pattern and name in ("sysfs", "hwmon")) else SOURCES[name]()
        if r is not None and r() is not None:
            return name, r
    return None, None


def cmd_record(a):
    name, read = pick_reader(a.source, a.pattern)
    if read is None:
        sys.exit("no readable temperature sensor found; try --source nvidia or --pattern '<glob of *_input files>'")
    new = not os.path.exists(a.out) or os.path.getsize(a.out) == 0
    end = time.time() + a.seconds if a.seconds else None
    print(f"recording from {name} every {a.interval} s into {a.out}; Ctrl+C stops", file=sys.stderr)
    n = 0
    with open(a.out, "a", newline="") as f:
        w = csv.writer(f)
        if new:
            w.writerow(["time_s", "temp_c", "zone"])
        nxt = time.time()
        try:
            while end is None or time.time() < end:
                r = read()
                if r is not None:
                    w.writerow([f"{time.time():.3f}", f"{r[0]:.2f}", r[1]])
                    f.flush()
                    n += 1
                nxt += a.interval
                time.sleep(max(0.0, nxt - time.time()))
        except KeyboardInterrupt:
            pass
    print(f"{n} samples written", file=sys.stderr)


def cmd_goal(a):
    path = a.windows
    if a.action == "start":
        state = path + ".open"
        with open(state, "a") as f:
            f.write(f"{a.id},{time.time():.3f}\n")
        return
    start = None
    state = path + ".open"
    keep = []
    if os.path.exists(state):
        for line in open(state):
            gid, t = line.strip().split(",")
            if gid == a.id and start is None:
                start = float(t)
            else:
                keep.append(line)
        with open(state, "w") as f:
            f.writelines(keep)
    if start is None:
        sys.exit(f"goal {a.id} was never started")
    new = not os.path.exists(path) or os.path.getsize(path) == 0
    with open(path, "a", newline="") as f:
        w = csv.writer(f)
        if new:
            w.writerow(["id", "start_s", "end_s", "kind", "success"])
        w.writerow([a.id, f"{start:.3f}", f"{time.time():.3f}", "goal", "" if a.success is None else int(a.success)])


def percentile(xs, q):
    """Linear interpolation between closest ranks (the numpy default), so results match the published baselines."""
    xs = sorted(xs)
    if not xs:
        raise ValueError("no samples")
    k = (len(xs) - 1) * q / 100.0
    lo = int(k)
    hi = min(lo + 1, len(xs) - 1)
    return xs[lo] + (xs[hi] - xs[lo]) * (k - lo)


def baseline(temps_path, windows_path=None, until=None, settle_s=0.0):
    rows = list(csv.DictReader(open(temps_path)))
    t = [float(r["time_s"]) for r in rows]
    c = [float(r["temp_c"]) for r in rows]
    if until is None and windows_path:
        starts = [float(r["start_s"]) for r in csv.DictReader(open(windows_path)) if r.get("kind", "goal") == "goal"]
        until = min(starts) if starts else None
    if until is None:
        raise ValueError("give --until or a windows file with at least one goal")
    t0 = t[0] + settle_s if t else 0
    idle = [ci for ti, ci in zip(t, c) if t0 <= ti < until]
    if len(idle) < 60:
        raise ValueError(f"only {len(idle)} idle samples before the first goal; record at least 10 minutes idle first")
    return percentile(idle, 25), len(idle)


def cmd_baseline(a):
    b, n = baseline(a.temps, a.windows, a.until, a.settle_s)
    print(f"{b:.2f}")
    print(f"25th percentile of {n} idle samples before the first goal", file=sys.stderr)


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    s = p.add_subparsers(dest="cmd", required=True)
    r = s.add_parser("record", help="sample temperature once a second")
    r.add_argument("--out", default="temps.csv")
    r.add_argument("--interval", type=float, default=1.0)
    r.add_argument("--seconds", type=float, default=0, help="stop after this many seconds (0: until Ctrl+C)")
    r.add_argument("--source", choices=["auto", *SOURCES], default="auto")
    r.add_argument("--pattern", help="glob of sensor files, for sysfs or hwmon")
    r.set_defaults(fn=cmd_record)
    g = s.add_parser("goal", help="mark a goal window")
    g.add_argument("action", choices=["start", "end"])
    g.add_argument("id")
    g.add_argument("--success", type=int, choices=[0, 1])
    g.add_argument("--windows", default="windows.csv")
    g.set_defaults(fn=cmd_goal)
    b = s.add_parser("baseline", help="settled idle temperature before the first goal")
    b.add_argument("--temps", default="temps.csv")
    b.add_argument("--windows", default="windows.csv")
    b.add_argument("--until", type=float, help="end of the idle period (default: first goal start)")
    b.add_argument("--settle-s", type=float, default=0.0, help="ignore this many seconds at the start of the log")
    b.set_defaults(fn=cmd_baseline)
    a = p.parse_args(argv)
    a.fn(a)


if __name__ == "__main__":
    main()
