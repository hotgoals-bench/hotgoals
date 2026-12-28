#!/usr/bin/env python3
"""Render the HotGoals project film from the released site data. Deterministic, never hand edited.

Every number on screen comes from site/data/campaign (keys.json, goals.json, replays, boundaries.json, leaderboard.json).
Scenes (about 76 s, no voice, captions in a .vtt file):
  1 a session trace runs across the screen (time compressed), goals appear as blocks coloured by verified outcome
  2 two goals with nearly equal energy: exposure and cycling diverge (Figure 1 idea)
  3 the same session cut at goal boundaries: cycles that cross a boundary fade (the cycling shortfall key)
  4 three cooling schedules side by side; the ranking flips when the pauses are counted (Figure 2 idea)
  5 the leaderboard assembles row by row
  6 title card
Outputs in --out: hotgoals_film.mp4 (1080p web, H.264), hotgoals_film.webm, hotgoals_film_2k.mp4 (2560x1440),
hotgoals_film_4k.mp4 (3840x2160), hotgoals_film_poster.png, hotgoals_film.vtt. All metadata stripped (-map_metadata -1).
Usage: python3 scripts/film/render_film.py --data site/data/campaign --out site/assets/film [--sizes 1080,1440,2160] [--fps 30]
Needs: pip install cairocffi; ffmpeg on the path.
"""
import argparse, gzip, json, math, pathlib, subprocess, sys
import cairocffi as cairo

FPS = 30
SCENES = [(12, "A recorded session plays back, compressed. Each block is one goal: green verified, amber completed, red not completed."),
          (14, "Two goals with nearly the same energy. Their thermal exposure and cycling do not match."),
          (14, "Cut the session at goal boundaries and the cycles that cross a boundary belong to no goal."),
          (14, "Three cooling schedules, the same goals. Count the pauses and the ranking changes."),
          (14, "The benchmark: thermal cost per successful goal, verified, three rounds."),
          (8, "HotGoals. Thermal stress per successful goal, with continuous accounting.")]
STOPS = [(49, 54, 149), (69, 117, 180), (116, 173, 209), (171, 217, 233), (254, 224, 144), (253, 174, 97), (244, 109, 67), (215, 48, 39), (165, 0, 38)]
BG, INK, SUB, HOT, COOL = (11 / 255, 16 / 255, 32 / 255), (232 / 255, 238 / 255, 252 / 255), (157 / 255, 176 / 255, 214 / 255), (232 / 255, 66 / 255, 58 / 255), (61 / 255, 139 / 255, 217 / 255)
OUT = {"verified": (47 / 255, 181 / 255, 124 / 255), "completed": (224 / 255, 168 / 255, 58 / 255), "failed": (224 / 255, 106 / 255, 58 / 255)}


def tcol(c, lo=40, hi=95):
    t = max(0.0, min(1.0, (c - lo) / (hi - lo))) * (len(STOPS) - 1)
    i = min(len(STOPS) - 2, int(t)); k = t - i
    return tuple((STOPS[i][j] + (STOPS[i + 1][j] - STOPS[i][j]) * k) / 255 for j in range(3))


def ease(x):
    x = max(0.0, min(1.0, x)); return 1 - (1 - x) ** 3


