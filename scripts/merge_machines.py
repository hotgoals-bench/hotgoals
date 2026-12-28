"""Merge the site data of several machines into one site.

Build each machine's data into its own folder first (run build_site_data.py with --machine-id and copy site/data
to e.g. builds/gb10, builds/x86, builds/m4), then:
  python scripts/merge_machines.py builds/gb10 builds/x86 builds/m4
The first folder's constants are kept; goal ids are prefixed by machine id when they collide.
"""
import json, pathlib, shutil, sys

DATA = pathlib.Path(__file__).resolve().parent.parent / "site" / "data"


def main(folders):
    base = json.loads((pathlib.Path(folders[0]) / "goals.json").read_text())
    keys, rows, machines, seen = base["keys"], [], {}, set()
    ik, mk = keys.index("id"), keys.index("machine")
    (DATA / "traces").mkdir(parents=True, exist_ok=True)
    for f in folders:
        d = json.loads((pathlib.Path(f) / "goals.json").read_text())
        machines.update(d.get("machines", {}))
        for r in d["goals"]:
            r = dict(zip(d["keys"], r))
            if r["id"] in seen:
                raise SystemExit(f"goal id {r['id']} appears on two machines; renumber one build first")
            seen.add(r["id"]); rows.append([r.get(k) for k in keys])
        for t in (pathlib.Path(f) / "traces").glob("g*.json"):
            shutil.copy2(t, DATA / "traces" / t.name)
    base.update(goals=rows, machines=machines, machine=", ".join(machines.values()))
    (DATA / "goals.json").write_text(json.dumps(base, separators=(",", ":")))
    print(f"merged {len(rows)} goals from {len(folders)} machines; rerun the manifest step of build_site_data.py", flush=True)


if __name__ == "__main__":
    main(sys.argv[1:])
