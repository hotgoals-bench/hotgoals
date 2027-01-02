#!/usr/bin/env python3
"""Headless check of every tab: no console errors, key elements present, replay parity, screenshots (dark and light).

Usage: python3 tests/test_site.py SITE_DIR [--shots OUT_DIR] [--chrome PATH]
Needs: pip install playwright (the system Chrome is used; no browser download).
Replay parity: for the first goals with a replay, the counters at the end of the goal window must equal the goal's TEG and TCG.
"""
import argparse, functools, http.server, json, pathlib, sys, threading
from playwright.sync_api import sync_playwright

ROUTES = ["home", "leaderboard", "leaderboard/earlier", "goalthermal", "compare", "tasks", "catalog", "workload/gsm8k_multi_step@1", "workload/bfcl_multi_turn_base_1@1/measurements", "catalog/reproduce/Qwen3%204B%7CFP8%7Ccommon%20agentic", "goals", "egoals", "trace", "replay", "replay/fig2",
          "boundaries", "plan", "machines/gb10", "machines/x86", "machines/m4", "signatures", "signatures/1,2", "esignatures", "study", "heatmap", "readings", "science", "physics", "schedules", "retries", "trust", "verify", "analysis",
          "learn", "data", "guide", "glossary", "leaderboard/characterisation", "goals/characterisation", "signatures/characterisation", "compare/characterisation", "reproduce", "run", "scale", "community", "decide", "decide/sr=95&tesg=300", "pareto", "observe", "observe/509/call/3", "observe/509/infer/4", "sessions", "sessions/characterisation", "sets", "firmware", "walkthroughs", "boundaries/497/0", "boundaries/schedules/b=session&m=teg", "replay/session/497/-/session/t=1192", "boundaries/509/2", "profiles", "objectives", "objectives/similar", "objectives/heating", "contribute", "explain", "goal/3098"]
# retired routes must land on the one page of their concept (S16)
RETIRED = {"egoals": "#goals/characterisation", "esignatures": "#signatures/characterisation", "levers": "#compare/characterisation"}
# words the public pages never show (the paper's vocabulary); allowed only inside these phrases
BANNED = r"\b(earlier stud(y|ies)|linear|judged|scored|episodes?)\b"
VERBATIM = ("tasks", "glossary", "workload")   # task prompts are benchmark inputs quoted verbatim; the glossary lists the avoided words
ALLOWED = ("linear thermal system", "linear fit", "linear scale", "linear trend", "linear regression", "piecewise linear", "linear interpolation")


