"""Bridge between the worker and local coordinator. Only explicit saves can modify resources."""

import sys, os, json, sqlite3
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import desk


def read_run(dbpath, item):
    from datetime import datetime, timezone

    now = datetime.now(timezone.utc).isoformat()
    with desk.read_only(dbpath) as db:
        ticket = db.execute("SELECT data FROM tickets WHERE id=?", (item,)).fetchone()
        native = db.execute("SELECT data FROM native WHERE id=?", (item,)).fetchone()
        native = json.loads(native[0]) if native else {}
        if not ticket and not native:
            return None
        t = (
            json.loads(ticket[0])
            if ticket
            else dict(
                item=item,
                stage=desk.NATIVE.get(native.get("status"), "native"),
                title=native["title"],
                updated=native["updated"],
                project="仅原生记录",
            )
        )
        records = (
            (ts, json.loads(s))
            for ts, s in db.execute("SELECT ts,data FROM events WHERE item=? ORDER BY rowid", (item,))
        )
        history = desk.trace(t, records, now)
    return desk.project(t, history, {}, now, native)


def read(home, op, args):
    base = home / ".orca-rd"
    dbpath = base / "state.sqlite"
    cache = Path(os.environ.get("APPDATA", home / "AppData/Roaming")) / "Orca"
    if op in ("resources", "resource-save"):
        import resource_store as store

        try:
            if op == "resource-save":
                body = json.loads(sys.stdin.buffer.read().decode("utf8"))
                return store.save(base, body)
            return store.snapshot(base)
        except store.Invalid as error:
            return dict(error=str(error))
    if op == "initialize":
        # Create exclusively. Never migrate, truncate or replace an existing ledger.
        base.mkdir(parents=True, exist_ok=True)
        try:
            dbpath.touch(exist_ok=False)
        except FileExistsError:
            return {"created": False}
        import contextlib
        with contextlib.closing(sqlite3.connect(dbpath)) as db:
            db.executescript("""
                BEGIN IMMEDIATE;
                CREATE TABLE IF NOT EXISTS tickets (id INTEGER PRIMARY KEY,data TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS events (token TEXT PRIMARY KEY,item INTEGER,ts TEXT,data TEXT);
                CREATE TABLE IF NOT EXISTS native (id INTEGER PRIMARY KEY,data TEXT,version INTEGER);
                CREATE TABLE IF NOT EXISTS config (name TEXT PRIMARY KEY,data TEXT);
                COMMIT;
            """)
        return {"created": True}
    if op == "open":
        exe = (
            Path(os.environ.get("LOCALAPPDATA", home / "AppData/Local"))
            / "Programs/orca/resources/bin/orca.exe"
        )
        return dict(opened=bool(desk.open_chat(base, exe, int(args[0]), args[1], False)))
    if op == "available" and not dbpath.exists():
        return True
    if not dbpath.exists():
        return dict(cards=[], missing=True)
    if op == "available":
        with desk.read_only(dbpath) as db:
            return not any(json.loads(row[0]).get("jobs") for row in db.execute("SELECT data FROM tickets"))
    if op == "snapshot":
        from usage_store import digest,read as load_summary,save
        stamp=base/"podweft-usage"/"closed-state.json"
        with desk.read_only(dbpath) as db:
            closed={str(i):t.get("updated") for i,row in db.execute("select id,data from tickets")
                    if (t:=json.loads(row)).get("stage") in ("done","canceled")}
        key=digest((2,sorted(closed.items())))
        if load_summary(stamp).get("key")==key:return {"unchanged":True}
        cards=desk.fetch(dbpath,cache)["cards"]
        if any(c["covered"] for c in cards):save(stamp,{"key":key})
        return {"covered":sum(c["covered"] for c in cards)}
    if op == "list":
        snap = desk.fetch(dbpath, cache, include_usage=False, brief=True)
        fields = "item title project stage phase active closed attention created updated attempts elapsed execution next verdict rounds wait approval".split()
        return dict(cards=[{k: c[k] for k in fields} for c in snap["cards"]], asOf=snap["asOf"])
    if op == "run":
        return read_run(dbpath, int(args[0]))
    if op == "detail":
        snap = desk.fetch(dbpath, cache, int(args[0]))
        return next(iter(snap["cards"]), None)
    raise ValueError("unknown operation")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf8")
    try:
        print(json.dumps(read(Path.home(), sys.argv[1], sys.argv[2:]), ensure_ascii=False))
    except (OSError, ValueError, KeyError, TypeError, sqlite3.Error):
        sys.exit(1)