class Film:
    def __init__(self, data):
        d = pathlib.Path(data)
        self.d = d
        g = json.loads((d / "goals.json").read_text())
        self.goals = [dict(zip(g["keys"], r)) for r in g["goals"]]
        self.keys = json.loads((d / "keys.json").read_text()) if (d / "keys.json").exists() else {}
        self.lb = json.loads((d / "leaderboard.json").read_text())
        self.bounds = json.loads((d / "boundaries.json").read_text()) if (d / "boundaries.json").exists() else None
        sess = json.loads((d / "sessions.json").read_text())
        best = max(sess, key=lambda s: (s.get("goals", 0), s.get("seconds", 0)))
        self.rep = self.replay(best["session"])
        self.sgoals = [x for x in self.goals if x["session"] == best["session"]]
        self.pair = self.pick_pair()

    def replay(self, sid):
        with gzip.open(self.d / "replay" / f"s{sid}.json.gz", "rt") as fh:
            return json.load(fh)

    def pick_pair(self):
        """Figure 1 rule on the campaign: same task, both verified, energy within 5%, largest exposure ratio."""
        figs = json.loads((self.d / "figures.json").read_text()) if (self.d / "figures.json").exists() else {}
        by = {x["id"]: x for x in self.goals}
        if all(i in by for i in figs.get("fig1_pair", [])) and len(figs.get("fig1_pair", [])) == 2:
            a, b = (by[i] for i in figs["fig1_pair"])
        else:
            best, a, b = 0, None, None
            ok = [x for x in self.goals if x["verified"] and x.get("energy_j") and x.get("teg")]
            for i, x in enumerate(ok):
                for y in ok[i + 1:]:
                    if x["task"] == y["task"] and abs(x["energy_j"] - y["energy_j"]) <= .05 * max(x["energy_j"], y["energy_j"]):
                        r = max(x["teg"], y["teg"]) / max(1e-9, min(x["teg"], y["teg"]))
                        if r > best:
                            best, a, b = r, x, y
        if a is None:
            return None
        if a["teg"] > b["teg"]:
            a, b = b, a
        return a, b, self.replay(a["session"]), self.replay(b["session"])

    # ---------- drawing helpers (unit canvas 1920x1080, scaled)
    def text(self, c, s, x, y, size=32, col=INK, weight=cairo.FONT_WEIGHT_NORMAL, align="left", alpha=1.0):
        c.select_font_face("Sans", cairo.FONT_SLANT_NORMAL, weight); c.set_font_size(size)
        w = c.text_extents(s)[4]
        c.move_to(x - (w if align == "right" else w / 2 if align == "center" else 0), y); c.set_source_rgba(*col, alpha); c.show_text(s)

    def trace(self, c, T, x0, y0, w, h, upto=1.0, lo=40, hi=96, lw=3, alpha=1.0):
        n = len(T); m = int(n * upto)
        X = lambda i: x0 + i / max(1, n - 1) * w
        Y = lambda v: y0 + h - (v - lo) / (hi - lo) * h
        c.set_line_width(lw); c.set_line_cap(cairo.LINE_CAP_ROUND)
        step = max(1, n // 1400)
        for i in range(step, m, step):
            a, b = T[i - step], T[i]
            if a is None or b is None:
                continue
            c.set_source_rgba(*tcol((a + b) / 2), alpha); c.move_to(X(i - step), Y(a)); c.line_to(X(i), Y(b)); c.stroke()
        return X, Y

    def caption(self, c, s, k):
        c.set_source_rgba(0, 0, 0, .45); c.rectangle(0, 990, 1920, 90); c.fill()
        self.text(c, s, 960, 1045, 30, INK, align="center", alpha=min(1, k * 4))

    # ---------- scenes: k is progress in [0, 1]
    def s1(self, c, k):
        T = self.rep["temp_c"]
        X, Y = self.trace(c, T, 120, 260, 1680, 600, upto=ease(k * 1.15))
        for g in self.sgoals:
            if g["t0"] / len(T) <= ease(k * 1.15):
                col = OUT["verified" if g["verified"] else "completed" if g["completed"] else "failed"]
                c.set_source_rgba(*col, .9); c.rectangle(X(g["t0"]), 200, max(3, X(g["t1"]) - X(g["t0"])), 30); c.fill()
        self.text(c, "One session, every goal", 120, 150, 54, INK, cairo.FONT_WEIGHT_BOLD)

    def s2(self, c, k):
        if not self.pair:
            return self.text(c, "Pair not in this build", 960, 540, 40, SUB, align="center")
        a, b, ra, rb = self.pair
        for j, (g, r, x0) in enumerate(((a, ra, 120), (b, rb, 1000))):
            T = r["temp_c"][g["t0"]:g["t1"]]
            self.trace(c, T, x0, 300, 800, 420, upto=ease(k * 1.4), lw=4)
            p = ease(k * 1.4)
            self.text(c, f"Goal {g['id']} · {g['task']}", x0, 260, 30, SUB)
            self.text(c, f"energy {g['energy_j'] / 1000 * p:.1f} kJ", x0, 800, 40, INK)
            self.text(c, f"exposure {g['teg'] * p:.1f} eq. s", x0, 860, 40, HOT if j else COOL, cairo.FONT_WEIGHT_BOLD)
            self.text(c, f"cycling {g['tcg'] * p:.2f}", x0, 915, 34, SUB)
        self.text(c, "Same energy, different heat", 120, 150, 54, INK, cairo.FONT_WEIGHT_BOLD)

    def s3(self, c, k):
        T, cyc = self.rep["temp_c"], self.rep.get("cycles", [])
        n = len(T); X = lambda i: 120 + i / max(1, n - 1) * 1680
        wins = [(g["t0"], g["t1"]) for g in self.sgoals]
        cut = ease(k * 2)
        for a0, a1 in wins:
            c.set_source_rgba(*COOL, .12 * cut); c.rectangle(X(a0), 330, X(a1) - X(a0), 520); c.fill()
            c.set_source_rgba(*SUB, .7 * cut); c.set_line_width(2); c.move_to(X(a0), 300); c.line_to(X(a0), 860); c.stroke()
        self.trace(c, T, 120, 330, 1680, 520, alpha=.95)
        for cy in cyc:
            inside = any(a0 <= cy["t_open"] and cy["t_close"] < a1 for a0, a1 in wins)
            alpha = 1 if inside else max(.08, 1 - ease((k - .35) * 3))
            x0, x1 = X(cy["t_open"]), X(cy["t_close"])
            c.save(); c.translate((x0 + x1) / 2, 300); c.scale(max(1, (x1 - x0) / 2), 26); c.arc(0, 0, 1, 0, math.pi); c.restore()
            c.set_source_rgba(*tcol(60 + cy["range_c"] * 1.5), alpha); c.set_line_width(3); c.stroke()
        v = self.keys.get("absCycMissMedPct")
        if v is not None and k > .55:
            self.text(c, f"{v}%", 1800, 160, 96, HOT, cairo.FONT_WEIGHT_BOLD, align="right", alpha=ease((k - .55) * 4))
            self.text(c, "median share of session cycling no goal window holds", 1800, 215, 26, SUB, align="right", alpha=ease((k - .55) * 4))
        self.text(c, "Cycles break at goal boundaries", 120, 150, 54, INK, cairo.FONT_WEIGHT_BOLD)

    def s4(self, c, k):
        if not self.bounds:
            return self.text(c, "Schedules not in this build", 960, 540, 40, SUB, align="center")
        S = self.bounds["schedules"]
        for i, s in enumerate(S):
            y0 = 230 + i * 190
            self.text(c, s["name"], 120, y0 + 30, 28, SUB)
            self.trace(c, s["temp_c"], 420, y0, 900, 150, upto=ease(k * 1.6), lw=3)
        mode = "tcg_session" if k > .55 else "tcg_goal_sum"
        order = sorted(S, key=lambda s: s[mode] / max(1, s["verified"]))
        mx = max(s[m] / max(1, s["verified"]) for s in S for m in ("tcg_session", "tcg_goal_sum")) or 1
        self.text(c, "counting pauses" if k > .55 else "goal windows only", 1420, 230, 28, HOT if k > .55 else COOL, cairo.FONT_WEIGHT_BOLD)
        for r, s in enumerate(order):
            y = 280 + r * 110; v = s[mode] / max(1, s["verified"])
            c.set_source_rgba(*(HOT if r == 0 else COOL), .9); c.rectangle(1420, y, 380 * v / mx, 60); c.fill()
            self.text(c, f"{r + 1}. {s['name']}", 1420, y + 95, 24, INK)
        self.text(c, "The ranking flips when the pauses count", 120, 150, 54, INK, cairo.FONT_WEIGHT_BOLD)

    def s5(self, c, k):
        rows = sorted([r for r in self.lb["rows"] if r.get("tesg") is not None], key=lambda r: r["tesg"])[:10]
        mx = max(r["tesg"] for r in rows) if rows else 1
        self.text(c, "Exposure per successful goal (TESG, eq. s)", 120, 150, 50, INK, cairo.FONT_WEIGHT_BOLD)
        for i, r in enumerate(rows):
            p = ease(k * 2.2 - i * .12); y = 220 + i * 74
            self.text(c, f"{r['model']} {r['precision']} · {r['suite']}", 120, y + 40, 26, INK, alpha=p)
            c.set_source_rgba(*tcol(55 + 40 * r["tesg"] / mx), p); c.rectangle(860, y + 12, 820 * r["tesg"] / mx * p, 40); c.fill()
            self.text(c, f"{r['tesg'] * p:.1f}", 870 + 820 * r["tesg"] / mx * p, y + 42, 26, SUB, alpha=p)

    def s6(self, c, k):
        a = ease(k * 2)
        self.text(c, "Hot", 960 - 10, 560, 160, HOT, cairo.FONT_WEIGHT_BOLD, align="right", alpha=a)
        self.text(c, "Goals", 960 - 10, 560, 160, (1, 1, 1), cairo.FONT_WEIGHT_BOLD, alpha=a)
        self.text(c, "THERMAL STRESS · PER SUCCESSFUL GOAL · CONTINUOUS ACCOUNTING", 960, 650, 28, SUB, align="center", alpha=a)
        self.text(c, "Anonymous authors · benchmark, data and replays on the project site", 960, 720, 26, SUB, align="center", alpha=a)

    def frame(self, t, W, H):
        surf = cairo.ImageSurface(cairo.FORMAT_RGB24, W, H)
        c = cairo.Context(surf); c.set_antialias(cairo.ANTIALIAS_BEST); c.scale(W / 1920, H / 1080)
        c.set_source_rgb(*BG); c.paint()
        acc = 0
        for i, (dur, cap) in enumerate(SCENES):
            if t < acc + dur or i == len(SCENES) - 1:
                k = min(1.0, (t - acc) / dur)
                getattr(self, f"s{i + 1}")(c, k)
                fade = min(1, k * dur / .6, (1 - k) * dur / .6) if i < len(SCENES) - 1 else min(1, k * dur / .6)
                if fade < 1:
                    c.set_source_rgba(*BG, 1 - fade); c.paint()
                self.caption(c, cap, k)
                break
            acc += dur
        return surf


def vtt(path):
    def ts(s):
        return f"{int(s // 3600):02d}:{int(s % 3600 // 60):02d}:{s % 60:06.3f}"
    out, acc = ["WEBVTT", ""], 0
    for i, (d, cap) in enumerate(SCENES):
        out += [str(i + 1), f"{ts(acc + .3)} --> {ts(acc + d - .2)}", cap, ""]; acc += d
    path.write_text("\n".join(out))


def encode(film, path, W, H, fps, extra):
    total = sum(d for d, _ in SCENES)
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "bgra", "-s", f"{W}x{H}", "-r", str(fps), "-i", "-",
           "-map_metadata", "-1", "-metadata", "title=", "-fflags", "+bitexact", *extra, str(path)]
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    for i in range(int(total * fps)):
        s = film.frame(i / fps, W, H); s.flush(); p.stdin.write(bytes(s.get_data()))
    p.stdin.close(); p.wait()
    if p.returncode:
        sys.exit(f"ffmpeg failed for {path}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default="site/data/campaign")
    ap.add_argument("--out", default="site/assets/film")
    ap.add_argument("--sizes", default="1080,1440,2160")
    ap.add_argument("--fps", type=int, default=FPS)
    ap.add_argument("--poster-only", action="store_true")
    a = ap.parse_args()
    out = pathlib.Path(a.out); out.mkdir(parents=True, exist_ok=True)
    film = Film(a.data)
    film.frame(sum(d for d, _ in SCENES[:4]) + 9, 1920, 1080).write_to_png(str(out / "hotgoals_film_poster.png"))
    vtt(out / "hotgoals_film.vtt")
    if a.poster_only:
        return 0
    h264 = ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-movflags", "+faststart"]
    for h in [int(x) for x in a.sizes.split(",")]:
        w = h * 16 // 9
        name = {1080: "hotgoals_film.mp4", 1440: "hotgoals_film_2k.mp4", 2160: "hotgoals_film_4k.mp4"}.get(h, f"hotgoals_film_{h}.mp4")
        crf = "28" if h == 1080 else "22"
        encode(film, out / name, w, h, a.fps, h264 + ["-crf", crf])
        print("wrote", name)
        if h == 1080:
            encode(film, out / "hotgoals_film.webm", w, h, a.fps, ["-c:v", "libvpx-vp9", "-b:v", "0", "-crf", "40", "-row-mt", "1", "-deadline", "realtime", "-cpu-used", "8"])
            print("wrote hotgoals_film.webm")
    print("film.json for campaign_site.yaml:", json.dumps({"mp4": "assets/film/hotgoals_film.mp4", "webm": "assets/film/hotgoals_film.webm",
          "mp4_2k": "assets/film/hotgoals_film_2k.mp4", "mp4_4k": "assets/film/hotgoals_film_4k.mp4", "poster": "assets/film/hotgoals_film_poster.png", "vtt": "assets/film/hotgoals_film.vtt"}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
