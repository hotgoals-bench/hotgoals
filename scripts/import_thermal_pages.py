#!/usr/bin/env python3
"""Copy the platform's thermal pages into site/thermal/<machine>/ and write the /thermal index.

The pages are made by the measurement platform's thermal board run (one page per session and per goal, self contained).
This script copies them as they are, writes site/thermal/index.html listing every session and goal page per machine,
checks the size budget (per page under 2 MB; total over 500 MB switches to session pages plus figure goals only) and
runs the anonymity gate over the copied files.

Usage: python3 scripts/import_thermal_pages.py --src DIR:machine [DIR:machine ...] [--figure-goals 2106,102]
       e.g. --src /path/to/pages/gb10:gb10 /path/to/pages/x86:x86 /path/to/pages/m4:m4
"""
import argparse, html, pathlib, re, shutil, subprocess, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
DEST = ROOT / "site" / "thermal"
PAGE_MAX, TOTAL_MAX = 2e6, 500e6


def title_of(p):
    m = re.search(r"<title>(.*?)</title>", p.read_text(errors="replace")[:4000], re.S)
    return html.unescape(m.group(1).strip()) if m else p.stem


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", nargs="+", required=True, help="DIR:machine pairs")
    ap.add_argument("--figure-goals", default="")
    a = ap.parse_args()
    figs = {g for g in a.figure_goals.split(",") if g}
    pairs = [s.rsplit(":", 1) for s in a.src]
    total = sum(p.stat().st_size for d, _ in pairs for p in pathlib.Path(d).rglob("*.html"))
    goals_too = total <= TOTAL_MAX
    print(f"source pages: {total / 1e6:.1f} MB; {'all pages' if goals_too else 'session pages and figure goals only (over 500 MB)'}")
    if DEST.exists():
        shutil.rmtree(DEST)
    big, sections = [], []
    for d, mach in pairs:
        src, out = pathlib.Path(d), DEST / mach
        rows = []
        for p in sorted(src.rglob("*.html")):
            rel = p.relative_to(src)
            is_goal = "goal" in p.stem.lower()
            if is_goal and not goals_too and not any(f in p.stem for f in figs):
                continue
            if p.stat().st_size > PAGE_MAX:
                big.append(f"{mach}/{rel} {p.stat().st_size / 1e6:.1f} MB")
            q = out / rel
            q.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(p, q)
            for extra in p.parent.glob("*.json"):  # board.json and goal data beside the pages
                shutil.copy2(extra, q.parent / extra.name)
            rows.append((str(rel), title_of(p), is_goal))
        sess = [r for r in rows if not r[2]]
        goal = [r for r in rows if r[2]]
        sections.append(f"<h2>{html.escape(mach)}</h2><p>{len(sess)} session pages, {len(goal)} goal pages</p><details open><summary>Sessions</summary><ul>" +
                        "".join(f'<li><a href="{mach}/{html.escape(r)}">{html.escape(t)}</a></li>' for r, t, _ in sess) +
                        "</ul></details><details><summary>Goals</summary><ul>" +
                        "".join(f'<li><a href="{mach}/{html.escape(r)}">{html.escape(t)}</a></li>' for r, t, _ in goal) + "</ul></details>")
    DEST.mkdir(parents=True, exist_ok=True)
    (DEST / "index.html").write_text(f"""<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>HotGoals thermal pages</title><link rel="stylesheet" href="../assets/campaign.css"><style>body{{background:var(--hg-bg);color:var(--hg-ink);font-family:Manrope,sans-serif;padding:28px 6vw}}a{{color:#6fb0ff}}li{{margin:3px 0}}</style></head>
<body><p><a href="../index.html#leaderboard">← HotGoals</a></p><h1>Thermal pages</h1><p>One page per campaign session and per goal, made by the thermal accounting run, self contained and readable offline.</p>{''.join(sections)}</body></html>""")
    if big:
        print("pages over 2 MB:\n  " + "\n  ".join(big))
    r = subprocess.run([sys.executable, str(ROOT / "scripts/check_release.py"), "--no-git"])
    return r.returncode


if __name__ == "__main__":
    sys.exit(main())
