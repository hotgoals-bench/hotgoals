"""Write every table of the release database as Parquet, for the dataset upload.
Run:  python scripts/export_parquet.py [--db release/hotgoals.sqlite] [--out release/parquet]
"""
import argparse, pathlib, sqlite3, sys
import pandas as pd


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", default="release/hotgoals.sqlite")
    ap.add_argument("--out", default="release/parquet")
    a = ap.parse_args()
    out = pathlib.Path(a.out); out.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(a.db)
    for (t,) in con.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall():
        df = pd.read_sql(f"SELECT * FROM {t}", con)
        df.to_parquet(out / f"{t}.parquet", index=False)
        print(f"  {t}: {len(df)} rows", flush=True)
    for f in pathlib.Path("site/data/tables").glob("*.csv"):
        pd.read_csv(f).to_parquet(out / f"site_{f.stem}.parquet", index=False)
    print(f"wrote {out}", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
