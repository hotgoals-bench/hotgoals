#!/usr/bin/env python3
"""Anonymity gate for the review release. Exit 1 on any hit; the build must stop.

Scans every file of the repository work tree (text, JSON, gzip JSON, SVG, HTML comments included), the metadata of
video and image files (ffprobe and exiftool when installed), and the git history (author, committer, messages).
Forbidden terms come from two places:
  1. GENERIC below: safe to publish (no personal data), such as path prefixes and product names that must not appear.
  2. A private list outside the repository (one term per line, # comments), default ~/.hotgoals_forbidden.txt or
     $HOTGOALS_FORBIDDEN: author names, user names, host names, institution, personal accounts. Never commit that file.
Usage: python3 scripts/check_release.py [--root .] [--no-git]
"""
import argparse, gzip, hashlib, json, os, pathlib, re, shutil, subprocess, sys

# product names (NVIDIA GB10, the vendor's box) and ThermalGuard (the public name of the watchdog, as in the paper) are allowed; host names, users and authors go in the private list
GENERIC = [r"/home/", r"/mnt/", r"/Users/", r"sandboxes/", r"experiments\.db", r"localhost:\d+"]
# names that must never appear are kept only as hashes (SHA-256, first 20 hex digits), so this public file does not spell
# them; a text matches when one of its words, a hyphen prefix of a word, or two adjacent words hashes to an entry
HASHED = {"c98fdb27ee6497199246", "511725c21c7e4e9358cc", "f13e4474ab71186a88cd", "feba1f71af6bf5fd4583",
          "a8dc14d7e273eeac3128", "96b19ea3513e06019bcc"}


def hashed_hit(body):
    words = re.findall(r"[a-z0-9]+(?:-[a-z0-9]+)*", body.lower())
    def cands():
        for i, w in enumerate(words):
            parts = w.split("-")
            for k in range(1, len(parts) + 1):
                yield "-".join(parts[:k])
            yield from parts
            if i + 1 < len(words):
                yield w + " " + words[i + 1]
    for c in cands():
        if hashlib.sha256(c.encode()).hexdigest()[:20] in HASHED:
            return c
    return None
# checked in the git history only (commit credits); a model provider list in a harness file may name them legitimately
GIT_ONLY = [r"\bclaude\b", r"anthropic", r"co-authored-by"]
SKIP_DIRS = {".git", "node_modules", "__pycache__", ".venv", "venv"}
TEXT_EXT = {".html", ".js", ".css", ".json", ".md", ".txt", ".csv", ".svg", ".yaml", ".yml", ".py", ".sh", ".sql", ".cff", ".vtt", ".tex", ""}
MEDIA_EXT = {".mp4", ".webm", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".pdf", ".woff2"}
# files that define the check itself (they hold patterns, never data); kept free of personal terms by review
SELF = {"scripts/check_release.py", "scripts/check_anonymity.sh", "scripts/make_suite.py"}


def terms():
    pats = [re.compile(p, re.I) for p in GENERIC]
    terms.private = []
    priv = pathlib.Path(os.environ.get("HOTGOALS_FORBIDDEN", pathlib.Path.home() / ".hotgoals_forbidden.txt"))
    n = 0
    if priv.exists():
        for line in priv.read_text().splitlines():
            t = line.split("#")[0].strip()
            if t:
                pats.append(re.compile(re.escape(t), re.I)); terms.private.append(pats[-1]); n += 1
    else:
        print(f"warning: private term list {priv} not found; only generic terms checked", file=sys.stderr)
    return pats, n


def text_of(p):
    raw = p.read_bytes()
    if p.suffix == ".gz" or raw[:2] == b"\x1f\x8b":
        try:
            raw = gzip.decompress(raw)
        except OSError:
            pass
    return raw.decode("utf-8", "replace")


def media_meta(p):
    out = []
    if shutil.which("ffprobe") and p.suffix in {".mp4", ".webm"}:
        r = subprocess.run(["ffprobe", "-v", "quiet", "-print_format", "json", "-show_format", "-show_streams", str(p)], capture_output=True, text=True)
        out.append(r.stdout)
    if shutil.which("exiftool"):
        r = subprocess.run(["exiftool", "-j", str(p)], capture_output=True, text=True)
        out.append(r.stdout)
    return "\n".join(out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", default=str(pathlib.Path(__file__).resolve().parent.parent))
    ap.add_argument("--no-git", action="store_true")
    a = ap.parse_args()
    root = pathlib.Path(a.root)
    pats, npriv = terms()
    hits = []
    for mf in (root / "site/data/campaign/manifest.json", root / "site/data/campaign/leaderboard.json"):
        if mf.exists():
            j = json.loads(mf.read_text())
            if j.get("draft") or j.get("provisional"):
                hits.append(f"{mf.relative_to(root)}: built with --draft or without parity; a draft is never released")
            for gate in j.get("gates") or []:
                if not gate.get("pass") and not gate.get("optional"):
                    hits.append(f"gate {gate['id']} ({gate['name']}) failed: {gate.get('detail')}")
    nfiles = 0
    for p in root.rglob("*"):
        if not p.is_file() or any(part in SKIP_DIRS for part in p.relative_to(root).parts):
            continue
        rel = str(p.relative_to(root))
        nfiles += 1
        if rel in SELF:
            continue
        if p.suffix in MEDIA_EXT:
            body = media_meta(p)
        elif p.suffix in TEXT_EXT or p.suffix == ".gz":
            body = text_of(p)
        else:
            continue
        for pat in pats:
            for m in pat.finditer(body):
                lo = max(0, m.start() - 40)
                hits.append(f"{rel}: '{m.group(0)}' … {body[lo:m.end() + 40]!r}")
                break
        hh = hashed_hit(body)
        if hh:
            hits.append(f"{rel}: a protected name (hash list) … '{hh}'")
        for pat in pats:  # the file name itself
            if pat.search(rel):
                hits.append(f"file name: {rel}")
    if not a.no_git and (root / ".git").exists():
        # authors, committers and messages of every commit, then the content of every commit (old files included)
        log = subprocess.run(["git", "-C", str(root), "log", "--all", "--format=%h %an <%ae> %cn <%ce>%n%B"], capture_output=True, text=True).stdout
        for pat in pats + [re.compile(p, re.I) for p in GIT_ONLY]:
            m = pat.search(log)
            if m:
                hits.append(f"git history (author or message): '{m.group(0)}'")
        patch = subprocess.run(["git", "-C", str(root), "log", "--all", "-p", "--format=commit %h"], capture_output=True, text=True, errors="replace").stdout
        commit, fname = "", ""
        seen = set()
        for line in patch.splitlines():
            if line.startswith("commit "):
                commit = line[7:]
                continue
            if line.startswith("+++ b/") or line.startswith("--- a/"):
                fname = line[6:]
                continue
            for pat in (terms.private if fname in SELF else pats):
                m = pat.search(line)
                if m and (commit, pat.pattern) not in seen:
                    seen.add((commit, pat.pattern))
                    hits.append(f"git history content, commit {commit}: '{m.group(0)}' … {line[:120]!r}")
    print(f"scanned {nfiles} files with {len(GENERIC)} generic and {npriv} private terms")
    if hits:
        print(f"ANONYMITY CHECK FAILED: {len(hits)} hits")
        for h in hits[:200]:
            print("  " + h)
        return 1
    print("anonymity check passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
