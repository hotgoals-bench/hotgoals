"""Copy the allowlisted tables of a measurement store into a release database, scrubbing columns that could
hold text, paths or identities. The store is opened read only.

Run:  python scripts/make_release_db.py --store "$BENCH_STORE" [--config scripts/release_config.yaml]
"""
import argparse, pathlib, sqlite3, sys
import yaml


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--store", required=True)
    ap.add_argument("--config", default=str(pathlib.Path(__file__).with_name("release_config.yaml")))
    a = ap.parse_args()
    C = yaml.safe_load(open(a.config))
    out = pathlib.Path(C["out_db"]); out.parent.mkdir(parents=True, exist_ok=True)
    if out.exists():
        out.unlink()
    src = sqlite3.connect(f"file:{a.store}?mode=ro", uri=True)
    dst = sqlite3.connect(out)
    have = {r[0] for r in src.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    words, keep = [w.lower() for w in C["scrub_name_words"]], set(C["keep_columns"])
    print("left out (not in the allowlist):", ", ".join(sorted(have - set(C["tables"]))) or "none", flush=True)
    for t in C["tables"]:
        if t not in have:
            print(f"  {t}: not in this store, skipped", flush=True); continue
        cols = [r[1] for r in src.execute(f"PRAGMA table_info({t})")]
        kept = [c for c in cols if c in keep or not any(w in c.lower() for w in words)]
        dropped = [c for c in cols if c not in kept]
        dst.execute(f"CREATE TABLE {t} ({', '.join(kept)})")
        cur = src.execute(f"SELECT {', '.join(kept)} FROM {t}")
        n = 0
        while True:
            rows = cur.fetchmany(50000)
            if not rows:
                break
            dst.executemany(f"INSERT INTO {t} VALUES ({', '.join('?' * len(kept))})", rows); n += len(rows)
        dst.commit()
        print(f"  {t}: {n} rows; scrubbed columns: {', '.join(dropped) or 'none'}", flush=True)
    dst.execute("VACUUM"); dst.close()
    print(f"wrote {out}", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
