"""Phase 1 static checks: one page per concept, the paper's words, the glossary, the atlas shell (no browser needed)."""
import json
import pathlib
import re

SITE = pathlib.Path(__file__).resolve().parents[1] / "site"
RETIRED = ("#egoals", "#esignatures", "#levers", "#leaderboard/earlier")
PAPER_SUCCESS = "A goal whose answer is verified correct by its declared verification procedure."


def js():
    return {p.name: p.read_text() for p in (SITE / "assets/js").glob("*.js")}


def test_no_link_to_a_retired_route():
    html = (SITE / "index.html").read_text()
    assert not [r for r in RETIRED if f'href="{r}' in html]
    for name, src in js().items():
        bad = [r for r in RETIRED if f'href="{r}' in src or f"'{r}'" in src]
        assert not bad, f"{name} links to retired routes {bad}"


def test_retired_routes_redirect():
    app = js()["app.js"]
    for r in ("egoals: () => go(", "esignatures: a => go(", "levers: a => go("):
        assert r in app


def test_glossary_uses_the_paper_sentence():
    g = json.loads((SITE / "assets/glossary.json").read_text())
    terms = {t["id"]: t for grp in g["groups"] for t in grp["terms"]}
    assert terms["successful-goal"]["def"] == PAPER_SUCCESS
    for need in ("task", "goal", "attempt", "model-run", "goal-window", "session", "schedule", "with-a-verdict", "no-verdict",
                 "never-started", "exposure", "cycling", "coverage", "idle-baseline", "cost-per-success", "population", "workflow"):
        assert need in terms, need


def test_public_copy_has_no_banned_words():
    banned = re.compile(r"\b(earlier stud(y|ies)|judged|scored|episodes?)\b", re.I)
    html = re.sub(r"<[^>]+>", " ", (SITE / "index.html").read_text())
    assert not banned.search(html)
    g = json.loads((SITE / "assets/glossary.json").read_text())
    for grp in g["groups"]:
        for t in grp["terms"]:
            assert not banned.search(t["def"]) and "linear" not in t["def"].lower(), t["id"]


def test_shell_is_the_atlas():
    html = (SITE / "index.html").read_text()
    assert html.index("atlas.css") > html.index("campaign.css") > html.index("style.css")
    assert html.count("<details>") == 5 and 'id="q"' in html and 'assets/logo.svg' in html
    assert 'href="#glossary"' in html


def test_phase2_pieces():
    ev = (SITE / "assets/js/evidence.js").read_text()
    assert "Verify this number" in ev and "recompute_cell.py" in ev
    camp = (SITE / "assets/js/campaign.js").read_text()
    assert "data-ev=" in camp and "Comparison population." in camp
    land = (SITE / "assets/js/landing.js").read_text()
    assert "toggle('on'" not in land, "six levels: 'on' is the reveal class"
    assert "landscape.js" in land
    idx = (SITE / "index.html").read_text()
    assert '"three": "./assets/vendor/three.module.min.js"' in idx
    for f in ("three.module.min.js", "OrbitControls.js", "LICENSE-three.txt"):
        assert (SITE / "assets/vendor" / f).exists(), f


def test_phase3_pages():
    p3 = (SITE / "assets/js/phase3.js").read_text()
    for s in ("Never claimed", "not demonstrated", "submitted, not reproduced", "Three levels of verification", "Where reproducibility ends", "Session checks"):
        assert s in p3, s
    idx = (SITE / "index.html").read_text()
    for r in ("#profiles", "#objectives", "#contribute", "#explain"):
        assert f'href="{r}"' in idx, r


def test_validator(tmp_path):
    import json, subprocess, sys
    root = SITE.parent
    good = {k: {} for k in ("identity", "ai_configuration", "workload", "environment", "measurement", "outcomes", "accounting", "results", "integrity", "repetition")}
    good["measurement"] = {"parameter_hash": "x"}
    good["identity"] = {"track": "Reference"}
    f = tmp_path / "b.json"; f.write_text(json.dumps(good))
    assert subprocess.run([sys.executable, str(root / "scripts/validate_submission.py"), str(f)]).returncode == 0
    del good["results"]; f.write_text(json.dumps(good))
    assert subprocess.run([sys.executable, str(root / "scripts/validate_submission.py"), str(f)], capture_output=True).returncode == 1


def test_terrain_on_real_pages():
    land = (SITE / "assets/js/landing.js").read_text(); rep = (SITE / "assets/js/replay.js").read_text()
    assert "import('./terrain.js')" in land and "mode: 'campaign'" in land
    assert "import('./terrain.js')" in rep and "mode: 'replay'" in rep and "onPick" in rep
    assert (SITE / "assets/js/terrain.js").exists() and (SITE / "assets/terrain.css").exists()
    assert 'href="assets/terrain.css' in (SITE / "index.html").read_text()


def _tokens(block):
    import re
    return {k: v for k, v in re.findall(r"--([a-z0-9]+):\s*(#[0-9a-fA-F]{6})", block)}


def _lum(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    c = [x / 12.92 if x <= 0.03928 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]


def _ratio(a, b):
    la, lb = sorted((_lum(a), _lum(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


def test_theme_contrast():
    """Every text colour against every background in both themes: at least 4.5:1 (WCAG AA for body text)."""
    css = (SITE / "assets/atlas.css").read_text()
    dark = _tokens(css.split(":root,html:not(.light){", 1)[1].split("}", 1)[0])
    light = _tokens(css.split(":root.light,html.light{", 1)[1].split("}", 1)[0])
    for name, t in (("dark", dark), ("light", light)):
        for fg in ("ink", "sub", "ink3", "accent", "cool") + (("head", "link", "cycling", "exposure") if name == "light" else ()):
            for bg in ("bg", "surface", "surface2"):
                r = _ratio(t[fg], t[bg])
                assert r >= 4.5, f"{name}: {fg} {t[fg]} on {bg} {t[bg]} is {r:.2f}:1"
    # prolonged reading in Dawn: body text and headings at 7:1 or better
    for fg in ("ink", "head", "sub"):
        for bg in ("bg", "surface"):
            assert _ratio(light[fg], light[bg]) >= 7, f"light: {fg} on {bg} below 7:1"


def test_no_paper_figure_names_in_public_text():
    import re
    for p in (SITE / "assets/js").glob("*.js"):
        if p.name == "terrain.js":
            continue
        for m in re.finditer(r"['\"`>][^'\"`<]*Figure [12][^'\"`<]*", p.read_text()):
            raise AssertionError(f"{p.name}: {m.group(0)[:80]}")


def test_nav_and_guide_from_one_list():
    import json
    s = json.loads((SITE / "assets/sections.json").read_text())
    app = (SITE / "assets/js/app.js").read_text()
    assert "assets/sections.json" in app and "guideMap" in app
    for g in s["groups"]:
        for p in g["pages"]:
            assert p["kind"] in ("answers", "decides", "verifies") and p["purpose"], p
            assert (p["route"] + ":") in app or (p["route"] + ",") in app or f"{p['route']}: " in app, f"no route for {p['route']}"


def test_every_script_parses():
    """A syntax error in one module blanks every page: parse each module before anything else (skipped without node)."""
    import shutil, subprocess
    node = shutil.which("node")
    if not node:
        import pytest
        pytest.skip("node not installed")
    for p in sorted((SITE / "assets/js").glob("*.js")):
        r = subprocess.run([node, "--input-type=module", "--check"], input=p.read_bytes(), capture_output=True)
        assert r.returncode == 0, f"{p.name}: {r.stderr.decode()[:300]}"