def serve(root):
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    class Server(http.server.ThreadingHTTPServer):
        def handle_error(self, request, client_address):
            # the browser leaves a page while a replay file is still loading: not a site error
            if isinstance(sys.exc_info()[1], (BrokenPipeError, ConnectionResetError)):
                return
            super().handle_error(request, client_address)
    h = functools.partial(Quiet, directory=str(root))
    s = Server(("127.0.0.1", 0), h)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("site")
    ap.add_argument("--shots")
    ap.add_argument("--chrome", default=None, help="browser binary; default: the browser that playwright installed")
    a = ap.parse_args()
    srv = serve(a.site)
    base = f"http://127.0.0.1:{srv.server_address[1]}/index.html"
    fails = []
    shots = pathlib.Path(a.shots) if a.shots else None
    if shots:
        shots.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=a.chrome, args=["--no-sandbox"]) if a.chrome else p.chromium.launch(args=["--no-sandbox"])
        for theme in ("dark", "light"):
            pg = b.new_page(viewport={"width": 1440, "height": 900})
            errs = []
            missing = set()
            pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "Failed to load resource" not in m.text else None)
            pg.on("response", lambda r: missing.add(r.url.split("/", 3)[-1]) if r.status == 404 else None)
            pg.on("pageerror", lambda e: errs.append(str(e)))
            pg.goto(base)
            pg.evaluate(f"localStorage.theme='{theme}'")
            for r in ROUTES:
                errs.clear()
                pg.goto(f"{base}#{r}")
                pg.reload()
                pg.wait_for_timeout(1200)
                txt = pg.inner_text("#view")
                if "Something went wrong" in txt or "Could not load" in txt:
                    fails.append(f"[{theme}] {r}: error view: {txt[:160]}")
                if errs:
                    fails.append(f"[{theme}] {r}: console: {errs[:3]}")
                low = txt.lower()
                for ph in ALLOWED:
                    low = low.replace(ph, "")
                hits = [] if r.split("/")[0] in VERBATIM else sorted({m.group(0) for m in __import__("re").finditer(BANNED, low)})
                if hits:
                    fails.append(f"[{theme}] {r}: words outside the glossary: {hits}")
                if shots:
                    pg.screenshot(path=str(shots / f"{theme}_{r.replace('/', '_')}.png"), full_page=False)
            for old, new in RETIRED.items():
                pg.goto(f"{base}#{old}"); pg.reload(); pg.wait_for_timeout(600)
                if not pg.evaluate("location.hash").startswith(new):
                    fails.append(f"[{theme}] retired #{old} did not redirect to {new}")
            if missing:
                print(f"[{theme}] optional files not in this build (404): {sorted(missing)}")
            pg.close()
        # phone widths: the document never scrolls sideways (wide tables and charts scroll inside their own box)
        PHONE = ["home", "leaderboard", "decide", "pareto", "verify", "reproduce", "data", "boundaries", "boundaries/497/0", "schedules",
                 "boundaries/schedules", "contribute", "run", "sessions", "sets", "walkthroughs", "science", "readings"]
        for w in (320, 390, 768, 1366):
            pg = b.new_page(viewport={"width": w, "height": 844}, has_touch=True)
            for r in PHONE:
                pg.goto(f"{base}#{r}"); pg.reload(); pg.wait_for_timeout(900)
                sw, cw = pg.evaluate("[document.documentElement.scrollWidth, document.documentElement.clientWidth]")
                if sw > cw + 1:
                    wide = pg.evaluate("""() => [...document.querySelectorAll('body *')].filter(e => { const r = e.getBoundingClientRect(); return r.right > document.documentElement.clientWidth + 1 && !e.closest('.scroll,pre,table,svg,canvas,.h5-stage,.hg-tabs,.tg'); }).slice(0, 4).map(e => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.className && typeof e.className === 'string' ? '.' + e.className.split(' ')[0] : ''))""")
                    fails.append(f"[{w}px] {r}: page {sw} px wide for a {cw} px screen; widest: {wide}")
            pg.close()
        print(f"phone widths: {len(PHONE)} routes at 320, 390, 768 and 1366 px")
        # replay parity: end-of-window counters equal the released goal values
        pg = b.new_page(viewport={"width": 1280, "height": 900})
        pg.goto(base + "#replay")
        pg.wait_for_timeout(800)
        res = pg.evaluate("""async () => {
          const kit = await import('./assets/js/kit.js'), rp = await import('./assets/js/replay.js');
          const C = await kit.loadCampaign(); const out = [];
          for (const g of C.goals.slice(0, 40)) {
            const rep = await kit.getGz(kit.D + 'replay/s' + g.session + '.json.gz'); if (!rep) continue;
            const w = rp.windowsOf(rep, 'goal').find(x => x[3] === g.id); if (!w) continue;
            const host = document.createElement('div'); document.body.appendChild(host);
            const pl = new rp.Replay(host, rep, w); pl.seek(w[1]); const k = pl.counters(); host.remove();
            out.push([g.id, g.teg, k.teg, g.tcg, k.tcg]);
          } return out; }""")
        bad = [r for r in res if abs(r[1] - r[2]) > 1e-6 * max(1, abs(r[1])) or abs(r[3] - r[4]) > 1e-6 * max(1, abs(r[3]))]
        print(f"replay parity: {len(res)} goals checked, {len(bad)} differ")
        for r in bad[:10]:
            fails.append(f"replay parity goal {r[0]}: TEG {r[1]} vs {r[2]}, TCG {r[3]} vs {r[4]}")
        b.close()
    srv.shutdown()
    print(f"{len(ROUTES)} routes x 2 themes checked")
    if fails:
        print("FAILED:")
        for f in fails:
            print("  " + f)
        return 1
    print("all checks passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
