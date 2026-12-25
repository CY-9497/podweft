"""All credentials and records in this test exist only in a temporary directory."""

from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
import hashlib
import json
import sqlite3
import resource_store as store


class Accounts(TestCase):
    def test_pool_usage_does_not_expose_passwords(self):
        with TemporaryDirectory() as tmp:
            base = Path(tmp)
            key = "account:demo/id-" + hashlib.sha256(b"demo\x00sample").hexdigest()[:24]
            cfg = dict(
                authDomain="demo",
                pools={
                    "https://one.example": ["sample/never-show-this"],
                    "https://two.example": ["SAMPLE/not-shown"],
                },
            )
            (base / "account-pools.json").write_text(json.dumps(cfg))
            db = sqlite3.connect(base / "state.sqlite")
            db.execute("create table tickets(data text)")
            db.execute("create table config(name text,data text)")
            t = dict(item=5, title="test", jobs=dict(a=dict(role="qa", resources=[key])))
            db.execute("insert into tickets values (?)", (json.dumps(t),))
            db.commit()
            first = store.snapshot(base)
            self.assertEqual(first["jobs"][0]["account"].lower(), "sample")
            self.assertEqual([a["state"] for a in first["accounts"]], ["占用中", "占用中"])
            self.assertNotIn("never-show", str(first))
            self.assertNotIn("not-shown", str(first))
            db.execute("delete from tickets")
            db.execute("insert into config values (?,?)", ("hold:" + key, "{}"))
            db.commit()
            db.close()
            self.assertEqual(store.snapshot(base)["accounts"][0]["state"], "待核实")
            self.assertEqual(store.clean_url("https://example.org/app?token=test"), "")
            self.assertFalse(store.clean_url("https://a:b@example.org/"))


class RunView(TestCase):
    def test_run_ignores_other_tickets_and_usage(self):
        import bridge
        from unittest.mock import patch

        with TemporaryDirectory() as tmp:
            path = Path(tmp) / "state.sqlite"
            db = sqlite3.connect(path)
            db.executescript("""CREATE TABLE tickets(id integer primary key, data text);
            CREATE TABLE native(id integer primary key, data text);
            CREATE TABLE events(item integer,ts text,data text);
            INSERT INTO events VALUES (2,'','irrelevant');
            INSERT INTO native VALUES (2,'invalid');""")
            t = dict(item=1, stage="test", title="first")
            db.execute("insert into tickets values (1,?)", (json.dumps(t),))
            db.execute(
                "insert into events values (1,?,?)",
                ("2026-01-01T12:00:00Z", json.dumps(dict(op="verdict", result="PASS"))),
            )
            db.commit()
            db.close()
            with patch.object(bridge.desk, "usage", side_effect=AssertionError):
                result = bridge.read_run(path, 1)
                self.assertEqual(result["item"], 1)
                self.assertEqual(result["history"][0]["op"], "verdict")
                self.assertIsNone(bridge.read_run(path, 3))

class FirstRun(TestCase):
    def test_initialize_once(self):
        import bridge
        import contextlib
        with TemporaryDirectory() as tmp:
            home = Path(tmp)
            self.assertTrue(bridge.read(home, "list", [])["missing"])
            self.assertTrue(bridge.read(home, "initialize", [])["created"])
            self.assertEqual(bridge.read(home, "list", [])["cards"], [])
            base = home / ".orca-rd"
            self.assertEqual(store.snapshot(base)["accounts"], [])
            with contextlib.closing(sqlite3.connect(base / "state.sqlite")) as db:
                db.execute("INSERT INTO config VALUES ('sample','{}')")
                db.commit()
                self.assertFalse(bridge.read(home, "initialize", [])["created"])
                self.assertEqual(db.execute("SELECT count(*) FROM config").fetchone()[0], 1)

