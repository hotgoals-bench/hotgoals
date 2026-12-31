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
